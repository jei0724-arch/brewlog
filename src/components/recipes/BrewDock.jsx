/* ============================================================
   BREWLOG NOTE — src/components/recipes/BrewDock.jsx
   추출 중 하단 고정 조작 바
   ─ 추출이 진행되는 동안 RecipeModal 하단 바(취소/기록 저장)를 숨기고,
     그 자리(dock 요소)에 타이머 조작 버튼을 portal로 띄움 → 작은 화면에서
     스크롤 위치와 상관없이 "종료"가 항상 같은 자리에 있고, 저장·취소를 잘못 누를 일이 없음
   ─ dock이 없으면(다른 화면에서 쓸 때) 그 자리에 그대로 그림
   ─ DockStatus: 경과 시간 · 무게 · 유량 한 줄 요약
   ─ DockButton: kind = stop(가장 큼, 진한 색) | go(초록) | stage(주황 테두리) | drop(파랑 테두리)
   ─ HoldResetButton: 진행 중 초기화는 기록을 날리므로 두 번 눌러야 동작 (3초 안에 한 번 더)
   ============================================================ */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const font = "'DM Sans',sans-serif";

export default function BrewDock({ dock, children }) {
  const body = (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", width: "100%" }}>{children}</div>
  );
  return dock ? createPortal(body, dock) : body;
}

export function DockStatus({ time, grams, flow, color = "#27ae60", label, lang }) {
  const en = lang === "en";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "10px", fontFamily: font, fontVariantNumeric: "tabular-nums", minWidth: 0 }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "0.62rem", fontWeight: 800, letterSpacing: "0.1em", color, whiteSpace: "nowrap" }}>
        <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: color, animation: "dockPulse 1.2s ease-in-out infinite" }} />
        {label || (en ? "BREWING" : "추출 중")}
      </span>
      <style>{"@keyframes dockPulse{0%,100%{opacity:1}50%{opacity:.3}}"}</style>
      <span style={{ fontSize: "1.05rem", fontWeight: 700, color: "var(--espresso)" }}>{time}</span>
      {grams != null && (
        <span style={{ marginLeft: "auto", fontSize: "0.95rem", fontWeight: 700, color: "var(--espresso)", whiteSpace: "nowrap" }}>
          {grams.toFixed(1)}<span style={{ fontSize: "0.65rem", color: "var(--muted)", marginLeft: "1px" }}>g</span>
          {flow != null && (
            <span style={{ fontSize: "0.7rem", fontWeight: 600, color: "#3b8fd4", marginLeft: "8px" }}>{flow.toFixed(1)} g/s</span>
          )}
        </span>
      )}
    </div>
  );
}

const KIND = {
  stop:  { bg: "var(--espresso)", fg: "var(--cream)", border: "var(--espresso)", flex: 1.6 },
  go:    { bg: "#27ae60", fg: "#fff", border: "#27ae60", flex: 1.6 },
  stage: { bg: "transparent", fg: "#c0620f", border: "#e67e22", flex: 1 },
  drop:  { bg: "transparent", fg: "#21618c", border: "#2980b9", flex: 1 },
};

export function DockButton({ kind = "stop", onClick, children, icon }) {
  const k = KIND[kind];
  return (
    <button type="button" onClick={onClick}
      style={{
        flex: k.flex, minWidth: 0, minHeight: "50px", padding: "0 10px", borderRadius: "12px",
        border: `1.5px solid ${k.border}`, background: k.bg, color: k.fg,
        fontFamily: font, fontSize: "0.92rem", fontWeight: 700, cursor: "pointer",
        display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "7px",
        whiteSpace: "nowrap", touchAction: "manipulation",
      }}>
      {icon}{children}
    </button>
  );
}

export const StopIcon = () => <svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor" /></svg>;
export const PlayIcon = () => <svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 1.5v9l8-4.5z" fill="currentColor" /></svg>;
export const PlusIcon = () => <svg width="13" height="13" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>;
export const DropIcon = () => <svg width="11" height="13" viewBox="0 0 10 12" aria-hidden="true"><path d="M5 .8C3.4 3.3 1.5 5.4 1.5 7.6a3.5 3.5 0 007 0C8.5 5.4 6.6 3.3 5 .8z" fill="currentColor" /></svg>;

export function HoldResetButton({ onReset, lang }) {
  const [armed, setArmed] = useState(false);
  const tRef = useRef(null);
  useEffect(() => () => clearTimeout(tRef.current), []);
  const en = lang === "en";
  return (
    <button type="button"
      onClick={() => {
        if (armed) { clearTimeout(tRef.current); setArmed(false); onReset(); return; }
        setArmed(true);
        tRef.current = setTimeout(() => setArmed(false), 3000);
      }}
      aria-label={en ? "Reset timer" : "타이머 초기화"}
      style={{
        flex: armed ? 1 : "0 0 auto", minHeight: "50px", padding: "0 12px", borderRadius: "12px",
        border: `1px solid ${armed ? "#c0392b" : "var(--steam)"}`, background: armed ? "#fdecea" : "transparent",
        color: armed ? "#c0392b" : "var(--muted)", fontFamily: font, fontSize: armed ? "0.78rem" : "0.74rem",
        fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap", touchAction: "manipulation",
      }}>
      {armed ? (en ? "Tap again to reset" : "한 번 더 누르면 초기화") : (en ? "Reset" : "초기화")}
    </button>
  );
}
