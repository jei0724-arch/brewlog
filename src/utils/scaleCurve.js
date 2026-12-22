// 저울 곡선 공용 계산 — curve = { interval(초), weights: [g, ...] }
export function fmtT(s) {
  const m = Math.floor(s / 60), sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
}
// 곡선 요약값 — 최종량, 총 시간, 평균 유량(물이 실제로 늘어난 구간 기준), 최대 유량
export function curveStats(curve) {
  const w = curve?.weights || [];
  if (w.length < 2) return null;
  const dt = curve.interval || 1;
  const final = w[w.length - 1];
  const duration = (w.length - 1) * dt;
  const first = w.findIndex((g) => g > 0.5);
  const flowing = first >= 0 ? duration - first * dt : duration;
  let peak = 0;
  const span = Math.max(1, Math.round(2 / dt)); // 약 2초 창으로 유량 계산 (센서 잡음 완화)
  for (let i = span; i < w.length; i++) peak = Math.max(peak, (w[i] - w[i - span]) / (span * dt));
  return { final, duration, avgFlow: flowing > 0 ? final / flowing : 0, peakFlow: peak };
}

