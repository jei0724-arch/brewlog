/* ============================================================
   BREWLOG NOTE — src/utils/shareCard.js
   레시피 공유 카드 이미지 만들기 (ShareSheet에서 사용)
   ─ renderShareCard(recipe, { lang, date }) → Promise<{ blob, file, link }>
     · 화면 밖에 카드 DOM을 만들고 html2canvas로 PNG (가로 400px × 3배 = 1200px)
     · QR은 qrcode 라이브러리로 기기 안에서 만듦 (예전: api.qrserver.com 외부 이미지 —
       네트워크가 느리면 비거나, CORS로 캔버스가 막혀 공유가 실패할 수 있었음)
     · 고정 대기(0.9초) 대신 이미지 디코딩만 기다림
   ─ 사용자가 쓴 글(원두명·메모·태그 등)은 모두 escape해서 넣음 (다른 사람 레시피의 HTML이 실행되지 않게)
   ─ 구성: 진한 헤더(브랜드·메뉴·원두명·작성자·별점·핵심 수치) → 저울 곡선(있으면, 무게+유량)
     → 푸어 단계(핸드드립) → 장비·원두 → 맛 레이더 → 메모·태그 → 푸터(링크 + QR)
   ============================================================ */
import { recipeLink } from "./shareLink";
import { fmtT, flowSeries } from "./scaleCurve";

const SITE = "https://brewlog-jade.vercel.app";
const C = {
  ink: "#1F1A17", paper: "#FBFAF8", line: "#ECE8E3", muted: "#8F847B", sub: "#5E544C",
  latte: "#B07D54", cream: "#F4EDE4", flow: "#3B8FD4",
};
const FONT = "'DM Sans','Apple SD Gothic Neo','Noto Sans KR',Arial,sans-serif";
const SERIF = "'Playfair Display',Georgia,'Noto Serif KR',serif";

const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? n : 0; };

const ROAST = { green: "생두", cinnamon: "시나몬", medium: "미디엄", high: "하이", city: "시티", full_city: "풀 시티", french: "프렌치", italian: "이탈리안" };
const WATER = { tap: "수돗물", filter: "정수기", bottle: "생수", other: "기타" };
const FLAVOR = [
  ["flavorAcidity", "산미", "Acidity"], ["flavorSweet", "단맛", "Sweet"], ["flavorBitter", "쓴맛", "Bitter"],
  ["flavorAroma", "아로마", "Aroma"], ["flavorAftertaste", "후미", "Finish"], ["flavorBalance", "밸런스", "Balance"], ["flavorBody", "바디", "Body"],
];

const section = (title, inner) => `
  <div style="padding:18px 22px;border-top:1px solid ${C.line};">
    <div style="font-size:9px;font-weight:800;letter-spacing:0.16em;color:${C.muted};text-transform:uppercase;margin-bottom:10px;">${title}</div>
    ${inner}
  </div>`;

