/* ============================================================
   BREWLOG NOTE — src/constants/famousRecipes.js
   원작자가 공개한 유명 핸드드립 레시피 (새 레시피 폼의 "유명 레시피로 시작")
   ─ 쓰는 곳: components/modals/RecipeModal.jsx — applyPreset으로 폼을 채움
   ─ 숫자(원두·물·온도·시간·단계 물량)만 원작자 공개 레시피 기준, 설명은 브루로그가 직접 씀
     (다른 앱·사이트의 레시피 모음을 복사하지 않음 — 원작자 이름을 꼭 함께 표시)
   ─ pourStages 형식은 폼과 같음: time = 그 단계 길이(초), amount = 누적 물량(g, 문자열)
   ============================================================ */
const st = (time, amount, label, desc) => ({ time: String(time), amount: String(amount), label, desc });

export const FAMOUS_RECIPES = [
  {
    id: "hoffmann-v60",
    author: "James Hoffmann",
    name: { ko: "얼티밋 V60", en: "Ultimate V60" },
    dripper: "Hario V60 02",
    gram: 15, water: 250, temp: 100,
    grind: { ko: "중간보다 조금 가늘게", en: "Medium-fine" },
    stages: [
      st(45, 30, "뜸", "30g을 붓고 드리퍼를 돌려 가루를 고루 적심"),
      st(30, 150, "1차 붓기", "1:15까지 150g — 가운데부터 원을 그리며"),
      st(30, 250, "2차 붓기", "1:45까지 250g — 다 부으면 살짝 저어 벽에 붙은 가루를 내림"),
      st(105, 250, "드로다운", "드리퍼를 한 번 돌리고 다 빠질 때까지 기다림 (3:30 전후)"),
    ],
  },
  {
    id: "kasuya-46",
    author: "Tetsu Kasuya",
    name: { ko: "4:6 메소드", en: "4:6 Method" },
    dripper: "Hario V60 02",
    gram: 20, water: 300, temp: 92,
    grind: { ko: "굵게", en: "Coarse" },
    stages: [
      st(45, 50, "1차 (맛 조절)", "앞의 40%(120g)는 두 번에 나눠 단맛·산미를 조절 — 첫 푸어를 늘리면 단맛, 줄이면 산미"),
      st(45, 120, "2차 (맛 조절)", "120g까지"),
      st(45, 180, "3차 (농도 조절)", "뒤의 60%(180g)는 농도 조절 — 나눌수록 진하게"),
      st(45, 240, "4차 (농도 조절)", "240g까지"),
      st(30, 300, "5차 (농도 조절)", "300g까지 붓고 3:30쯤 드리퍼를 뺌"),
    ],
  },
  {
    id: "rao-chemex",
    author: "Scott Rao",
    name: { ko: "케멕스", en: "Chemex" },
    dripper: "Chemex 6-cup",
    gram: 30, water: 510, temp: 97,
    grind: { ko: "중간", en: "Medium" },
    stages: [
      st(35, 45, "뜸", "45g을 붓고 숟가락으로 저어 덩어리 없이 적심"),
      st(78, 510, "붓기", "약 1:53까지 510g을 끊지 않고 원을 그리며"),
      st(142, 510, "드로다운", "살짝 저은 뒤 한 번 돌리고 다 빠질 때까지 (4:15 전후)"),
    ],
  },
];

// 폼의 applyPreset에 넘길 값으로 변환
export function famousToPreset(r) {
  const total = r.stages.reduce((a, s) => a + (parseInt(s.time) || 0), 0);
  return {
    menuId: "hand_drip",
    linkedBeanId: null,
    equipType: "handdrip",
    handDripName: r.dripper,
    gram: String(r.gram),
    espressoMl: String(r.water),
    waterTemp: String(r.temp),
    seconds: String(total),
    infusionSeconds: "0",
    // 분쇄도는 그라인더마다 숫자가 달라 첫 단계 설명에 말로 남김
    pourStages: r.stages.map((s, i) => (i === 0 ? { ...s, desc: `분쇄 ${r.grind.ko} · ${s.desc}` } : { ...s })),
  };
}
