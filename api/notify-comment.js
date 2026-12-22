// 댓글이 달리면 레시피 작성자에게 메일로 알림
// POST { commentId }  /  Authorization: Bearer <댓글 작성자의 Firebase ID 토큰>
//
// 받는 주소는 브라우저에서 받지 않고 서버가 직접 찾는다 (댓글 → 레시피 → 작성자).
// 그래야 이 API로 아무에게나 메일을 보내는 스팸 중계가 불가능하다.
//
// 환경변수: FIREBASE_SERVICE_ACCOUNT, GMAIL_USER, GMAIL_APP_PASSWORD, (선택) SITE_URL
import nodemailer from "nodemailer";
import { adminDb, adminAuth, configError, cors, verifyUser, readBody, isRealEmail } from "./_lib/admin.js";

const SITE_URL       = process.env.SITE_URL || "https://brewlog-jade.vercel.app";
const MAX_PER_HOUR   = 10;               // 한 작성자가 1시간에 받는 메일 상한
const MAX_COMMENT_AGE_MS = 10 * 60 * 1000; // 방금 쓴 댓글만 (오래된 댓글로 재발송 방지)

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));

const skip = (res, reason, commentId) => {
  console.log(`[notify-comment] skip: ${reason} (comment ${commentId})`);
  return res.status(200).json({ sent: false, reason });
};

export default async function handler(req, res) {
  if (!cors(req, res)) return res.status(403).json({ error: "Forbidden" });
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const cfg = configError();
  if (cfg) return res.status(500).json({ error: cfg });

  const caller = await verifyUser(req);
  if (!caller) return res.status(401).json({ error: "Unauthorized" });

  const { commentId } = readBody(req);
  if (typeof commentId !== "string" || !commentId || commentId.length > 128) {
    return res.status(400).json({ error: "Invalid request" });
  }
  if (!process.env.GMAIL_USER || !process.env.GMAIL_APP_PASSWORD) {
    return res.status(500).json({ error: "Mail not configured" });
  }

  try {
    const db = adminDb();
    const commentRef = db.collection("comments").doc(commentId);

    // 1) 댓글 확인 + 발송 표시 (트랜잭션으로 중복 발송 방지)
    const comment = await db.runTransaction(async (tx) => {
      const snap = await tx.get(commentRef);
      if (!snap.exists) return { skip: "no-comment" };
      const c = snap.data();
      if (c.uid !== caller.uid) return { skip: "not-owner" };
      if (c.emailNotified) return { skip: "already-sent" };
      const created = c.createdAt?.toMillis?.() ?? 0;
      if (!created || Date.now() - created > MAX_COMMENT_AGE_MS) return { skip: "too-old" };
      tx.update(commentRef, { emailNotified: true });
      return c;
    });
    if (comment.skip) return skip(res, comment.skip, commentId);

    // 2) 레시피 → 작성자
    const recipeSnap = await db.collection("recipes").doc(comment.recipeId).get();
    if (!recipeSnap.exists) return skip(res, "no-recipe", commentId);
    const recipe = recipeSnap.data();
    const authorUid = recipe.uid;
    if (!authorUid || authorUid === caller.uid) return skip(res, "self", commentId);

    // 3) 받을 주소: 직접 등록한 알림 이메일 > 계정 이메일(Google 로그인)
    const prefSnap = await db.collection("userPrivate").doc(authorUid).get();
    const pref = prefSnap.exists ? prefSnap.data() : {};
    if (pref.commentEmail === false) return skip(res, "opted-out", commentId);
    let to = isRealEmail(pref.notifyEmail) ? pref.notifyEmail : null;
    if (!to) {
      const authorUser = await adminAuth().getUser(authorUid).catch(() => null);
      if (isRealEmail(authorUser?.email)) to = authorUser.email;
    }
    if (!to) return skip(res, "no-email", commentId);

    // 4) 받는 사람별 시간당 상한
    const logRef = db.collection("mailLog").doc(authorUid);
    const allowed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(logRef);
      const now = Date.now();
      const d = snap.exists ? snap.data() : {};
      const inWindow = d.windowStart && now - d.windowStart < 60 * 60 * 1000;
      const count = inWindow ? (d.count || 0) : 0;
      if (count >= MAX_PER_HOUR) return false;
      tx.set(logRef, { windowStart: inWindow ? d.windowStart : now, count: count + 1 });
      return true;
    });
    if (!allowed) return skip(res, "rate-limited", commentId);

    // 5) 발송
    const who     = comment.author || "누군가";
    const bean    = recipe.bean || "내 레시피";
    const isReply = !!comment.parentId;
    const text    = String(comment.text || "").slice(0, 500);
    const subject = `[Brewlog] ${who}님이 '${bean}'에 ${isReply ? "답글" : "댓글"}을 남겼어요`;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD },
    });
    await transporter.sendMail({
      from: `"Brewlog Note" <${process.env.GMAIL_USER}>`,
      to,
      subject,
      text: `${who}님이 '${bean}' 레시피에 ${isReply ? "답글" : "댓글"}을 남겼어요.\n\n"${text}"\n\n${SITE_URL}\n\n알림을 그만 받으려면 Brewlog의 MY 설정 → 댓글 메일 알림을 끄세요.`,
      html: `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1a1a1a">
  <p style="font-size:15px;margin:0 0 16px"><b>${esc(who)}</b>님이 <b>${esc(bean)}</b> 레시피에 ${isReply ? "답글" : "댓글"}을 남겼어요.</p>
  <blockquote style="margin:0 0 20px;padding:12px 16px;background:#f7f4f0;border-left:3px solid #b07d54;border-radius:4px;font-size:14px;line-height:1.6;white-space:pre-wrap">${esc(text)}</blockquote>
  <a href="${esc(SITE_URL)}" style="display:inline-block;padding:10px 18px;background:#1a1a1a;color:#fff;text-decoration:none;border-radius:8px;font-size:14px">Brewlog에서 보기</a>
  <p style="font-size:12px;color:#888;margin:24px 0 0">알림을 그만 받으려면 Brewlog의 MY 설정 → 댓글 메일 알림을 끄세요.</p>
</div>`,
    });

    console.log(`[notify-comment] sent (comment ${commentId})`);
    return res.status(200).json({ sent: true });
  } catch (e) {
    console.error("[notify-comment]", e);
    return res.status(500).json({ error: "Failed" });
  }
}
