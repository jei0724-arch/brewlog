// 임시 미리보기 — 확인 후 삭제
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "./styles/global.css";
import ScaleCurveChart, { CurveDiff } from "./components/feed/ScaleCurveChart";

const dt = 0.5;
// 핸드드립: 블루밍 40g → 120g → 200g → 260g, 드로다운
function pourover(scale = 1, shift = 0) {
  const w = []; let g = 0;
  const pours = [[0, 10, 40], [40, 55, 120], [75, 90, 200], [105, 120, 260]];
  for (let t = 0; t <= 165; t += dt) {
    const p = pours.find(([a, b]) => t >= a + shift && t < b + shift);
    if (p) g = Math.min(p[2] * scale, g + ((p[2] * scale - (pours[pours.indexOf(p) - 1]?.[2] || 0) * scale) / (p[1] - p[0])) * dt);
    w.push(+(g + (Math.random() - 0.5) * 0.3).toFixed(1));
  }
  return { device: "Timemore Black Mirror Basic 2", interval: dt, weights: w };
}
function espresso() {
  const w = [];
  for (let t = 0; t <= 30; t += dt) {
    const g = t < 7 ? 0 : t < 9 ? (t - 7) * 0.6 : 1.2 + (t - 9) * 1.75;
    w.push(+Math.min(38, g).toFixed(1));
  }
  return { device: "Timemore Black Mirror Basic 2", interval: dt, weights: w, infusion: 7, firstDrop: 7.8 };
}
const full = pourover();
const cmp = pourover(0.96, 4);

function Live() {
  const [n, setN] = useState(40);
  useEffect(() => { const id = setInterval(() => setN((v) => (v >= full.weights.length ? 40 : v + 1)), 120); return () => clearInterval(id); }, []);
  return <ScaleCurveChart curve={{ ...full, weights: full.weights.slice(0, n) }} live target={260} stageEnds={[40, 75, 105]} minDuration={150} title="추출 중 (실시간)" />;
}

const Card = ({ h, children }) => (
  <div style={{ background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: 14, padding: 14, marginBottom: 16 }}>
    <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, fontFamily: "'DM Sans',sans-serif" }}>{h}</div>{children}
  </div>
);

ReactDOM.createRoot(document.getElementById("root")).render(
  <div style={{ maxWidth: 380, margin: "0 auto", padding: 16, background: "var(--cream)", minHeight: "100vh" }}>
    <Card h="① 핸드드립 — 추출 중 LIVE"><Live /></Card>
    <Card h="② 핸드드립 — 추출 완료 (그래프를 터치/호버하면 값 표시)"><ScaleCurveChart curve={full} target={260} stageEnds={[40, 75, 105]} /></Card>
    <Card h="③ 에스프레소 — 인퓨전 + 첫 방울"><ScaleCurveChart curve={espresso()} target={36} /></Card>
    <Card h="④ 이전 기록과 비교"><CurveDiff curve={full} compare={cmp} /><ScaleCurveChart curve={full} compare={cmp} stageEnds={[40, 75, 105]} /></Card>
  </div>
);
