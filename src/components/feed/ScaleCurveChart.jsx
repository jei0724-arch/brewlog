/* ============================================================
   BREWLOG NOTE — src/components/feed/ScaleCurveChart.jsx
   저울로 기록한 추출 무게 곡선
   ─ curve   = { device, interval(초), weights: [g, ...] }
   ─ compare = 비교할 다른 곡선 (점선으로 겹쳐 그림) — 선택
   ─ live    = 추출 중 실시간 표시 (곡선 끝에 현재 위치 점, 툴팁 대신 현재값)
   ─ target  = 목표 추출량(g) — 가로 점선
   ─ stageEnds: 푸어 단계 경계 시점(초) — 옅은 세로선
   ─ infusion: 에스프레소 인퓨전 길이(초) — 0~그 시점을 주황 띠로, 끝에 "추출" 세로선
     (생략하면 curve.infusion 사용 / 비교 곡선의 compare.infusion은 점선 눈금으로)
   ─ curve.setup === "server": 핸드드립 드로다운 모드 (서버에 떨어진 커피 무게) → 표시만 다르게
     curve.firstDrop(초): 첫 방울 시점 — 드로다운은 그 앞을 회색 띠로, 에스프레소 등은 파란 세로선으로
   ─ recharts 없이 SVG로 직접 그림 (번들 크기 절약)
   ============================================================ */
import { useState, useRef } from "react";
import { fmtT, curveStats } from "../../utils/scaleCurve";

const W = 320, H = 160;
const PAD = { l: 34, r: 10, t: 10, b: 22 };
const font = "'DM Sans',sans-serif";
const MAIN = "var(--espresso)";
const CMP  = "#b07d54"; // latte 계열 — 비교 곡선

function niceMax(v) {
  if (v <= 0) return 10;
  const step = v > 300 ? 100 : v > 100 ? 50 : v > 40 ? 10 : 5;
  return Math.ceil((v * 1.05) / step) * step;
}

const valueAt = (curve, t) => {
  const w = curve?.weights || [];
  if (!w.length) return null;
  const i = Math.round(t / (curve.interval || 1));
  return i < w.length ? w[i] : null; // 곡선이 끝난 뒤는 비교하지 않음
};

