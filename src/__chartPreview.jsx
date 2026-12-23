// 임시 미리보기 — 확인 후 삭제
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import "./styles/global.css";
import ScaleCurveChart, { CurveDiff } from "./components/feed/ScaleCurveChart";

const dt = 0.5;
// 에스프레소: 인퓨전 inf초 → 첫 방울 → 일정 유량으로 목표까지
function shot({ inf = 7, drop = 7.8, rate = 1.75, total = 30, yieldG = 38, device = "Timemore Black Mirror Basic 2" } = {}) {
  const w = [];
  for (let t = 0; t <= total; t += dt) {
    const g = t < drop ? 0 : t < drop + 1.5 ? (t - drop) * 0.7 : 1.05 + (t - drop - 1.5) * rate;
    w.push(+(Math.min(yieldG, g) + (g > 0 ? (Math.random() - 0.5) * 0.15 : 0)).toFixed(1));
  }
  return { device, interval: dt, weights: w, infusion: inf, firstDrop: drop };
}
const guide = shot({ inf: 8, drop: 8.6, rate: 1.6, total: 32, yieldG: 40, device: "La Marzocco Linea Micra" });
const mine = shot({ inf: 7, drop: 7.6, rate: 2.05, total: 28, yieldG: 40 });

// 타이머처럼 진행: 인퓨전 중엔 infusion=계획값, 이후엔 실제값
function LiveShot({ withGuide }) {
  const [n, setN] = useState(1);
  useEffect(() => { const id = setInterval(() => setN((v) => (v >= mine.weights.length + 8 ? 1 : v + 1)), 160); return () => clearInterval(id); }, []);
  const k = Math.min(n, mine.weights.length);
  const curve = { interval: dt, weights: mine.weights.slice(0, k), firstDrop: k * dt > mine.firstDrop ? mine.firstDrop : null };
  return (
    <ScaleCurveChart curve={curve} compare={withGuide ? guide : null} live={n <= mine.weights.length}
      target={40} minDuration={30} infusion={7}
      title={n <= mine.weights.length ? "실시간 추출 곡선" : undefined}
      labels={{ compare: "가이드 · 커피러버" }} />
  );
}

const Card = ({ h, children }) => (
  <div style={{ background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: 14, padding: 14, marginBottom: 16 }}>
    <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, fontFamily: "'DM Sans',sans-serif" }}>{h}</div>{children}
  </div>
);

ReactDOM.createRoot(document.getElementById("root")).render(
  <div style={{ maxWidth: 380, margin: "0 auto", padding: 16, background: "var(--cream)", minHeight: "100vh" }}>
    <Card h="① 다른 사람 에스프레소를 가이드로 — 추출 중 LIVE (반복 재생)"><LiveShot withGuide /></Card>
    <Card h="② 가이드 없이 — 추출 중 LIVE (반복 재생)"><LiveShot /></Card>
    <Card h="③ 추출 완료 — 가이드와 비교"><CurveDiff curve={mine} compare={guide} /><ScaleCurveChart curve={mine} compare={guide} target={40} labels={{ compare: "가이드 · 커피러버" }} /></Card>
    <Card h="④ 추출 완료 — 단독"><ScaleCurveChart curve={mine} target={40} /></Card>
  </div>
);
