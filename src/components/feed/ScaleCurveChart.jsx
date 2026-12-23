/* ============================================================
   BREWLOG NOTE — src/components/feed/ScaleCurveChart.jsx
   저울로 기록한 추출 무게 곡선 (무게 + 유량 이중 축)
   ─ curve   = { device, interval(초), weights: [g, ...] }
   ─ compare = 비교할 다른 곡선 (점선으로 겹쳐 그림) — 선택
   ─ live    = 추출 중 실시간 표시 (LIVE 배지, 곡선 끝 현재값 말풍선, 지금 시점 세로선)
   ─ target  = 목표 추출량(g) — 가로 점선
   ─ stageEnds: 푸어 단계 경계 시점(초) — 단계별로 번갈아 옅은 띠 + 위쪽에 단계 번호
   ─ infusion: 에스프레소 인퓨전 길이(초) — 0~그 시점을 주황 띠로, 끝에 "추출" 세로선
     (생략하면 curve.infusion 사용 / 비교 곡선의 compare.infusion은 점선 눈금으로)
   ─ curve.setup === "server": 핸드드립 드로다운 모드 (서버에 떨어진 커피 무게) → 표시만 다르게
     curve.firstDrop(초): 첫 방울 시점 — 드로다운은 그 앞을 회색 띠로, 에스프레소 등은 파란 세로선으로
   ─ 유량(g/s): 약 2초 창의 무게 변화로 계산하고 살짝 다듬어 오른쪽 축에 파란 선으로 (showFlow)
   ─ 요약 줄: 시간 / 무게 / 유량(실시간은 현재, 끝나면 평균) / 최대 유량 — 비교 중엔 CurveDiff가 대신
   ─ live + compare: 비교 곡선을 "가이드"로 — 지금 시점의 가이드 위치에 점, 현재 무게와의 차이를 요약 줄에 (앞서/뒤처짐)
   ─ 인퓨전 끝·첫 방울 라벨은 아래쪽에 두고, 시점이 가까우면 위아래로 쌓아 겹치지 않게
   ─ recharts 없이 SVG로 직접 그림 (번들 크기 절약)
   ============================================================ */
import { useState, useRef, useId } from "react";
import { fmtT, curveStats, flowSeries } from "../../utils/scaleCurve";

const W = 340, H = 196;
const PAD = { l: 36, r: 32, t: 20, b: 22 };
const font = "'DM Sans',sans-serif";
const MAIN = "var(--espresso)";
const CMP  = "#b07d54";  // latte 계열 — 비교 곡선
const FLOW = "#3b8fd4";  // 유량
const TGT  = "#27ae60";

// 눈금 간격: 1·2·5 계열로 n칸 안쪽
function niceStep(range, n) {
  const raw = Math.max(range, 1e-6) / n;
  const p = 10 ** Math.floor(Math.log10(raw));
  const m = raw / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}
const niceTop = (v, n) => { const st = niceStep(v * 1.05, n); return { max: Math.max(st, Math.ceil((v * 1.05) / st) * st), step: st }; };
const TIME_STEPS = [5, 10, 15, 20, 30, 60, 90, 120, 180, 300];

const valueAt = (curve, t) => {
  const w = curve?.weights || [];
  if (!w.length) return null;
  const i = Math.round(t / (curve.interval || 1));
  return i < w.length ? w[i] : null; // 곡선이 끝난 뒤는 비교하지 않음
};

