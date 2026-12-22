/* ============================================================
   BREWLOG NOTE — src/hooks/usePersistedFlag.js
   localStorage에 "1"/"0"으로 저장되는 켜짐/꺼짐 값 (타이머 자동 종료 옵션 등)
   ─ legacyKey: 예전에 쓰던 키 — 새 키가 아직 없을 때 처음 한 번 기본값으로 사용
   ============================================================ */
import { useState } from "react";

function read(key, fallback, legacyKey) {
  try {
    const v = localStorage.getItem(key);
    if (v != null) return v === "1";
    if (legacyKey) {
      const old = localStorage.getItem(legacyKey);
      if (old != null) return old !== "0";
    }
  } catch { /* 저장소 막힘 */ }
  return fallback;
}

export function usePersistedFlag(key, fallback, legacyKey) {
  const [on, setOn] = useState(() => read(key, fallback, legacyKey));
  const set = (v) => {
    setOn(v);
    try { localStorage.setItem(key, v ? "1" : "0"); } catch { /* 저장소 막힘 */ }
  };
  return [on, set];
}