// 저울 곡선 (무게 + 유량) — 고정 색으로 그린 SVG 문자열
function curveSVG(curve, en) {
  const w = curve?.weights || [];
  if (w.length < 3) return "";
  const dt = curve.interval || 1;
  const T = (w.length - 1) * dt;
  const flows = flowSeries(curve);
  const maxW = Math.max(...w, 1), maxF = Math.max(...flows, 0.5);
  const stepW = maxW > 300 ? 100 : maxW > 120 ? 50 : maxW > 40 ? 10 : 5;
  const topW = Math.ceil((maxW * 1.05) / stepW) * stepW;
  // 유량 눈금을 무게 눈금과 같은 줄에 맞추되 0.5·1·2… 단위로 깔끔하게
  const nT = Math.round(topW / stepW);
  const fStep = [0.25, 0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 10].find((v) => v * nT >= maxF * 1.1) || 10;
  const topF = fStep * nT;
  const Wd = 356, Hd = 158, L = 30, R = 28, Tp = 18, B = 20;
  const pw = Wd - L - R, ph = Hd - Tp - B;
  const x = (t) => L + (t / T) * pw;
  const y = (g) => Tp + (1 - g / topW) * ph;
  const yf = (f) => Tp + (1 - Math.min(f, topF) / topF) * ph;
  const path = (arr, fy) => arr.map((v, i) => `${i ? "L" : "M"}${x(i * dt).toFixed(1)},${fy(v).toFixed(1)}`).join("");
  const wp = path(w, y), fp = path(flows, yf);
  let grid = "";
  for (let v = 0; v <= topW + 1e-6; v += stepW) {
    const fv = (topF * v) / topW;
    grid += `<line x1="${L}" x2="${Wd - R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${v === 0 ? "#C9C1B8" : C.line}" stroke-width="1"/>`
      + `<text x="${L - 5}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end" font-size="8" fill="${C.muted}" font-family="${FONT}">${v}</text>`
      + `<text x="${Wd - R + 5}" y="${(y(v) + 3).toFixed(1)}" font-size="8" fill="${C.flow}" font-family="${FONT}">${+fv.toFixed(2)}</text>`;
  }
  const tStep = [5, 10, 15, 30, 60, 120].find((s) => T / s <= 6) || 300;
  for (let t = 0; t <= T + 1e-6; t += tStep) {
    grid += `<text x="${x(t).toFixed(1)}" y="${Hd - 6}" text-anchor="${t ? "middle" : "start"}" font-size="8" fill="${C.muted}" font-family="${FONT}">${fmtT(t)}</text>`;
    if (t) grid += `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${Tp}" y2="${Tp + ph}" stroke="${C.line}" stroke-width="1"/>`;
  }
  const inf = num(curve.infusion);
  const infBand = inf > 0 ? `<rect x="${L}" y="${Tp}" width="${(x(inf) - L).toFixed(1)}" height="${ph}" fill="#E67E22" opacity="0.1"/>` : "";
  const svg = `<svg width="${Wd}" height="${Hd}" viewBox="0 0 ${Wd} ${Hd}" xmlns="http://www.w3.org/2000/svg">
    <defs><linearGradient id="sw" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${C.latte}" stop-opacity="0.3"/><stop offset="100%" stop-color="${C.latte}" stop-opacity="0.02"/></linearGradient></defs>
    ${infBand}${grid}
    <text x="${L - 5}" y="${Tp - 8}" text-anchor="end" font-size="8" font-weight="700" fill="${C.muted}" font-family="${FONT}">g</text>
    <text x="${Wd - R + 5}" y="${Tp - 8}" font-size="8" font-weight="700" fill="${C.flow}" font-family="${FONT}">g/s</text>
    <path d="${fp}" fill="none" stroke="${C.flow}" stroke-width="1.4" stroke-linejoin="round" opacity="0.9"/>
    <path d="${wp}L${x(T).toFixed(1)},${y(0)}L${L},${y(0)}Z" fill="url(#sw)"/>
    <path d="${wp}" fill="none" stroke="${C.ink}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
  </svg>`;
  const peak = Math.max(...flows);
  const final = w[w.length - 1];
  const legend = `<div style="display:flex;gap:14px;font-size:9px;color:${C.muted};margin-top:6px;align-items:center;">
    <span><span style="display:inline-block;width:12px;height:2px;background:${C.ink};vertical-align:middle;margin-right:4px;"></span>${en ? "Weight" : "무게"}</span>
    <span><span style="display:inline-block;width:12px;height:2px;background:${C.flow};vertical-align:middle;margin-right:4px;"></span>${en ? "Flow" : "유량"}</span>
    <span style="margin-left:auto;color:${C.sub};">${en ? "Final" : "최종"} <b>${final.toFixed(1)}g</b> · ${en ? "Peak" : "최대"} <b>${peak.toFixed(1)}g/s</b>${curve.device ? ` · ${esc(curve.device)}` : ""}</span>
  </div>`;
  return svg + legend;
}