export default function ScaleCurveChart({
  curve, compare = null, live = false, target = 0, stageEnds = [],
  minDuration = 0, title, labels = {}, lang, infusion, showFlow = true,
}) {
  const [hover, setHover] = useState(null); // 초 단위
  const svgRef = useRef(null);
  const uid = useId().replace(/:/g, "");
  const weights = curve?.weights || [];
  const en = lang === "en";
  if (weights.length < 2 && !live && (compare?.weights?.length || 0) < 2) return null;

  const dt = curve?.interval || 1;
  const mainT = Math.max(0, (weights.length - 1) * dt);
  const cmpW = compare?.weights || [];
  const cmpDt = compare?.interval || 1;
  const cmpT = cmpW.length > 1 ? (cmpW.length - 1) * cmpDt : 0;
  const inf = Number(infusion ?? curve?.infusion) || 0;
  const cmpInf = Number(compare?.infusion) || 0;
  const drop = curve?.setup === "server" ? Number(curve?.firstDrop) || 0 : 0;
  const dropMark = curve?.setup !== "server" && curve?.firstDrop != null ? Number(curve.firstDrop) : null;
  // 실시간: 오른쪽 끝이 너무 붙지 않게 여유 15%
  const totalT = Math.max(live ? mainT * 1.15 : mainT, cmpT, minDuration, inf + 5, live ? 20 : 5);

  const flows = showFlow && weights.length > 2 ? flowSeries(curve) : [];
  const peakFlow = flows.length ? Math.max(...flows) : 0;
  const yW = niceTop(Math.max(...(weights.length ? weights : [0]), ...(cmpW.length ? cmpW : [0]), target || 0, 10), 4);
  // 유량 축: 무게 눈금과 같은 줄 수로, 칸 간격은 0.5·1·2… 단위
  const nW = Math.round(yW.max / yW.step);
  const fStep = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 10, 20].find((v) => v * nW >= Math.max(peakFlow, live ? 3 : 1) * 1.1) || 20;
  const yF = { max: fStep * nW };
  const showFlowAxis = flows.length > 0;

  const plotW = W - PAD.l - PAD.r, plotH = H - PAD.t - PAD.b;
  const x = (t) => PAD.l + (t / totalT) * plotW;
  const y = (g) => PAD.t + (1 - Math.max(0, g) / yW.max) * plotH;
  const yf = (f) => PAD.t + (1 - Math.min(Math.max(0, f), yF.max) / yF.max) * plotH;
  const toPath = (arr, step, fy) => arr.map((v, i) => `${i ? "L" : "M"}${x(i * step).toFixed(1)},${fy(v).toFixed(1)}`).join("");
  const mainPath = weights.length > 1 ? toPath(weights, dt, y) : "";
  const areaPath = mainPath ? `${mainPath}L${x(mainT).toFixed(1)},${y(0)}L${x(0)},${y(0)}Z` : "";
  const cmpPath = cmpW.length > 1 ? toPath(cmpW, cmpDt, y) : "";
  const flowPath = showFlowAxis ? toPath(flows, dt, yf) : "";
  const flowArea = flowPath ? `${flowPath}L${x(mainT).toFixed(1)},${yf(0)}L${x(0)},${yf(0)}Z` : "";

  const onMove = (e) => {
    if (live) return;
    const rect = svgRef.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const t = ((px - PAD.l) / plotW) * totalT;
    setHover(Math.min(Math.max(t, 0), totalT));
  };

  // 눈금
  const wTicks = []; for (let v = 0; v <= yW.max + 1e-6; v += yW.step) wTicks.push(v);
  const fTicks = wTicks.map((_, i) => +(fStep * i).toFixed(2));
  const tStep = TIME_STEPS.find((s) => totalT / s <= 6) || 600;
  const tTicks = []; for (let t = 0; t <= totalT + 1e-6; t += tStep) tTicks.push(t);

  // 단계 띠 (경계 → 구간)
  const ends = stageEnds.filter((t) => t > 0);
  const bands = ends.map((end, i) => ({ from: i ? ends[i - 1] : 0, to: end, n: i + 1 })).filter((b) => b.from < totalT);

  const lastW = weights.length ? weights[weights.length - 1] : 0;
  // 가이드(실시간 비교): 지금 시점의 가이드 무게 — 가이드가 먼저 끝났으면 마지막 값
  const guideOn = live && cmpW.length > 1 && weights.length > 0;
  const guideW = guideOn ? (valueAt(compare, mainT) ?? cmpW[cmpW.length - 1]) : null;
  const guideDiff = guideOn ? lastW - guideW : 0;
  const guideTol = Math.max(3, (guideW || 0) * 0.05); // ±5% (최소 3g) 안쪽이면 "맞춰 가는 중"
  const guideColor = Math.abs(guideDiff) <= guideTol ? TGT : "#d35400";
  const nowFlow = flows.length ? flows[flows.length - 1] : 0;
  const hMain = hover != null ? valueAt(curve, hover) : null;
  const hCmp  = hover != null && compare ? valueAt(compare, hover) : null;
  const hFlow = hover != null && flows.length ? flows[Math.min(flows.length - 1, Math.round(hover / dt))] : null;
  const tipLeft = hover != null ? (x(hover) / W) * 100 : 0;
  const mainLabel = labels.main || (en ? "This brew" : "이번 기록");
  const cmpLabel  = labels.compare || (en ? "Compared" : "비교 기록");

  // 요약 줄
  const st = !live ? curveStats(curve) : null;
  const statCells = guideOn ? [
    { k: en ? "Time" : "시간", v: fmtT(mainT) },
    { k: en ? "Weight" : "무게", v: `${lastW.toFixed(1)}`, u: "g" },
    { k: en ? `Guide ${Math.round(guideW)}g` : `가이드 ${Math.round(guideW)}g`,
      v: Math.abs(guideDiff) < 0.5 ? "±0" : `${guideDiff > 0 ? "+" : ""}${guideDiff.toFixed(0)}`, u: "g", c: guideColor,
      s: Math.abs(guideDiff) <= guideTol ? (en ? "on track" : "잘 맞음") : guideDiff > 0 ? (en ? "ahead" : "빠름") : (en ? "behind" : "느림") },
    showFlowAxis && { k: en ? "Flow now" : "현재 유량", v: nowFlow.toFixed(1), u: "g/s", c: FLOW },
  ].filter(Boolean) : weights.length > 1 && !compare ? [
    { k: en ? "Time" : "시간", v: fmtT(mainT) },
    { k: live ? (en ? "Weight" : "무게") : (en ? "Final" : "최종"), v: `${lastW.toFixed(1)}`, u: "g" },
    showFlowAxis && (live
      ? { k: en ? "Flow now" : "현재 유량", v: nowFlow.toFixed(1), u: "g/s", c: FLOW }
      : { k: en ? "Avg flow" : "평균 유량", v: (st?.avgFlow || 0).toFixed(1), u: "g/s", c: FLOW }),
    showFlowAxis && { k: en ? "Peak flow" : "최대 유량", v: peakFlow.toFixed(1), u: "g/s" },
  ].filter(Boolean) : [];

  // 실시간 현재값 말풍선 위치
  const pillX = Math.min(W - PAD.r - 2, Math.max(PAD.l + 2, x(mainT)));
  // 바닥 근처(인퓨전 중 0g 등)에선 아래쪽 시점 라벨과 겹치지 않게 더 위로
  const pillUp = Math.max(PAD.t + 2, y(lastW) - (y(lastW) > H - PAD.b - 30 ? 40 : 22));
  // 목표 라벨 줄(목표선 바로 위)과 겹치면 점 아래로
  const pillY = target > 0 && Math.abs(pillUp + 7.5 - (y(target) - 6)) < 14 ? y(lastW) + 8 : pillUp;
  const pillText = `${lastW.toFixed(1)}g`;
  const pillW = pillText.length * 5.6 + 10;

  const axisTxt = { fontSize: 8.5, fontFamily: font, fill: "var(--muted)" };
  // 선 위에 얹는 라벨: 배경색 테두리로 선과 겹쳐도 읽히게
  const halo = { stroke: "var(--cream)", strokeWidth: 3, strokeLinejoin: "round", paintOrder: "stroke" };
  // 인퓨전 끝·첫 방울 라벨: 둘 다 아래쪽, 가까우면(60px 안) 첫 방울을 한 줄 위로
  const infLabelY = H - PAD.b - 4;
  const dropLabelY = dropMark != null && inf > 0 && Math.abs(x(dropMark) - x(inf)) < 60 ? infLabelY - 11 : infLabelY;

  return (
    <div style={{ marginBottom: "12px", width: "100%" }}>
      {title !== null && (
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "6px", gap: "8px" }}>
          <span style={{ fontFamily: font, fontSize: "0.74rem", fontWeight: 700, color: "var(--espresso)", letterSpacing: "0.01em" }}>
            {title || (en ? "Scale log" : "저울 기록")}
          </span>
          {live ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", fontFamily: font, fontSize: "0.6rem", fontWeight: 800, letterSpacing: "0.12em", color: "#e74c3c" }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#e74c3c", animation: "curveLivePulse 1.2s ease-in-out infinite" }} />
              LIVE
            </span>
          ) : curve?.device ? (
            <span style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{curve.device}</span>
          ) : null}
        </div>
      )}
      <style>{"@keyframes curveLivePulse{0%,100%{opacity:1}50%{opacity:.25}}"}</style>

      {statCells.length > 0 && (
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${statCells.length}, minmax(0,1fr))`, border: "1px solid var(--divider)", borderRadius: "10px", background: "var(--foam)", marginBottom: "6px", overflow: "hidden" }}>
          {statCells.map((c, i) => (
            <div key={c.k} style={{ padding: "6px 4px", textAlign: "center", borderLeft: i ? "1px solid var(--divider)" : "none", minWidth: 0 }}>
              <div style={{ fontFamily: font, fontSize: "0.56rem", color: "var(--muted)", letterSpacing: "0.04em", whiteSpace: "nowrap" }}>{c.k}</div>
              <div style={{ fontFamily: font, fontSize: "0.92rem", fontWeight: 700, color: c.c || "var(--espresso)", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", lineHeight: 1.25 }}>
                {c.v}{c.u && <span style={{ fontSize: "0.58rem", fontWeight: 500, color: "var(--muted)", marginLeft: "1px" }}>{c.u}</span>}
              </div>
              {c.s && <div style={{ fontFamily: font, fontSize: "0.54rem", fontWeight: 700, color: c.c, lineHeight: 1.1 }}>{c.s}</div>}
            </div>
          ))}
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

      {/* 범례 */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", fontFamily: font, fontSize: "0.64rem", color: "var(--muted)", marginBottom: "2px" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
          <svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke={MAIN} strokeWidth="2.5" /></svg>
          {compare ? mainLabel : (en ? "Weight (g)" : "무게 (g)")}
        </span>
        {showFlowAxis && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}>
            <svg width="16" height="4"><line x1="0" y1="2" x2="16" y2="2" stroke={FLOW} strokeWidth="2" /></svg>
            {en ? "Flow (g/s)" : "유량 (g/s)"}
          </span>
        )}
        {compare && (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", minWidth: 0, maxWidth: "100%" }}>
            <svg width="16" height="4" style={{ flexShrink: 0 }}><line x1="0" y1="2" x2="16" y2="2" stroke={CMP} strokeWidth="2" strokeDasharray="4 3" /></svg>
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cmpLabel}</span>
          </span>
        )}
      </div>

      <div style={{ position: "relative" }}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} width="100%" role="img"
          aria-label={en
            ? `Weight over time: ${Math.round(lastW)} g in ${fmtT(mainT)}`
            : `시간별 무게: ${fmtT(mainT)} 동안 ${Math.round(lastW)}g`}
          style={{ display: "block", touchAction: "pan-y", userSelect: "none" }}
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <linearGradient id={`cw${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#b07d54" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#b07d54" stopOpacity="0.02" />
            </linearGradient>
            <linearGradient id={`cf${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={FLOW} stopOpacity="0.16" />
              <stop offset="100%" stopColor={FLOW} stopOpacity="0" />
            </linearGradient>
            <clipPath id={`cp${uid}`}><rect x={PAD.l} y={PAD.t - 2} width={plotW} height={plotH + 2} /></clipPath>
          </defs>

          {/* 단계 띠 + 번호 */}
          {bands.map((b) => (
            <g key={b.n}>
              {b.n % 2 === 0 && <rect x={x(b.from)} y={PAD.t} width={Math.max(0, x(Math.min(b.to, totalT)) - x(b.from))} height={plotH} fill="var(--steam)" opacity="0.45" />}
              <text x={(x(b.from) + x(Math.min(b.to, totalT))) / 2} y={PAD.t - 5} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily={font} fill="var(--muted)">{b.n}</text>
              {b.to < totalT && <line x1={x(b.to)} x2={x(b.to)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeOpacity="0.35" strokeWidth="1" strokeDasharray="2 3" />}
            </g>
          ))}
          {inf > 0 && (
            <g>
              <rect x={x(0)} y={PAD.t} width={Math.max(0, x(inf) - x(0))} height={plotH} fill="#e67e22" opacity="0.09" />
              <text x={(x(0) + x(inf)) / 2} y={PAD.t - 5} textAnchor="middle" fontSize="8" fontWeight="700" fontFamily={font} fill="#e67e22">
                {en ? "PRE-INFUSION" : "인퓨전"}
              </text>
            </g>
          )}
          {drop > 0 && (
            <g>
              <rect x={x(0)} y={PAD.t} width={Math.max(0, x(drop) - x(0))} height={plotH} fill="var(--steam)" opacity="0.5" />
              <text x={x(drop) + 3} y={PAD.t + 10} fontSize="8.5" fontFamily={font} fill="var(--muted)" {...halo}>
                {en ? "first drop" : "첫 방울"} {fmtT(drop)}
              </text>
            </g>
          )}

          {/* 격자 + 축 */}
          {wTicks.map((v, i) => (
            <g key={`w${i}`}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="var(--muted)" strokeOpacity={i === 0 ? 0.5 : 0.14} strokeWidth="1" />
              <text x={PAD.l - 5} y={y(v) + 3} textAnchor="end" {...axisTxt}>{Math.round(v)}</text>
              {showFlowAxis && <text x={W - PAD.r + 5} y={y(v) + 3} textAnchor="start" {...axisTxt} fill={FLOW} fillOpacity="0.85">{fTicks[i]}</text>}
            </g>
          ))}
          {tTicks.map((t, i) => (
            <g key={`t${i}`}>
              {i > 0 && <line x1={x(t)} x2={x(t)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeOpacity="0.1" strokeWidth="1" />}
              <line x1={x(t)} x2={x(t)} y1={H - PAD.b} y2={H - PAD.b + 3} stroke="var(--muted)" strokeOpacity="0.5" />
              <text x={x(t)} y={H - 7} textAnchor={i === 0 ? "start" : "middle"} {...axisTxt}>{fmtT(t)}</text>
            </g>
          ))}
          <text x={PAD.l - 5} y={PAD.t - 10} textAnchor="end" {...axisTxt} fontWeight="700">g</text>
          {showFlowAxis && <text x={W - PAD.r + 5} y={PAD.t - 10} textAnchor="start" {...axisTxt} fontWeight="700" fill={FLOW}>g/s</text>}

          {inf > 0 && (
            <g>
              <line x1={x(inf)} x2={x(inf)} y1={PAD.t} y2={H - PAD.b} stroke="#e67e22" strokeWidth="1.2" />
            </g>
          )}
          {dropMark != null && (
            <g>
              <line x1={x(dropMark)} x2={x(dropMark)} y1={PAD.t} y2={H - PAD.b} stroke="#2980b9" strokeWidth="1" strokeDasharray="2 2" />
              <circle cx={x(dropMark)} cy={y(0)} r="2.5" fill="#2980b9" />
            </g>
          )}
          {cmpInf > 0 && compare && Math.abs(cmpInf - inf) >= 0.5 && (
            <line x1={x(cmpInf)} x2={x(cmpInf)} y1={PAD.t} y2={H - PAD.b} stroke={CMP} strokeWidth="1" strokeDasharray="2 3" />
          )}
          {target > 0 && (
            <g>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(target)} y2={y(target)} stroke={TGT} strokeWidth="1.2" strokeDasharray="4 3" />
              <rect x={W - PAD.r - (en ? 53 : 47)} y={y(target) - 11} width={en ? 50 : 44} height="10" rx="3" fill="var(--cream)" opacity="0.9" />
              <text x={W - PAD.r - 6} y={y(target) - 3} textAnchor="end" fontSize="8.5" fontWeight="700" fontFamily={font} fill={TGT}>{en ? "target" : "목표"} {Math.round(target)}g</text>
            </g>
          )}

          <g clipPath={`url(#cp${uid})`}>
            {flowArea && <path d={flowArea} fill={`url(#cf${uid})`} />}
            {flowPath && <path d={flowPath} fill="none" stroke={FLOW} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />}
            {cmpPath && <path d={cmpPath} fill="none" stroke={CMP} strokeWidth={guideOn ? 2.2 : 1.8} strokeDasharray="5 4" strokeLinejoin="round" opacity="0.9" />}
            {areaPath && <path d={areaPath} fill={`url(#cw${uid})`} />}
            {mainPath && <path d={mainPath} fill="none" stroke={MAIN} strokeWidth="2.3" strokeLinejoin="round" strokeLinecap="round" />}
          </g>

          {/* 시점 라벨은 곡선 위 레이어에 (선에 가려지지 않게) */}
          {inf > 0 && (
            <text x={x(inf) + 3} y={infLabelY} fontSize="8.5" fontFamily={font} fill="#e67e22" {...halo}>
              {en ? "Extract" : "추출"} {fmtT(inf)}
            </text>
          )}
          {dropMark != null && (
            <text x={x(dropMark) + 3} y={dropLabelY} fontSize="8.5" fontFamily={font} fill="#2980b9" {...halo}>
              {en ? "drop" : "첫 방울"} {dropMark.toFixed(1)}{en ? "s" : "초"}
            </text>
          )}
          {guideOn && (
            <g>
              {/* 가이드와 현재 무게 사이 차이 막대 */}
              <line x1={x(mainT)} x2={x(mainT)} y1={y(guideW)} y2={y(lastW)} stroke={guideColor} strokeWidth="3" strokeOpacity="0.35" strokeLinecap="round" />
              <circle cx={x(mainT)} cy={y(guideW)} r="4" fill="var(--cream)" stroke={CMP} strokeWidth="2" />
            </g>
          )}
          {live && weights.length > 0 && (
            <g>
              <line x1={x(mainT)} x2={x(mainT)} y1={PAD.t} y2={H - PAD.b} stroke="#27ae60" strokeOpacity="0.5" strokeWidth="1" />
              {showFlowAxis && <circle cx={x(mainT)} cy={yf(nowFlow)} r="3" fill={FLOW} stroke="var(--cream)" strokeWidth="1.5" />}
              <circle cx={x(mainT)} cy={y(lastW)} r="4.5" fill="#27ae60" stroke="var(--cream)" strokeWidth="2">
                <animate attributeName="r" values="4;6;4" dur="1.2s" repeatCount="indefinite" />
              </circle>
              <g transform={`translate(${Math.min(W - PAD.r - pillW, Math.max(PAD.l, pillX - pillW / 2)).toFixed(1)},${pillY.toFixed(1)})`}>
                <rect width={pillW} height="15" rx="7.5" fill="var(--espresso)" />
                <text x={pillW / 2} y="10.6" textAnchor="middle" fontSize="9" fontWeight="700" fontFamily={font} fill="var(--cream)">{pillText}</text>
              </g>
            </g>
          )}
          {hover != null && (
            <>
              <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} stroke="var(--muted)" strokeWidth="1" />
              {hFlow != null && <circle cx={x(hover)} cy={yf(hFlow)} r="3" fill={FLOW} stroke="var(--cream)" strokeWidth="1.5" />}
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
            {hMain != null && <div><b>{hMain.toFixed(1)}g</b>{hFlow != null && <span style={{ color: FLOW }}> · {hFlow.toFixed(1)} g/s</span>}</div>}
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
