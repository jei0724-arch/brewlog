// 댓글 메일 알림 — 서버 함수(api/notify-*.js) 호출
import { auth } from "../config/firebase";

async function authedFetch(path, options = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("not-signed-in");
  const token = await user.getIdToken();
  const res = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// 댓글 저장 직후 호출. 실패해도 댓글 작성에는 영향 없음
export function notifyCommentByEmail(commentId) {
  return authedFetch("/api/notify-comment", { method: "POST", body: JSON.stringify({ commentId }) })
    .catch((e) => console.warn("[메일 알림]", e.message));
}

export const getNotifySettings  = () => authedFetch("/api/notify-settings");
export const saveNotifySettings = (s) => authedFetch("/api/notify-settings", { method: "POST", body: JSON.stringify(s) });
