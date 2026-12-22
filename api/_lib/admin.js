// 서버 전용 공통 모듈 (api/_lib 는 Vercel 이 엔드포인트로 노출하지 않음)
// ─ Firebase Admin 초기화: 환경변수 FIREBASE_SERVICE_ACCOUNT (서비스 계정 JSON 전체)
// ─ 요청 출처 확인 + 로그인 토큰 검증
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const ALLOWED = [
  /^https:\/\/brewlog[a-z0-9-]*\.vercel\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];

export function adminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT not configured");
  const sa = JSON.parse(raw);
  if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  return initializeApp({ credential: cert(sa) });
}
export const adminDb   = () => getFirestore(adminApp());

// 서버 설정(서비스 계정 키) 점검 — 문제가 있으면 오류 코드 문자열, 정상이면 null
export function configError() {
  try { adminApp(); return null; }
  catch (e) { console.error("[admin config]", e.message); return "server-config"; }
}
export const adminAuth = () => getAuth(adminApp());

// CORS 헤더 설정. 허용되지 않은 출처면 false
export function cors(req, res, methods = "POST, OPTIONS") {
  const origin = req.headers.origin || (String(req.headers.referer || "").match(/^https?:\/\/[^/]+/) || [""])[0];
  if (!ALLOWED.some((r) => r.test(origin))) return false;
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", methods);
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return true;
}

// Authorization: Bearer <Firebase ID 토큰> → 검증된 토큰(uid 등). 실패 시 null
export async function verifyUser(req) {
  const m = String(req.headers.authorization || "").match(/^Bearer (.+)$/);
  if (!m) return null;
  try { return await adminAuth().verifyIdToken(m[1]); }
  catch { return null; }
}

export function readBody(req) {
  if (typeof req.body === "string") { try { return JSON.parse(req.body || "{}"); } catch { return {}; } }
  return req.body || {};
}

// 닉네임 가입자는 "닉네임@brewlog.app" 가짜 주소라 메일을 받을 수 없음
export const isRealEmail = (e) =>
  typeof e === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && !e.toLowerCase().endsWith("@brewlog.app");
