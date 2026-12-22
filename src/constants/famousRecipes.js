/* ============================================================
   BREWLOG NOTE — src/constants/famousRecipes.js
   원작자가 공개한 유명 핸드드립 레시피 (새 레시피 폼의 "유명 레시피로 시작")
   ─ 쓰는 곳: components/modals/RecipeModal.jsx — applyPreset으로 폼을 채움
   ─ 숫자(원두·물·온도·시간·단계 물량)만 원작자 공개 레시피 기준, 설명은 브루로그가 직접 씀
     (다른 앱·사이트의 레시피 모음을 복사하지 않음 — 원작자 이름을 꼭 함께 표시)
   ─ 출처: Hoffmann·Kasuya·Rao는 각자 공개한 레시피, Onyx는 onyxcoffeelab.com/pages/brew-guides
     (원두별 가이드 — 이름에 어떤 원두용인지 표시, 온도는 °F → °C 환산), AeroPress는 aeropress.com/pages/how-to-use
     (물은 g이 아니라 챔버 눈금으로만 나와 물량은 비워 둠, 붓기·누르기 시간은 대략값)
     La Cabra(us.lacabra.com/pages/*-brew-guide), Heart(heartroasters.com/pages/v60·aeropress),
     Noma Projects(nomaprojects.com/blogs/recipes/french-press), La Colombe(lacolombe.com/pages/pourover-brew-guide),
     Counter Culture(counterculturecoffee.com/pages/quick-easy-*), Tim Wendelboe(timwendelboe.no/pages/how-to-brew-pourover-and-filter-coffee)
     — 페이지에 시각이 없는 구간은 범위의 가운데 값을 쓰고 설명에 "약"으로 표시. 온도가 없으면 temp: null
     Breville 에스프레소: breville.com/en-us/blog/coffee-and-espresso/how-to-dial-in-espresso
     (공식은 18~22g · 1:2 · 25~30초 범위만 있음 → 예시로 든 20g→40g, 시간은 범위 가운데 28초. 모델별 숫자는 공식 자료에 없음)
     La Marzocco: home.lamarzoccousa.com/?p=292458 (18g→36g, 25~35초·예시 30초, 공장 설정 93°C·9bar, 17g 바스켓)
     · /?p=345674 (같은 18g→36g, 25~35초) · au.lamarzoccohome.com/blog/how-to-use-your-home-espresso-machine (Micra 18~20g→36~40g)
   ─ 에스프레소 레시피의 tip: 카드를 눌렀을 때 아래에 보이는 조정 안내 (메모 칸은 건드리지 않음)
   ─ kind: "espresso"면 에스프레소 메뉴·머신 브랜드로 채움 (단계 없음), 기본은 핸드드립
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
  {
    id: "onyx-kalita-monarch",
    author: "Onyx Coffee Lab",
    name: { ko: "칼리타 웨이브 6회 붓기 (Monarch용)", en: "Kalita Wave six pours (for Monarch)" },
    dripper: "Kalita Wave 185",
    gram: 25, water: 400, temp: 93,
    grind: { ko: "600µm (중간)", en: "600µm (medium)" },
    stages: [
      st(30, 50, "뜸", "50g"),
      st(15, 160, "2차 붓기", "0:30부터 160g까지 — 넉넉하게 원을 그리며"),
      st(20, 220, "3차 붓기", "0:45부터 220g까지"),
      st(25, 280, "4차 붓기", "1:05부터 280g까지"),
      st(30, 340, "5차 붓기", "1:30부터 340g까지"),
      st(90, 400, "6차 붓기 → 드로다운", "2:00부터 400g까지 붓고 3:30쯤 다 빠짐"),
    ],
  },
  {
    id: "onyx-kalita-southern",
    author: "Onyx Coffee Lab",
    name: { ko: "칼리타 웨이브 1:12 (Southern Weather용)", en: "Kalita Wave 1:12 (for Southern Weather)" },
    dripper: "Kalita Wave 185",
    gram: 25, water: 300, temp: 93,
    grind: { ko: "650µm (중간)", en: "650µm (medium)" },
    stages: [
      st(30, 40, "뜸", "40g"),
      st(20, 120, "2차 붓기", "0:30부터 120g까지 — 가운데로"),
      st(20, 180, "3차 붓기", "0:50부터 180g까지 — 원을 그리며"),
      st(20, 240, "4차 붓기", "1:10부터 240g까지"),
      st(60, 300, "5차 붓기 → 드로다운", "1:30부터 300g까지 붓고 2:30쯤 다 빠짐"),
    ],
  },
  {
    id: "onyx-cone-tropical",
    author: "Onyx Coffee Lab",
    name: { ko: "원뿔 드리퍼 3회 붓기 (Tropical Weather용)", en: "Cone dripper three pours (for Tropical Weather)" },
    dripper: "Origami / Hario V60",
    gram: 15, water: 250, temp: 93,
    grind: { ko: "530µm (중간보다 가늘게)", en: "530µm (medium-fine)" },
    stages: [
      st(30, 50, "뜸", "50g"),
      st(60, 150, "2차 붓기", "0:30부터 150g까지 — 가운데로"),
      st(90, 250, "3차 붓기 → 드로다운", "1:30부터 250g까지 원을 그리며, 3:00쯤 다 빠짐"),
    ],
  },
  {
    id: "onyx-french-press",
    author: "Onyx Coffee Lab",
    name: { ko: "프렌치프레스 (Eclipse용)", en: "French press (for Eclipse)" },
    dripper: "French Press",
    gram: 25, water: 400, temp: 96,
    grind: { ko: "800µm (굵게)", en: "800µm (coarse)" },
    stages: [
      st(30, 400, "붓기", "원두를 먼저 넣고 400g을 원을 그리며 부음"),
      st(60, 400, "젓기", "0:30에 저음"),
      st(60, 400, "한 번 더 젓기", "1:30에 저음 — 2:30에 천천히 눌러 마무리"),
    ],
  },
  {
    id: "aeropress-official",
    author: "AeroPress",
    name: { ko: "공식 레시피", en: "Official recipe" },
    dripper: "AeroPress",
    gram: 17, water: null, temp: 85,
    grind: { ko: "중간", en: "Medium" },
    stages: [
      st(10, "", "붓기", "챔버 4번 눈금까지 (원두 16~18g)"),
      st(3, "", "젓기", "3초 저음"),
      st(60, "", "기다리기", "플런저를 끼우고 1분"),
      st(30, "", "누르기", "천천히 끝까지 누름 (시간은 대략)"),
    ],
  },

  // ── 로스터리 공식 브루 가이드 ──────────────────────────────────
  {
    id: "lacabra-v60", author: "La Cabra",
    name: { ko: "V60 3회 붓기", en: "V60 three pours" },
    dripper: "Hario V60", gram: 15, water: 250, temp: 96,
    grind: { ko: "중간보다 가늘게", en: "Medium-fine" },
    stages: [
      st(45, 60, "1차 붓기", "60g"),
      st(45, 155, "2차 붓기", "0:45부터 155g까지"),
      st(90, 250, "3차 붓기 → 드로다운", "1:30부터 250g까지, 3:00쯤 끝"),
    ],
  },
  {
    id: "lacabra-aeropress", author: "La Cabra",
    name: { ko: "에어로프레스", en: "AeroPress" },
    dripper: "AeroPress", gram: 14.5, water: 210, temp: 93,
    grind: { ko: "필터용보다 조금 굵게", en: "Slightly coarser than filter" },
    stages: [
      st(60, 210, "붓기·기다리기", "210g을 한 번에 붓고 1분"),
      st(30, 210, "젓기", "1:00에 4번 저음"),
      st(30, 210, "누르기", "1:30에 뚜껑 닫고 30초 동안 누름"),
    ],
  },
  {
    id: "lacabra-french-press", author: "La Cabra",
    name: { ko: "프렌치프레스 8분", en: "French press 8 min" },
    dripper: "French Press", gram: 24, water: 330, temp: 93,
    grind: { ko: "에어로프레스보다 조금 굵게", en: "Slightly coarser than AeroPress" },
    stages: [
      st(30, 330, "붓기", "330g을 붓고 필터를 올려 둠 (큰 사이즈 36g→600g, 56g→960g)"),
      st(210, 330, "우리기", "4:00까지"),
      st(240, 330, "크러스트 깨기", "4:00에 위를 깨고 6번 저은 뒤 8:00에 천천히 누름"),
    ],
  },
  {
    id: "heart-v60", author: "Heart Coffee",
    name: { ko: "V60 원 푸어", en: "V60 single pour" },
    dripper: "Hario V60", gram: 22, water: 360, temp: 94,
    grind: { ko: "중간보다 가늘게", en: "Medium-fine" },
    stages: [
      st(30, 45, "뜸", "40~50g, 저은 뒤 약 20초 가스 빼기"),
      st(90, 360, "천천히 붓기", "360g까지 — 붓기는 약 2:00에 끝"),
      st(30, 360, "드로다운", "총 2:20~2:30"),
    ],
  },
  {
    id: "heart-aeropress", author: "Heart Coffee",
    name: { ko: "에어로프레스", en: "AeroPress" },
    dripper: "AeroPress", gram: 18, water: 270, temp: 94,
    grind: { ko: "드립용보다 조금 가늘게", en: "A bit finer than drip" },
    stages: [
      st(50, 270, "붓기·젓기", "270g을 붓고 저음"),
      st(55, 270, "젓기", "0:50에 플런저를 빼고 5초 저음"),
      st(20, 270, "젓고 누르기", "1:45에 5초 저은 뒤 20초 동안 누름"),
    ],
  },
  {
    id: "noma-french-press", author: "Noma Projects",
    name: { ko: "프렌치프레스 (종이 필터)", en: "French press (paper filter)" },
    dripper: "French Press", gram: 16, water: 250, temp: 100,
    grind: { ko: "보통 프렌치프레스보다 가늘게 (코만단테 12~14클릭)", en: "Finer than usual (Comandante 12-14 clicks)" },
    stages: [
      st(15, 250, "붓기·젓기", "끓는 물 250g, 10~12초 저음"),
      st(120, 250, "기다리기", "2분"),
      st(60, 250, "누르기", "1분 넘게 천천히"),
    ],
  },
  {
    id: "lacolombe-pourover", author: "La Colombe",
    name: { ko: "푸어오버", en: "Pour over" },
    dripper: "Pour over", gram: 20, water: 330, temp: 93,
    grind: { ko: "고운 소금 정도", en: "Like table salt" },
    stages: [
      st(30, 40, "뜸", "40g, 20~30초"),
      st(120, 330, "붓기 → 드로다운", "330g까지 원을 그리며, 총 2:30"),
    ],
  },
  {
    id: "cc-v60", author: "Counter Culture",
    name: { ko: "V60 30초 간격", en: "V60 every 30 s" },
    dripper: "Hario V60", gram: 30, water: 500, temp: 93,
    grind: { ko: "중간보다 가늘게 (고운 소금)", en: "Medium-fine (table salt)" },
    stages: [
      st(30, 60, "뜸", "60g"),
      st(30, 200, "2차 붓기", "200g"),
      st(30, 300, "3차 붓기", "300g"),
      st(30, 400, "4차 붓기", "400g"),
      st(30, 500, "5차 붓기", "500g"),
      st(75, 500, "드로다운", "3:30~4:00에 끝"),
    ],
  },
  {
    id: "cc-kalita", author: "Counter Culture",
    name: { ko: "칼리타 웨이브 30초 간격", en: "Kalita Wave every 30 s" },
    dripper: "Kalita Wave", gram: 30, water: 500, temp: 93,
    grind: { ko: "중간 (굵은 소금보다 조금 가늘게)", en: "Medium" },
    stages: [
      st(30, 60, "뜸", "60g"),
      st(30, 200, "2차 붓기", "200g"),
      st(30, 300, "3차 붓기", "300g"),
      st(30, 400, "4차 붓기", "400g"),
      st(30, 500, "5차 붓기", "500g"),
      st(75, 500, "드로다운", "3:30~4:00에 끝"),
    ],
  },
  {
    id: "cc-chemex", author: "Counter Culture",
    name: { ko: "케멕스 30초 간격", en: "Chemex every 30 s" },
    dripper: "Chemex", gram: 45, water: 750, temp: 93,
    grind: { ko: "중간보다 굵게 (굵은 소금)", en: "Medium-coarse (kosher salt)" },
    stages: [
      st(30, 100, "뜸", "100g"),
      st(30, 200, "2차 붓기", "200g"),
      st(30, 300, "3차 붓기", "300g"),
      st(30, 400, "4차 붓기", "400g"),
      st(30, 500, "5차 붓기", "500g"),
      st(30, 600, "6차 붓기", "600g"),
      st(30, 700, "7차 붓기", "700g"),
      st(30, 750, "8차 붓기", "750g"),
      st(30, 750, "드로다운", "4:00~5:00에 끝 (약)"),
    ],
  },
  {
    id: "cc-french-press", author: "Counter Culture",
    name: { ko: "프렌치프레스", en: "French press" },
    dripper: "French Press", gram: 45, water: 800, temp: 96,
    grind: { ko: "중간보다 굵게 (굵은 소금)", en: "Medium-coarse (kosher salt)" },
    stages: [
      st(30, 800, "붓기", "800g"),
      st(330, 800, "젓고 우리기", "0:30에 젓고 뚜껑 덮음 — 6:00에 천천히 누름"),
    ],
  },
  {
    id: "cc-aeropress", author: "Counter Culture",
    name: { ko: "에어로프레스 (인버티드)", en: "AeroPress (inverted)" },
    dripper: "AeroPress", gram: 18, water: 200, temp: 93,
    grind: { ko: "푸어오버보다 조금 가늘게", en: "Slightly finer than pour over" },
    stages: [
      st(90, 200, "붓고 우리기", "200g, 저은 뒤 캡을 닫고 1:30까지"),
      st(15, 200, "뒤집어 누르기", "쉭 소리가 날 때까지 약 15초"),
    ],
  },
  {
    id: "wendelboe-pourover", author: "Tim Wendelboe",
    name: { ko: "푸어오버 (65g/L)", en: "Pour over (65 g/L)" },
    dripper: "Pour over", gram: 32.5, water: 500, temp: null,
    grind: { ko: "필터용 (양이 적으면 더 가늘게)", en: "Filter (finer for smaller brews)" },
    stages: [
      st(30, 60, "뜸", "약 60g을 붓고 저음"),
      st(30, 200, "2차 붓기", "약 0:30부터 200g까지"),
      st(90, 500, "원 그리며 붓기", "500g까지 — 붓기는 2:00~2:30에 끝 (약)"),
      st(60, 500, "드로다운", "약 1분 더"),
    ],
  },
];

// ── 에스프레소 ───────────────────────────────────────────────────
FAMOUS_RECIPES.push({
  id: "breville-espresso", kind: "espresso", author: "Breville",
  name: { ko: "기본 가이드 (1:2)", en: "Basic guide (1:2)" },
  dripper: "Espresso machine", machineBrand: "Breville (브레빌)",
  gram: 20, water: 40, temp: null, seconds: 28, timeNote: { ko: "25~30초", en: "25-30 s" },
  grind: { ko: "빠르면 곱게·원두 1~2g 늘리기, 느리면 굵게·조금 줄이기", en: "Fast → finer or +1-2 g; slow → coarser or less" },
  tip: {
    ko: "브레빌 가이드: 18~22g에서 시작해 1:2를 25~30초에 (20~40초도 괜찮음). 빠르면 곱게 갈거나 원두 1~2g 늘리기, 느리면 굵게 갈거나 조금 줄이기. 머신 모델은 위에서 골라 주세요.",
    en: "Breville's guide: start at 18-22 g, aim for 1:2 in 25-30 s (20-40 s can still taste good). Fast → finer or +1-2 g; slow → coarser or a little less. Pick your model above.",
  },
  stages: [],
});
FAMOUS_RECIPES.push({
  id: "lamarzocco-espresso", kind: "espresso", author: "La Marzocco",
  name: { ko: "홈 바리스타 기본 (1:2)", en: "Home barista basic (1:2)" },
  dripper: "Espresso machine", machineBrand: "La Marzocco (라마르조코)",
  gram: 18, water: 36, temp: 93, seconds: 30, pressure: 9, basketCapacity: 17,
  timeNote: { ko: "25~35초", en: "25-35 s" },
  grind: { ko: "빠르면 곱게, 느리면 굵게", en: "Fast → finer; slow → coarser" },
  tip: {
    ko: "라마르조꼬 가이드: 18g → 36g을 25~35초에 (공장 설정 93°C·9bar 그대로). 20초 안에 끝나면 더 곱게, 느리고 쓰면 더 굵게. 리스트레토는 1:1, 룽고는 1:3 이상으로 같은 원두량에서 추출량만 바꿔요. 머신 모델은 위에서 골라 주세요.",
    en: "La Marzocco's guide: 18 g → 36 g in 25-35 s (factory 93 °C, 9 bar). Under 20 s → finer; slow and bitter → coarser. Ristretto 1:1, lungo 1:3+ with the same dose. Pick your model above.",
  },
  stages: [],
});

// 기구 분류 (폼의 필터 칩)
export const BREWER_GROUPS = [
  { key: "espresso", ko: "에스프레소", en: "Espresso", test: (d) => /^espresso machine$/i.test(d) },
  { key: "v60", ko: "V60·원뿔", en: "V60 / cone", test: (d) => /v60|origami|cone/i.test(d) },
  { key: "kalita", ko: "칼리타", en: "Kalita", test: (d) => /kalita/i.test(d) },
  { key: "chemex", ko: "케멕스", en: "Chemex", test: (d) => /chemex/i.test(d) },
  { key: "aeropress", ko: "에어로프레스", en: "AeroPress", test: (d) => /aeropress/i.test(d) },
  { key: "press", ko: "프렌치프레스", en: "French press", test: (d) => /french/i.test(d) },
  { key: "other", ko: "기타 푸어오버", en: "Other pour over", test: (d) => /^pour over$/i.test(d) },
];

// 폼의 applyPreset에 넘길 값으로 변환
export function famousToPreset(r) {
  if (r.kind === "espresso") {
    return {
      menuId: "espresso",
      linkedBeanId: null,
      equipType: "machine",
      machineType: "semi",
      machineBrand: r.machineBrand,
      machineModel: "",
      gram: String(r.gram),
      espressoMl: String(r.water),     // 목표 추출량 → 타이머의 목표 도달 알림·자동 종료
      seconds: String(r.seconds),
      infusionSeconds: "0",
      basketSize: "double",
      ...(r.basketCapacity ? { basketCapacity: String(r.basketCapacity) } : {}),
      ...(r.temp ? { waterTemp: String(r.temp) } : {}),
      ...(r.pressure ? { brewPressureBar: String(r.pressure) } : {}),
      pourStages: [],
    };
  }
  const total = r.stages.reduce((a, s) => a + (parseInt(s.time) || 0), 0);
  return {
    menuId: "hand_drip",
    linkedBeanId: null,
    equipType: "handdrip",
    handDripName: r.dripper,
    gram: String(r.gram),
    espressoMl: r.water ? String(r.water) : "",
    waterTemp: r.temp ? String(r.temp) : "",
    seconds: String(total),
    infusionSeconds: "0",
    // 분쇄도는 그라인더마다 숫자가 달라 첫 단계 설명에 말로 남김
    pourStages: r.stages.map((s, i) => (i === 0 ? { ...s, desc: `분쇄 ${r.grind.ko} · ${s.desc}` } : { ...s })),
  };
}
