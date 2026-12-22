// 댓글 메일 알림 설정 (본인만)
// GET  → { enabled, notifyEmail, accountEmail }
// POST { enabled, notifyEmail } → 저장
// 이메일은 공개 컬렉션(users)이 아니라 서버만 읽고 쓰는 userPrivate/{uid} 에 둔다.
import { adminDb, adminAuth, configError, cors, verifyUser, readBody, isRealEmail } from "./_lib/admin.js";

export default async function handler(req, res) {
  if (!cors(req, res, "GET, POST, OPTIONS")) return res.status(403).json({ error: "Forbidden" });
  if (req.method === "OPTIONS") return res.status(200).end();

  const cfg = configError();
  if (cfg) return res.status(500).json({ error: cfg });

  const caller = await verifyUser(req);
  if (!caller) return res.status(401).json({ error: "Unauthorized" });

  try {
    const ref = adminDb().collection("userPrivate").doc(caller.uid);

    if (req.method === "GET") {
      const snap = await ref.get();
      const d = snap.exists ? snap.data() : {};
      const user = await adminAuth().getUser(caller.uid).catch(() => null);
      return res.status(200).json({
        enabled:      d.commentEmail !== false,
        notifyEmail:  d.notifyEmail || "",
        accountEmail: isRealEmail(user?.email) ? user.email : "",
      });
    }

    if (req.method === "POST") {
      const { enabled, notifyEmail } = readBody(req);
      const email = typeof notifyEmail === "string" ? notifyEmail.trim().slice(0, 254) : "";
      if (email && !isRealEmail(email)) return res.status(400).json({ error: "invalid-email" });
      await ref.set({ commentEmail: enabled !== false, notifyEmail: email }, { merge: true });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "Method not allowed" });
  } catch (e) {
    console.error("[notify-settings]", e);
    return res.status(500).json({ error: "Failed" });
  }
}