export default function ScaleCurveChart({
  curve, compare = null, live = false, target = 0, stageEnds = [],
  minDuration = 0, title, labels = {}, lang, infusion,
}) {
  const [hover, setHover] = useState(null); // 초 단위
  const svgRef = useRef(null);
  const weights = curve?.weights || [];
  const en = lang === "en";
  if (weights.length < 2 && !live && (compare?.weights?.length || 0) < 2) return null;

  const dt = curve?.interval || 1;
  const mainT = Math.max(0, (weights.length - 1) * dt);
  const cmpW = compare?.weights || [];
  const cmpT = cmpW.length > 1 ? (cmpW.length - 1) * (compare.interval || 1) : 0;
  const inf = Number(infusion ?? curve?.infusion) || 0;
  const cmpInf = Number(compare?.infusion) || 0;
  const drop = curve?.setup === "server" ? Number(curve?.firstDrop) || 0 : 0;
  const dropMark = curve?.setup !== "server" && curve?.firstDrop != null ? Number(curve.firstDrop) : null;
  const totalT = Math.max(mainT, cmpT, minDuration, inf + 5, 5);
  const maxW = niceMax(Math.max(...(weights.length ? weights : [0]), ...(cmpW.length ? cmpW : [0]), target || 0));

  const x = (t) => PAD.l + (t / totalT) * (W - PAD.l - PAD.r);
  const y = (g) => PAD.t + (1 - Math.max(0, g) / maxW) * (H - PAD.t - PAD.b);
  const toPath = (w, step) => w.map((g, i) => `${i ? "L" : "M"}${x(i * step).toFixed(1)},${y(g).toFixed(1)}`).join("");
  const mainPath = weights.length > 1 ? toPath(weights, dt) : "";
  const areaPath = mainPath ? `${mainPath}L${x(mainT).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const cmpPath = cmpW.length > 1 ? toPath(cmpW, compare.interval || 1) : "";

  const flowAt = (c, t) => {
    const w = c?.weights || [], step = c?.interval || 1;
    const i = Math.round(t / step), span = Math.max(1, Math.round(2 / step));
    const a = Math.max(0, i - span), b = Math.min(w.length - 1, i + span);
    return b > a ? Math.max(0, (w[b] - w[a]) / ((b - a) * step)) : 0;
  };

  const onMove = (e) => {
    if (live) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const t = ((px - PAD.l) / (W - PAD.l - PAD.r)) * totalT;
    setHover(Math.min(Math.max(t, 0), totalT));
  };

  const yTicks = [0, maxW / 2, maxW];
  const xTicks = [0, totalT / 2, totalT];
  const lastW = weights.length ? weights[weights.length - 1] : 0;
  const hMain = hover != null ? valueAt(curve, hover) : null;
  const hCmp  = hover != null && compare ? valueAt(compare, hover) : null;
  const tipLeft = hover != null ? (x(hover) / W) * 100 : 0;
  const mainLabel = labels.main || (en ? "This brew" : "이번 기록");
  const cmpLabel  = labels.compare || (en ? "Compared" : "비교 기록");

  return (
    <div style={{ marginBottom: "12px" }}>
      {title !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "4px", gap: "8px" }}>
          <span style={{ fontFamily: font, fontSize: "0.72rem", fontWeight: 600, color: "var(--espresso)" }}>
            {title || (en ? "Scale log" : "저울 기록")}
          </span>
          <span style={{ fontFamily: font, fontSize: "0.72rem", color: "var(--muted)", whiteSpace: "nowrap" }}>
            {live ? (en ? "Now " : "현재 ") : (en ? "Final " : "최종 ")}
            <b style={{ color: "var(--espresso)" }}>{lastW.toFixed(live ? 1 : 0)}g</b> · {fmtT(mainT)}
          </span>
        </div>
      )}

      {(curve?.setup === "server" || (compare && (compare.setup || "") !== (curve?.setup || ""))) && (
        <div style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", marginBottom: "4px" }}>
          {curve?.setup === "server" && (en ? "Coffee in the server (drawdown included)" : "서버에 떨어진 커피 무게 (드로다운 포함)")}
          {compare && (compare.setup || "") !== (curve?.setup || "") && (
            <span style={{ color: "#b9560f" }}>
              {curve?.setup === "server" ? " · " : ""}
              {en ? "Measured differently from the compared brew" : "비교 기록과 측정 방식이 달라요 (부은 물 vs 서버 커피)"}
            </span>
          )}
        </div>
      )}

      {compare && (
        <div style={{ display: "flex", gap: "12px", fontFamily: font, fontSize: "0.68rem", color: "var(--muted)", marginBottom: "4px" }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke={MAIN} strokeWidth="2.5" /></svg>{mainLabel}
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
            <svg width="16" height="4" style={{ flexShrink: 0 }}><line x1="0" y1="2" x2="16" y2="2" stroke={CMP} strokeWidth="2" strokeDasharray="4 3" /></svg>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cmpLabel}</span>
          </span>
        </div>
      )}

      <div style={{ position: "relative" }}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
          aria-label={en
            ? `Weight over time: ${Math.round(lastW)} g in ${fmtT(mainT)}`
            : `시간별 무게: ${fmtT(mainT)} 동안 ${Math.round(lastW)}g`}
          style={{ display: "block", touchAction: "pan-y" }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b07d54" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#b07d54" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {inf > 0 && (
            <g>
              <rect x={x(0)} y={PAD.t} width={Math.max(0, x(inf) - x(0))} height={H - PAD.t - PAD.b} fill="#e67e22" opacity="0.09" />
              <text x={(x(0) + x(inf)) / 2} y={PAD.t + 10} textAnchor="middle" fontSize="8.5" fontFamily={font} fill="#e67e22">
                {en ? "Infusion" : "인퓨전"}
              </text>
            </g>
          )}
          {drop > 0 && (
            <g>
              <rect x={x(0)} y={PAD.t} width={Math.max(0, x(drop) - x(0))} height={H - PAD.t - PAD.b} fill="var(--steam)" opacity="0.35" />
              <text x={x(drop) + 3} y={PAD.t + 10} fontSize="8.5" fontFamily={font} fill="var(--muted)">
                {en ? "first drop" : "첫 방울"} {fmtT(drop)}
              </text>
            </g>
          )}
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--divider)" strokeWidth="1" />
              <text x={PAD.l - 5} y={y(v) + 3} textAnchor="end" fontSize="9" fontFamily={font} fill="var(--muted)">{Math.round(v)}g</text>
            </g>
          ))}
          {xTicks.map((t, i) => (
            <text key={i} x={x(t)} y={H - 6} textAnchor={i === 0 ? "start" : i === 2 ? "end" : "middle"} fontSize="9" fontFamily={font} fill="var(--muted)">{fmtT(t)}</text>
          ))}
          {stageEnds.filter((t) => t > 0 && t < totalT).map((t, i) => (
            <line key={i} x1={x(t)} x2={x(t)} y1={PAD.t} y2={H - PAD.b} stroke="var(--steam)" strokeWidth="1" strokeDasharray="3 3" />
          ))}
          {inf > 0 && (
            <g>
              <line x1={x(inf)} x2={x(inf)} y1={PAD.t} y2={H - PAD.b} stroke="#e67e22" strokeWidth="1.2" />
              <text x={x(inf) + 3} y={H - PAD.b - 4} fontSize="8.5" fontFamily={font} fill="#e67e22">
                {en ? "Extract" : "추출"} {fmtT(inf)}
              </text>
            </g>
          )}
          {dropMark != null && (
            <g>
              <line x1={x(dropMark)} x2={x(dropMark)} y1={PAD.t + 14} y2={H - PAD.b} stroke="#2980b9" strokeWidth="1" strokeDasharray="2 2" />
              <circle cx={x(dropMark)} cy={y(0)} r="2.5" fill="#2980b9" />
              <text x={x(dropMark) + 3} y={PAD.t + 22} fontSize="8.5" fontFamily={font} fill="#2980b9">
                {en ? "drop" : "첫 방울"} {dropMark.toFixed(1)}{en ? "s" : "초"}
              </text>
            </g>
          )}
          {cmpInf > 0 && compare && Math.abs(cmpInf - inf) >= 0.5 && (
            <line x1={x(cmpInf)} x2={x(cmpInf)} y1={PAD.t} y2={H - PAD.b} stroke={CMP} strokeWidth="1" strokeDasharray="2 3" />
          )}
          {target > 0 && (
            <g>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(target)} y2={y(target)} stroke="#27ae60" strokeWidth="1" strokeDasharray="2 3" />
              <text x={W - PAD.r} y={y(target) - 3} textAnchor="end" fontSize="9" fontFamily={font} fill="#27ae60">{en ? "target" : "목표"} {Math.round(target)}g</text>
            </g>
          )}
          {cmpPath && <path d={cmpPath} fill="none" stroke={CMP} strokeWidth="1.8" strokeDasharray="5 4" strokeLinejoin="round" opacity="0.9" />}
          {areaPath && <path d={areaPath} fill="url(#curveFill)" />}
          {mainPath && <path d={mainPath} fill="none" stroke={MAIN} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />}
          {live && weights.length > 0 && (
            <circle cx={x(mainT)} cy={y(lastW)} r="4.5" fill="#27ae60" stroke="var(--cream)" strokeWidth="2">
              <animate attributeName="r" values="4;6;4" dur="1.2s" repeatCount="indefinite" />
            </circle>
          )}
          {hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeWidth="1" />
              {hMain != null && <circle cx={x(hover)} cy={y(hMain)} r="4" fill={MAIN} stroke="var(--cream)" strokeWidth="2" />}
              {hCmp != null && <circle cx={x(hover)} cy={y(hCmp)} r="3.5" fill={CMP} stroke="var(--cream)" strokeWidth="2" />}
            </>
          )}
        </svg>
        {hover != null && (hMain != null || hCmp != null) && (
          <div style={{
            position: "absolute", top: 0, left: `${tipLeft}%`,
            transform: `translateX(${tipLeft > 60 ? "-105%" : "5%"})`,
            background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "6px",
            padding: "4px 7px", fontFamily: font, fontSize: "0.66rem", color: "var(--espresso)",
            pointerEvents: "none", whiteSpace: "nowrap", boxShadow: "0 2px 6px rgba(0,0,0,0.08)",
          }}>
            <div style={{ color: "var(--muted)" }}>
              {fmtT(hover)}
              {inf > 0 && (hover < inf
                ? <span style={{ color: "#e67e22" }}> · {en ? "infusion" : "인퓨전"}</span>
                : <span style={{ color: "#27ae60" }}> · {en ? "extraction" : "추출"} {fmtT(hover - inf)}</span>)}
            </div>
            {hMain != null && <div><b>{hMain.toFixed(1)}g</b> · {flowAt(curve, hover).toFixed(1)} g/s</div>}
            {hCmp != null && (
              <div style={{ color: CMP }}>
                {compare && hMain != null ? `${en ? "vs" : "비교"} ${hCmp.toFixed(1)}g (${hMain - hCmp >= 0 ? "+" : ""}${(hMain - hCmp).toFixed(1)})` : `${hCmp.toFixed(1)}g`}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// 두 곡선의 차이 요약 (이번 − 비교). 같은 값이면 "같음"
export function CurveDiff({ curve, compare, lang }) {
  const a = curveStats(curve), b = curveStats(compare);
  if (!a || !b) return null;
  const en = lang === "en";
  const rows = [
    { label: en ? "Final" : "최종량", a: `${Math.round(a.final)}g`, d: a.final - b.final, unit: "g", digits: 0 },
    { label: en ? "Time" : "총 시간", a: fmtT(a.duration), d: a.duration - b.duration, unit: en ? "s" : "초", digits: 0 },
    { label: en ? "Avg flow" : "평균 유량", a: `${a.avgFlow.toFixed(1)}g/s`, d: a.avgFlow - b.avgFlow, unit: "", digits: 1 },
    { label: en ? "Peak flow" : "최대 유량", a: `${a.peakFlow.toFixed(1)}g/s`, d: a.peakFlow - b.peakFlow, unit: "", digits: 1 },
  ];
  if (curve?.firstDrop != null && compare?.firstDrop != null && (curve.setup || "") === (compare.setup || "")) {
    rows.push({ label: en ? "First drop" : "첫 방울", a: `${Number(curve.firstDrop).toFixed(1)}${en ? "s" : "초"}`, d: curve.firstDrop - compare.firstDrop, unit: en ? "s" : "초", digits: 1 });
  }
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))`, gap: "6px", marginBottom: "12px" }}>
      {rows.map((r) => {
        const v = Number(r.d.toFixed(r.digits));
        return (
          <div key={r.label} style={{ background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "8px", padding: "7px 4px", textAlign: "center", fontFamily: font, minWidth: 0 }}>
            <div style={{ fontSize: "0.82rem", fontWeight: 700, color: "var(--espresso)", whiteSpace: "nowrap" }}>{r.a}</div>
            <div style={{ fontSize: "0.66rem", fontWeight: 600, color: v === 0 ? "var(--muted)" : "#b07d54", marginTop: "1px", whiteSpace: "nowrap" }}>
              {v === 0 ? (en ? "same" : "같음") : `${v > 0 ? "+" : ""}${v.toFixed(r.digits)}${r.unit}`}
            </div>
            <div style={{ fontSize: "0.62rem", color: "var(--muted)", marginTop: "1px" }}>{r.label}</div>
          </div>
        );
      })}
    </div>
  );
}
