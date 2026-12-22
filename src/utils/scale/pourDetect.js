/* ============================================================
   BREWLOG NOTE — src/utils/scale/pourDetect.js
   "물이 떨어지기 시작했다"를 저울 무게 흐름으로 알아내는 감지기 (순수 함수)
   ─ 영점을 안 맞춰도 됨: 무게가 잠시 멈춰 있던 값을 기준(baseline)으로 삼음
   ─ 붓기 = 기준보다 조금씩 꾸준히 오르는 것 / 물건 올려놓기 = 한 번에 툭 오르고 멈춤
     → 빠른 점프(>60g/s)는 무시하고, 1초 가까이 계속 오르며 3g 이상 늘면 "붓기 시작"
   ─ push(grams, tMs) → 시작이 확정된 순간 { baseline, startedAt } 반환, 그 외 null
   ============================================================ */

const STABLE_MS = 1200;    // 이만큼 흔들림이 작으면 기준 무게로 인정
const STABLE_RANGE = 0.4;  // 기준으로 인정할 흔들림 폭(g)
const LEAVE_G = 0.3;       // 기준에서 이만큼 벗어나면 붓기 후보 시작
const MIN_RISE = 3;        // 붓기로 확정할 최소 증가량(g)
const MIN_POUR_MS = 900;   // 붓기로 확정할 최소 지속 시간
const MAX_POUR_RATE = 60;  // 이보다 빠른 증가는 물건을 올려놓은 것으로 봄(g/s)
const KEEP_MS = 4000;

export function createPourDetector() {
  let samples = []; // { g, t }
  let baseline = null;
  let candidate = null; // 기준을 벗어난 시각

  return function push(g, t) {
    if (g == null || !Number.isFinite(g)) return null;
    const prev = samples[samples.length - 1];
    if (prev && t <= prev.t) return null;
    samples.push({ g, t });
    samples = samples.filter((s) => t - s.t <= KEEP_MS);

    // 순간 변화가 너무 빠르면 붓기가 아니라 물건을 올리거나 내린 것 → 처음부터 다시
    if (prev) {
      const rate = (g - prev.g) / Math.max(0.05, (t - prev.t) / 1000);
      if (Math.abs(rate) > MAX_POUR_RATE) { candidate = null; baseline = null; }
    }

    // 최근 STABLE_MS 동안 무게가 거의 그대로면 그 값을 기준으로
    const win = samples.filter((s) => t - s.t <= STABLE_MS);
    if (win.length >= 3 && t - win[0].t >= STABLE_MS * 0.8) {
      const gs = win.map((s) => s.g);
      if (Math.max(...gs) - Math.min(...gs) <= STABLE_RANGE) {
        baseline = gs.reduce((a, b) => a + b, 0) / gs.length;
        candidate = null;
        return null;
      }
    }
    if (baseline == null) return null;

    const rise = g - baseline;
    if (rise < LEAVE_G) { candidate = null; return null; } // 기준 근처이거나 줄어듦
    if (candidate == null) {
      // 기준을 처음 벗어난 샘플 시각을 시작으로
      const firstOut = samples.find((s) => s.g - baseline >= LEAVE_G);
      candidate = firstOut ? firstOut.t : t;
    }
    if (rise < MIN_RISE || t - candidate < MIN_POUR_MS) return null;
    // 아직 오르는 중인지 (올려놓고 멈춘 물건이 아닌지)
    const recent = samples.find((s) => s.t >= t - 600);
    if (!recent || g - recent.g < 0.2) return null;

    const result = { baseline, startedAt: candidate };
    baseline = null; candidate = null; samples = [];
    return result;
  };
}
