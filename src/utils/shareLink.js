/* ============================================================
   BREWLOG NOTE — src/utils/shareLink.js
   레시피 링크 공유 — https://brewlog-jade.vercel.app/?r=<레시피 id>
   ─ recipeLink(id): 공유할 주소 (RecipeDetailModal의 "링크 공유", 공유 카드 QR)
   ─ capturePendingRecipe(): 앱 시작 때(App.jsx) 주소의 ?r=를 sessionStorage
     "brewlog.pendingRecipe"에 옮기고 주소창에서는 지움 → 로그인 화면을 거쳐도 유지
   ─ takePendingRecipe(): MainApp이 화면에 뜰 때 한 번 꺼내서 그 레시피 상세를 엶
   ─ 공개 레시피만 링크 공유 가능 (비공개는 다른 사람이 열 수 없음)
   ============================================================ */
const KEY = "brewlog.pendingRecipe";
const BASE = "https://brewlog-jade.vercel.app";
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/; // Firestore 문서 id 형태만 받음

export const recipeLink = (id) => `${BASE}/?r=${encodeURIComponent(id)}`;

export function capturePendingRecipe() {
  try {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("r");
    if (!id) return sessionStorage.getItem(KEY);
    url.searchParams.delete("r");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (!ID_RE.test(id)) return null;
    sessionStorage.setItem(KEY, id);
    return id;
  } catch {
    return null;
  }
}

export function takePendingRecipe() {
  try {
    const id = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return id && ID_RE.test(id) ? id : null;
  } catch {
    return null;
  }
}
