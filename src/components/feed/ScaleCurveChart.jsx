/* ============================================================
   BREWLOG NOTE — src/components/feed/ScaleCurveChart.jsx
   저울로 기록한 추출 무게 곡선 (레시피 상세, 핸드드립)
   ─ curve = { device, interval(초), weights: [g, ...] }
   ─ 무게 하나만 그림 (축 하나). 유량(g/s)은 마우스/터치 툴팁에만 표시
   ─ stageEnds: 푸어 단계 경계 시점(초) — 옅은 세로선으로 표시
   ─ recharts 없이 SVG로 직접 그림 (번들 크기 절약)
   ============================================================ */
import { useState, useRef } from "react";

const W = 320, H = 150;
const PAD = { l: 34, r: 10, t: 10, b: 22 };
const font = "'DM Sans',sans-serif";

function fmtT(s) {
  const m = Math.floor(s / 60), sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}
function niceMax(v) {
  if (v <= 0) return 10;
  const step = v > 300 ? 100 : v > 100 ? 50 : 20;
  return Math.ceil(v / step) * step;
}

export default function ScaleCurveChart({ curve, stageEnds = [], lang }) {
  const [hover, setHover] = useState(null);
  const svgRef = useRef(null);
  const weights = curve?.weights || [];
  if (weights.length < 2) return null;

  const dt = curve.interval || 1;
  const totalT = (weights.length - 1) * dt;
  const maxW = niceMax(Math.max(...weights));
  const x = (t) => PAD.l + (t / totalT) * (W - PAD.l - PAD.r);
  const y = (w) => PAD.t + (1 - Math.max(0, w) / maxW) * (H - PAD.t - PAD.b);
  const path = weights.map((w, i) => `${i ? "L" : "M"}${x(i * dt).toFixed(1)},${y(w).toFixed(1)}`).join("");
  const flowAt = (i) => {
    const a = Math.max(0, i - 2), b = Math.min(weights.length - 1, i + 2);
    return b > a ? (weights[b] - weights[a]) / ((b - a) * dt) : 0;
  };
  const en = lang === "en";
  const yTicks = [0, maxW / 2, maxW];
  const finalW = weights[weights.length - 1];

  const onMove = (e) => {
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const t = ((px - PAD.l) / (W - PAD.l - PAD.r)) * totalT;
    const i = Math.round(Math.min(Math.max(t, 0), totalT) / dt);
    setHover(i);
  };

  const hi = hover != null ? hover : null;
  const tipLeft = hi != null ? (x(hi * dt) / W) * 100 : 0;

  return (
    <div style={{ marginBottom: "12px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "4px" }}>
        <span style={{ fontFamily: font, fontSize: "0.68rem", fontWeight: 700, color: "var(--muted)", letterSpacing: "0.06em", textTransform: "uppercase" }}>
          {en ? "Scale log" : "저울 기록"}
        </span>
        <span style={{ fontFamily: font, fontSize: "0.7rem", color: "var(--muted)" }}>
          {en ? "Final" : "최종"} <b style={{ color: "var(--espresso)" }}>{Math.round(finalW)}g</b> · {fmtT(totalT)}
        </span>
      </div>
      <div style={{ position: "relative" }}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
          aria-label={en
            ? `Weight over time: ${Math.round(finalW)} g in ${fmtT(totalT)}`
            : `시간별 무게: ${fmtT(totalT)} 동안 ${Math.round(finalW)}g`}
          style={{ display: "block", touchAction: "pan-y" }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--divider)" strokeWidth="1" />
              <text x={PAD.l - 5} y={y(v) + 3} textAnchor="end" fontSize="9" fontFamily={font} fill="var(--muted)">{v}g</text>
            </g>
          ))}
          {stageEnds.filter((t) => t > 0 && t < totalT).map((t, i) => (
            <line key={i} x1={x(t)} x2={x(t)} y1={PAD.t} y2={H - PAD.b} stroke="var(--steam)" strokeWidth="1" strokeDasharray="3 3" />
          ))}
          <text x={PAD.l} y={H - 6} fontSize="9" fontFamily={font} fill="var(--muted)">0:00</text>
          <text x={W - PAD.r} y={H - 6} textAnchor="end" fontSize="9" fontFamily={font} fill="var(--muted)">{fmtT(totalT)}</text>
          <path d={path} fill="none" stroke="var(--espresso)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {hi != null && (
            <>
              <line x1={x(hi * dt)} x2={x(hi * dt)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeWidth="1" />
              <circle cx={x(hi * dt)} cy={y(weights[hi])} r="4" fill="var(--espresso)" stroke="var(--cream)" strokeWidth="2" />
            </>
          )}
        </svg>
        {hi != null && (
          <div style={{
            position: "absolute", top: 0, left: `${tipLeft}%`,
            transform: `translateX(${tipLeft > 60 ? "-105%" : "5%"})`,
            background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "6px",
            padding: "4px 7px", fontFamily: font, fontSize: "0.66rem", color: "var(--espresso)",
            pointerEvents: "none", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
          }}>
            <div style={{ color: "var(--muted)" }}>{fmtT(hi * dt)}</div>
            <div><b>{weights[hi].toFixed(1)}g</b> · {Math.max(0, flowAt(hi)).toFixed(1)} g/s</div>
          </div>
        )}
      </div>
    </div>
  );
}
