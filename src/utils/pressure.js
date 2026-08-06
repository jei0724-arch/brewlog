/* ============================================================
   BREWLOG NOTE — src/utils/pressure.js
   ULKA E5 공식 펌프 곡선 기반 추출 압력 계산
   ─ 유량(cc/min) → 선형 보간 → 펌프 압력(bar)
   ─ 추출 압력 = 펌프 압력 - 0.8 bar (배관 손실)
   참고: DIYCoffeeGuy GitHub + Home-Barista.com
   ============================================================ */

// ULKA E5 공식 펌프 곡선 데이터
const PUMP_CURVE = [
  { flow:   0, bar: 14.5 },
  { flow:  30, bar: 14.0 },
  { flow:  60, bar: 13.2 },
  { flow:  90, bar: 12.4 },
  { flow: 120, bar: 11.5 },
  { flow: 150, bar: 10.6 },
  { flow: 180, bar:  9.7 },
  { flow: 210, bar:  8.7 },
  { flow: 240, bar:  7.6 },
  { flow: 270, bar:  6.4 },
  { flow: 300, bar:  5.0 },
  { flow: 330, bar:  3.3 },
  { flow: 350, bar:  2.0 },
];

const PIPE_LOSS = 0.8; // 보일러 + 배관 + 그룹헤드 저항(bar)

// 원두가 흡수해서 밖으로 안 나오는 물의 양 — 건조 원두 1g당 대략 이 정도(ml)를 머금음
// (프리인퓨전/블루밍 단계에서 원두가 흡수한 물도 실제로 펌프를 거쳐가므로, 순수 추출량만으로
//  유량을 계산하면 실제보다 낮게 나옴 — 흡수량까지 더한 총 통과량 기준으로 계산해야 정확함)
const BEAN_RETENTION_ML_PER_G = 2;

/**
 * 에스프레소 추출 압력 계산
 * @param {number|string} espressoMl - 추출량 (ml)
 * @param {number|string} seconds    - 추출 시간 (초)
 * @param {number|string} [gram]     - 원두량 (g) — 원두 흡수량 보정에 사용, 없으면 보정 생략
 * @returns {{ flowRate, pumpBar, showerBar, status, absorbedMl, totalThroughputMl } | null}
 */
export function calcPressure(espressoMl, seconds, gram) {
  if (!espressoMl || !seconds || seconds <= 0) return null;
  const ml  = Number(espressoMl);
  const sec = Number(seconds);
  const g   = Number(gram) || 0;
  if (ml <= 0 || sec <= 0) return null;

  // 원두 흡수량 보정 — 펌프가 실제로 밀어낸 총 물량 = 추출량 + 원두가 머금은 물
  const absorbedMl        = g > 0 ? g * BEAN_RETENTION_ML_PER_G : 0;
  const totalThroughputMl = ml + absorbedMl;

  // 유량 cc/min (보정된 총 통과량 기준)
  const flowRate = (totalThroughputMl / sec) * 60;

  // 선형 보간으로 펌프 압력 계산
  let pumpBar = 14.5;
  const last  = PUMP_CURVE[PUMP_CURVE.length - 1];

  if (flowRate >= last.flow) {
    pumpBar = last.bar;
  } else {
    for (let i = 0; i < PUMP_CURVE.length - 1; i++) {
      const a = PUMP_CURVE[i];
      const b = PUMP_CURVE[i + 1];
      if (flowRate >= a.flow && flowRate < b.flow) {
        const t = (flowRate - a.flow) / (b.flow - a.flow);
        pumpBar = a.bar + t * (b.bar - a.bar);
        break;
      }
    }
  }

  const brewBar = pumpBar - PIPE_LOSS;

  return {
    flowRate: Math.round(flowRate),
    pumpBar:  Math.round(pumpBar  * 10) / 10,
    showerBar: Math.round(brewBar * 10) / 10,
    status:
      brewBar >= 9 && brewBar <= 11 ? "good"
      : brewBar > 11                ? "high"
      : "low",
    absorbedMl:        Math.round(absorbedMl),
    totalThroughputMl: Math.round(totalThroughputMl),
  };
}