function radarSVG(recipe, en) {
  const vals = FLAVOR.map(([k]) => parseInt(recipe[k]) || 0);
  if (!vals.some((v) => v > 0)) return "";
  const S = 210, c = S / 2, R = 66, n = FLAVOR.length;
  const pt = (i, r) => { const a = -Math.PI / 2 + (2 * Math.PI * i) / n; return [c + r * Math.cos(a), c + r * Math.sin(a)]; };
  const ring = (r) => FLAVOR.map((_, i) => pt(i, r).map((v) => v.toFixed(1)).join(",")).join(" ");
  let g = "";
  for (let l = 1; l <= 5; l++) g += `<polygon points="${ring((R * l) / 5)}" fill="${l % 2 ? "none" : "#F3EFEA"}" stroke="${C.line}" stroke-width="1"/>`;
  FLAVOR.forEach((_, i) => { const [px, py] = pt(i, R); g += `<line x1="${c}" y1="${c}" x2="${px.toFixed(1)}" y2="${py.toFixed(1)}" stroke="${C.line}"/>`; });
  const data = vals.map((v, i) => pt(i, v > 0 ? (v / 5) * R : 1).map((q) => q.toFixed(1)).join(",")).join(" ");
  const dots = vals.map((v, i) => { if (!v) return ""; const [px, py] = pt(i, (v / 5) * R); return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="3.2" fill="${C.latte}" stroke="#fff" stroke-width="1.2"/>`; }).join("");
  const labels = FLAVOR.map(([, ko, enL], i) => {
    const [px, py] = pt(i, R + 15);
    const anchor = px < c - 4 ? "end" : px > c + 4 ? "start" : "middle";
    return `<text x="${px.toFixed(1)}" y="${(py + 3).toFixed(1)}" text-anchor="${anchor}" font-size="9" fill="${C.sub}" font-family="${FONT}">${en ? enL : ko} ${vals[i] || ""}</text>`;
  }).join("");
  return `<svg width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg">${g}<polygon points="${data}" fill="${C.latte}" fill-opacity="0.22" stroke="${C.latte}" stroke-width="1.8" stroke-linejoin="round"/>${dots}${labels}</svg>`;
}

function buildHTML(recipe, { lang, date, qr, link }) {
  const en = lang === "en";
  const hand = recipe.menuId === "hand_drip";
  const dose = num(recipe.gram), out = num(recipe.espressoMl), secs = num(recipe.seconds);
  const ratio = dose && out ? `1:${(out / dose).toFixed(out / dose >= 10 ? 0 : 1)}` : "";
  const stat = (v, unit, label) => `
    <div style="flex:1;min-width:0;text-align:center;padding:2px 0;">
      <div style="font-size:21px;font-weight:700;color:#fff;line-height:1.1;font-variant-numeric:tabular-nums;">${v ? esc(v) : "—"}<span style="font-size:10px;font-weight:500;color:#BFB3A7;margin-left:1px;">${v ? unit : ""}</span></div>
      <div style="font-size:9px;color:#A99C90;margin-top:4px;letter-spacing:0.04em;">${label}</div>
    </div>`;
  const sep = `<div style="width:1px;background:#3A322C;margin:4px 0;"></div>`;
  const stats = [
    stat(dose || "", "g", en ? "Dose" : "원두"),
    stat(out || "", hand ? "g" : "ml", hand ? (en ? "Water" : "물") : (en ? "Yield" : "추출량")),
    ratio ? stat(ratio, "", en ? "Ratio" : "비율") : null,
    stat(secs ? fmtT(secs) : "", "", en ? "Time" : "시간"),
    stat(num(recipe.waterTemp) || "", "°C", en ? "Temp" : "물 온도"),
  ].filter(Boolean).join(sep);

  const chip = (t, color = "#E9DCCB", bg = "rgba(255,255,255,0.08)") =>
    `<span style="font-size:9.5px;font-weight:700;color:${color};background:${bg};border:1px solid rgba(255,255,255,0.14);border-radius:999px;padding:3px 9px;letter-spacing:0.04em;">${esc(t)}</span>`;
  const chips = [
    recipe.menuLabel && chip(recipe.menuLabel),
    recipe.isIced !== undefined && recipe.menuLabel && chip(recipe.isIced ? "ICE" : "HOT", recipe.isIced ? "#9CCBEF" : "#F2B38A"),
  ].filter(Boolean).join("");
  const rating = num(recipe.rating);
  const stars = rating ? [1, 2, 3, 4, 5].map((s) => `<span style="color:${s <= rating ? "#E0B07D" : "#4A413A"};font-size:13px;">★</span>`).join("") : "";
  const meta = [recipe.company, recipe.author ? `@${recipe.author}` : "", date].filter(Boolean).map(esc).join(" · ");

  // 푸어 단계 (duration 누적)
  let stagesHTML = "";
  if (hand && (recipe.pourStages || []).some((s) => num(s.time) || num(s.amount))) {
    let cum = 0;
    const rows = recipe.pourStages.filter((s) => num(s.time) || num(s.amount)).map((s, i) => {
      const start = cum; cum += num(s.time);
      return `<tr>
        <td style="padding:6px 0;width:22px;"><span style="display:inline-block;width:18px;height:18px;line-height:18px;text-align:center;border-radius:50%;background:${C.cream};color:${C.latte};font-size:9px;font-weight:800;">${i + 1}</span></td>
        <td style="padding:6px 6px;font-size:11.5px;color:${C.ink};font-weight:600;">${esc(s.label || (en ? `Pour ${i + 1}` : `${i + 1}차 푸어`))}</td>
        <td style="padding:6px 0;font-size:10.5px;color:${C.muted};text-align:right;font-variant-numeric:tabular-nums;">${fmtT(start)}${num(s.time) ? `–${fmtT(cum)}` : ""}</td>
        <td style="padding:6px 0 6px 12px;font-size:12px;color:${C.ink};font-weight:700;text-align:right;width:56px;font-variant-numeric:tabular-nums;">${num(s.amount) ? `${num(s.amount)}g` : "—"}</td>
      </tr>`;
    }).join("");
    stagesHTML = section(en ? "Pour stages" : "푸어 단계", `<table style="width:100%;border-collapse:collapse;">${rows}</table>`);
  }

  // 장비·원두 2열 그리드
  const info = [
    [recipe.machineType === "handdrip" ? (en ? "Brewer" : "기구") : (en ? "Machine" : "머신"), recipe.machine],
    [en ? "Grinder" : "그라인더", recipe.grinder],
    [en ? "Grind" : "분쇄도", recipe.grindSize],
    [en ? "Process" : "가공", recipe.process],
    [en ? "Roast" : "배전도", recipe.roastLevel ? ROAST[recipe.roastLevel] || recipe.roastLevel : ""],
    [en ? "Roasted" : "로스팅일", recipe.roastDate],
    [en ? "Water" : "물", recipe.waterType ? [WATER[recipe.waterType] || recipe.waterType, recipe.waterBrand].filter(Boolean).join(" ") : ""],
    [en ? "Pressure" : "압력", recipe.brewPressureBar ? `${recipe.brewPressureBar} bar` : ""],
    [en ? "Pre-infusion" : "인퓨전", num(recipe.infusionSeconds) && !hand ? `${num(recipe.infusionSeconds)}s` : ""],
    [en ? "Milk / water" : "희석", recipe.diluteType ? [recipe.diluteType === "기타우유" ? recipe.diluteCustom || "기타" : recipe.diluteType, recipe.diluteMl ? `${recipe.diluteMl}ml` : ""].filter(Boolean).join(" ") : ""],
  ].filter(([, v]) => v);
  const infoHTML = info.length ? section(en ? "Setup" : "장비 · 원두", `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 16px;">
      ${info.map(([k, v]) => `<div style="min-width:0;"><div style="font-size:9px;color:${C.muted};margin-bottom:2px;">${k}</div><div style="font-size:11.5px;color:${C.ink};font-weight:600;line-height:1.35;word-break:keep-all;overflow-wrap:anywhere;">${esc(v)}</div></div>`).join("")}
    </div>`) : "";

  const curve = curveSVG(recipe.scaleCurve, en);
  const radar = radarSVG(recipe, en);
  const tags = (recipe.tags || []).slice(0, 8);

  return `
  <div style="background:${C.ink};padding:22px 22px 18px;">
    <div style="display:flex;align-items:center;gap:7px;">
      <svg width="15" height="15" viewBox="0 0 18 18" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="9" cy="9" r="8" stroke="#E0B07D" stroke-width="1.5"/><path d="M5 9.5c1-2 3-3 4-2s3 3 4 1" stroke="#E0B07D" stroke-width="1.5" stroke-linecap="round"/></svg>
      <span style="font-size:9.5px;font-weight:800;letter-spacing:0.2em;color:#CDBFB1;">BREWLOG NOTE</span>
      <span style="margin-left:auto;display:flex;gap:5px;">${chips}</span>
    </div>
    <div style="font-family:${SERIF};font-size:27px;font-weight:700;color:#fff;line-height:1.2;margin-top:18px;word-break:keep-all;overflow-wrap:anywhere;">${esc(recipe.bean || (en ? "Untitled recipe" : "이름 없는 레시피"))}</div>
    <div style="display:flex;align-items:center;gap:8px;margin-top:7px;">
      <span style="font-size:11px;color:#A99C90;">${meta}</span>
      ${stars ? `<span style="margin-left:auto;white-space:nowrap;">${stars}</span>` : ""}
    </div>
    <div style="display:flex;margin-top:18px;padding-top:14px;border-top:1px solid #3A322C;">${stats}</div>
  </div>
  ${curve ? section(en ? "Brew curve · scale" : "추출 곡선 · 저울 기록", curve) : ""}
  ${stagesHTML}
  ${infoHTML}
  ${radar ? section(en ? "Flavor" : "맛 프로필", `<div style="display:flex;justify-content:center;">${radar}</div>`) : ""}
  ${recipe.note ? section(en ? "Note" : "메모", `<div style="font-size:12px;color:#3D2E24;line-height:1.7;border-left:3px solid ${C.latte};padding-left:12px;white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere;">${esc(String(recipe.note).slice(0, 400))}</div>`) : ""}
  ${tags.length ? `<div style="padding:0 22px 16px;display:flex;flex-wrap:wrap;gap:5px;">${tags.map((t) => `<span style="font-size:10px;color:${C.latte};background:${C.cream};border-radius:999px;padding:3px 10px;">#${esc(t)}</span>`).join("")}</div>` : ""}
  <div style="background:${C.cream};padding:14px 22px;display:flex;align-items:center;gap:14px;">
    <div style="flex:1;min-width:0;">
      <div style="font-size:12px;font-weight:800;color:${C.ink};">${en ? "Brew this recipe" : "이 레시피로 내려 보세요"}</div>
      <div style="font-size:9.5px;color:${C.sub};margin-top:3px;line-height:1.5;">${en ? "Scan to open it in Brewlog Note — no sign-up needed" : "QR을 찍으면 Brewlog Note에서 바로 열려요 · 가입 없이"}</div>
      <div style="font-size:9px;color:${C.latte};margin-top:4px;font-weight:600;">${esc(link.replace(/^https?:\/\//, ""))}</div>
    </div>
    ${qr ? `<div style="background:#fff;border-radius:8px;padding:5px;flex-shrink:0;"><img src="${qr}" width="66" height="66" style="display:block;"/></div>` : ""}
  </div>`;
}

export async function renderShareCard(recipe, { lang = "ko", date = "" } = {}) {
  const link = recipe.isPublic !== false && recipe.id ? recipeLink(recipe.id) : SITE;
  const [{ default: html2canvas }, QR] = await Promise.all([import("html2canvas"), import("qrcode")]);
  let qr = "";
  try { qr = await QR.toDataURL(link, { margin: 0, width: 264, errorCorrectionLevel: "M", color: { dark: C.ink, light: "#ffffff" } }); } catch { /* QR 없이 진행 */ }

  const el = document.createElement("div");
  el.style.cssText = `position:absolute;left:-10000px;top:0;width:400px;background:${C.paper};font-family:${FONT};color:${C.ink};box-sizing:border-box;overflow:hidden;`;
  el.innerHTML = buildHTML(recipe, { lang, date, qr, link });
  document.body.appendChild(el);
  try {
    await Promise.all([...el.querySelectorAll("img")].map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
    if (document.fonts?.ready) await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 800))]);
    const canvas = await html2canvas(el, { scale: 3, useCORS: true, backgroundColor: C.paper, logging: false });
    const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"));
    const safe = String(recipe.bean || "recipe").replace(/[\\/:*?"<>|\s]+/g, "_").slice(0, 40) || "recipe";
    const file = new File([blob], `${safe}_brewlog.png`, { type: "image/png" });
    return { blob, file, link };
  } finally {
    el.remove();
  }
}
