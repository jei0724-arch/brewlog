/* ============================================================
   BREWLOG NOTE — src/utils/scale/drivers.js
   여러 브랜드 블루투스 저울 드라이버 (순수 함수 — 브라우저·앱 공용)
   ─ 공통 모양: { id, label, beta, models, names[], match(name), profiles[{service, notify, write}],
               createParser(onEvent) → push(DataView), init: [frame...] | initFor(profile),
               heartbeat?: { ms, frame }, commands: { tare, timerStart, timerStop, timerReset } }
     onEvent: { type:"weight", grams, flow? } | { type:"battery", percent }
   ─ 연결 순서: 이름으로 드라이버 고름 → 없으면 저울이 가진 서비스·특성으로 판별(profiles)
   ─ 프로토콜 출처 (코드는 복사하지 않고 공개된 사실만 보고 직접 작성):
     · TIMEMORE: TIMEMORE-COFFEE/open-scale-protocol (timemore.js)
     · Decent: decentespresso.com/decentscale_api (공식, CC BY 4.0)
     · BOOKOO: BooKooCode/OpenSource bookoo_mini_scale/protocols.md (공식, MIT)
     · DiFluid: DiFluid/difluid-sdk-demo docs/protocolMicrobalance.md (공식, MIT)
     · Acaia·Felicita: 공식 문서 없음 → 공개된 프로토콜 정리 내용 기준
   ─ 실기 확인: TIMEMORE만. 나머지는 문서 기준이라 "베타"로 표시
   ============================================================ */
import {
  commands as tmCommands, createFrameParser as tmParser, isTimemoreName,
} from "./timemore";

export const uuid16 = (n) => `0000${n.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;
const bytes = (dv) => { const a = new Uint8Array(dv.byteLength); for (let i = 0; i < a.length; i++) a[i] = dv.getUint8(i); return a; };
const xor = (arr) => arr.reduce((a, b) => a ^ b, 0);
const has = (name, words) => { const n = (name || "").toLowerCase(); return words.some((w) => n.includes(w)); };

// ── TIMEMORE (실기 확인) ────────────────────────────────────────
const timemore = {
  id: "timemore", label: "TIMEMORE", beta: false,
  models: "Black Mirror Dot · Basic 3 Link",
  names: ["TIMEMORE", "Timemore", "DOT", "Dot"],
  match: (n) => isTimemoreName(n) && !has(n, ["decent"]),
  profiles: [{ service: uuid16(0xfff0), notify: uuid16(0xfff1), write: uuid16(0xfff2) }],
  createParser: (on) => tmParser(on),
  init: [tmCommands.unitGrams(), tmCommands.mode(), tmCommands.readBattery()],
  commands: {
    tare: tmCommands.tare, timerStart: tmCommands.timerStart,
    timerStop: tmCommands.timerPause, timerReset: tmCommands.timerReset,
  },
};

// ── Decent Scale / Half Decent (공식 문서) ──────────────────────
// 7바이트: 03 | type | data×4 | XOR(0..5). 무게: type CE/CA, [2..3] int16 BE ÷10
// data 마지막 바이트(5) = 1 → 하트비트 사용 (Half Decent는 5초 안에 하트비트 없으면 끊음)
const dc = (type, a = 0, b = 0, c = 0, d = 0) => {
  const f = [0x03, type, a, b, c, d];
  return new Uint8Array([...f, xor(f)]);
};
const decent = {
  id: "decent", label: "Decent", beta: true,
  models: "Decent Scale · Half Decent",
  names: ["Decent"],
  match: (n) => has(n, ["decent"]),
  profiles: [{ service: uuid16(0xfff0), notify: uuid16(0xfff4), write: uuid16(0x36f5) }],
  createParser: (on) => (dv) => {
    const p = bytes(dv);
    if (p.length < 7 || p[0] !== 0x03) return;
    if (p[1] === 0xce || p[1] === 0xca) {
      const raw = (p[2] << 8) | p[3];
      on({ type: "weight", grams: (raw & 0x8000 ? raw - 0x10000 : raw) / 10 });
    } else if (p[1] === 0x0a && p[4] >= 3 && p[4] <= 100) {
      on({ type: "battery", percent: p[4] });
    }
  },
  // LED 켜기(+하트비트) — 무언가 보내야 무게가 오기 시작. v1.0은 명령을 놓칠 수 있어 두 번
  init: [dc(0x0a, 1, 1, 0, 1), dc(0x0a, 1, 1, 0, 1)],
  heartbeat: { ms: 2000, frame: () => dc(0x0a, 0x03, 0xff, 0xff, 0x00) },
  commands: {
    tare: () => dc(0x0f, 0, 0, 0, 1),
    timerStart: () => dc(0x0b, 0x03), timerStop: () => dc(0x0b, 0x00), timerReset: () => dc(0x0b, 0x02),
  },
};

// ── BOOKOO Themis (공식 문서, MIT) ──────────────────────────────
// 명령 6바이트: 03 0A cmd d1 d2 XOR / 무게 20바이트: 03 0B …
const bk = (cmd, d1 = 0, d2 = 0) => { const f = [0x03, 0x0a, cmd, d1, d2]; return new Uint8Array([...f, xor(f)]); };
const bookoo = {
  id: "bookoo", label: "BOOKOO", beta: true,
  models: "Themis Mini · Themis Ultra",
  names: ["BOOKOO", "bookoo", "BooKoo"],
  match: (n) => has(n, ["bookoo"]),
  profiles: [{ service: uuid16(0x0ffe), notify: uuid16(0xff11), write: uuid16(0xff12) }],
  createParser: (on) => (dv) => {
    const p = bytes(dv);
    if (p.length < 14 || p[0] !== 0x03 || p[1] !== 0x0b) return;
    const g = ((p[7] << 16) | (p[8] << 8) | p[9]) / 100;
    const f = ((p[11] << 8) | p[12]) / 100;
    on({ type: "weight", grams: p[6] === 0x2d ? -g : g, flow: p[10] === 0x2d ? -f : f });
    if (p[13] <= 100) on({ type: "battery", percent: p[13] });
  },
  init: [],
  commands: {
    tare: () => bk(0x01), timerStart: () => bk(0x04), timerStop: () => bk(0x05), timerReset: () => bk(0x06),
  },
};

// ── DiFluid Microbalance / Ti (공식 문서, MIT) ──────────────────
// DF DF func cmd len data… sum(앞 전부)&FF. 무게: func 3 cmd 0, data0-3 int32 BE ÷10, data4-5 유량 ×10
const df = (func, cmd, data = []) => {
  const f = [0xdf, 0xdf, func, cmd, data.length, ...data];
  return new Uint8Array([...f, f.reduce((a, b) => a + b, 0) & 0xff]);
};
function difluidParser(on) {
  let buf = [];
  return (dv) => {
    buf.push(...bytes(dv));
    for (;;) {
      const s = buf.findIndex((b, i) => b === 0xdf && buf[i + 1] === 0xdf);
      if (s < 0) { buf = buf.length && buf[buf.length - 1] === 0xdf ? [0xdf] : []; return; }
      if (s > 0) buf = buf.slice(s);
      if (buf.length < 5) return;
      if (buf[4] > 32) { buf = buf.slice(2); continue; }
      const total = 5 + buf[4] + 1;
      if (buf.length < total) return;
      const f = buf.slice(0, total);
      buf = buf.slice(total);
      if (f[2] === 3 && f[3] === 0 && f[4] >= 6) {
        const raw = (f[5] << 24) | (f[6] << 16) | (f[7] << 8) | f[8]; // 비트연산 = 부호 있는 32비트
        const fl = (f[9] << 8) | f[10];
        on({ type: "weight", grams: raw / 10, flow: (fl & 0x8000 ? fl - 0x10000 : fl) / 10 });
      } else if (f[2] === 3 && f[3] === 5 && f[4] >= 2 && f[6] <= 100) {
        on({ type: "battery", percent: f[6] });
      }
    }
  };
}
const difluid = {
  id: "difluid", label: "DiFluid", beta: true,
  models: "Microbalance · Microbalance Ti",
  names: ["Microbalance", "microbalance", "MB Ti", "mb ti"],
  match: (n) => has(n, ["microbalance", "mb ti"]),
  profiles: [
    { service: uuid16(0x00ee), notify: uuid16(0xaa01), write: uuid16(0xaa01) },
    { service: uuid16(0x00ee), notify: uuid16(0xff01), write: uuid16(0xff01) }, // 문서에 FF01 언급도 있어 대체 경로
    { service: uuid16(0x00dd), notify: uuid16(0xaa01), write: uuid16(0xaa01) }, // Ti
  ],
  createParser: difluidParser,
  init: [df(1, 4, [0]), df(1, 0, [1]), df(3, 5)], // 단위 g → 자동 전송 켜기 → 상태(배터리)
  commands: {
    tare: () => df(3, 2, [1]), timerStart: () => df(3, 2, [0]), timerStop: () => df(3, 1, [0]), timerReset: null,
  },
};

// ── Felicita Arc / Parallel ─────────────────────────────────────
// 18바이트 상태: [2] 부호('+'/'-'), [3..8] ASCII 숫자 6자리 ÷100, [15] 배터리 129~158
const felicita = {
  id: "felicita", label: "Felicita", beta: true,
  models: "Arc · Parallel",
  names: ["FELICITA", "Felicita"],
  match: (n) => has(n, ["felicita"]),
  profiles: [{ service: uuid16(0xffe0), notify: uuid16(0xffe1), write: uuid16(0xffe1) }],
  createParser: (on) => (dv) => {
    const p = bytes(dv);
    if (p.length < 16) return;
    let v = 0;
    for (let i = 3; i <= 8; i++) {
      const d = p[i] - 48;
      if (d < 0 || d > 9) return;
      v = v * 10 + d;
    }
    on({ type: "weight", grams: (p[2] === 0x2d ? -v : v) / 100 });
    const pct = Math.round(((p[15] - 129) / (158 - 129)) * 100);
    if (pct >= 0 && pct <= 100) on({ type: "battery", percent: pct });
  },
  init: [],
  commands: {
    tare: () => new Uint8Array([0x54]), timerStart: () => new Uint8Array([0x52]),
    timerStop: () => new Uint8Array([0x53]), timerReset: () => new Uint8Array([0x43]),
  },
};

// ── Acaia ───────────────────────────────────────────────────────
// EF DD cmd payload… ck1 ck2 (ck1 = payload 짝수 위치 합, ck2 = 홀수 위치 합)
// 이벤트(cmd 0C): EF DD 0C L type … (전체 길이 L+5). 무게 이벤트 type 5: [0..1] LE, [4] 소수 자리, [5]&2 음수
const ac = (cmd, payload) => {
  let c1 = 0, c2 = 0;
  payload.forEach((b, i) => { if (i % 2 === 0) c1 += b; else c2 += b; });
  return new Uint8Array([0xef, 0xdd, cmd, ...payload, c1 & 0xff, c2 & 0xff]);
};
const acaiaWeight = (p, o) => {
  if (p.length < o + 6) return null;
  const v = p[o] | (p[o + 1] << 8);
  const div = [1, 10, 100, 1000, 10000][p[o + 4]] || 10;
  return (p[o + 5] & 0x02 ? -v : v) / div;
};
const nextHeader = (buf) => buf.findIndex((b, i) => i > 1 && b === 0xef && buf[i + 1] === 0xdd);
function acaiaParser(on) {
  let buf = [];
  return (dv) => {
    buf.push(...bytes(dv));
    for (;;) {
      const s = buf.findIndex((b, i) => b === 0xef && buf[i + 1] === 0xdd);
      if (s < 0) { buf = buf.length && buf[buf.length - 1] === 0xef ? [0xef] : []; return; }
      if (s > 0) buf = buf.slice(s);
      if (buf.length < 5) return;
      const cmd = buf[2];
      if (cmd === 0x0c) {
        if (buf[3] < 2 || buf[3] > 64) { buf = buf.slice(2); continue; }
        const total = buf[3] + 5;
        if (buf.length < total) return;
        const m = buf.slice(0, total);
        buf = buf.slice(total);
        const type = m[4];
        let g = null;
        if (type === 5) g = acaiaWeight(m, 5);
        else if (type === 11 && m[7] === 5) g = acaiaWeight(m, 8);                          // 하트비트 응답 안의 무게
        else if (type === 8 && (m[5] === 0 || m[5] === 8) && m[6] === 5) g = acaiaWeight(m, 7); // 영점·시작 버튼 + 무게
        if (g != null) on({ type: "weight", grams: g });
      } else {
        if (cmd === 0x08) {
          const pct = buf[4] & 0x7f; // 설정 메시지 — 배터리
          if (pct <= 100) on({ type: "battery", percent: pct });
        }
        const n = nextHeader(buf);
        if (n < 0) { buf = []; return; }
        buf = buf.slice(n);
      }
    }
  };
}
const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
const NOTIFY_REQ = [9, 0, 1, 1, 2, 2, 5, 3, 4];
const ACAIA_NEW = { service: "49535343-fe7d-4ae5-8fa9-9fafd205e455", notify: "49535343-1e4d-4bd9-ba61-23c647249616", write: "49535343-8841-43f4-a8d4-ecbe34729bb3" };
const ACAIA_OLD = { service: uuid16(0x1820), notify: uuid16(0x2a80), write: uuid16(0x2a80) };
const acaia = {
  id: "acaia", label: "Acaia", beta: true,
  models: "Pearl · Pearl S · Lunar · Pyxis · Cinco · Umbra",
  names: ["ACAIA", "Acaia", "PEARL", "Pearl", "LUNAR", "Lunar", "PYXIS", "Pyxis", "PROCH", "CINCO", "Cinco", "UMBRA", "Umbra"],
  match: (n) => has(n, ["acaia", "pearl", "lunar", "pyxis", "proch", "cinco", "umbra"]),
  profiles: [ACAIA_NEW, ACAIA_OLD],
  createParser: acaiaParser,
  // 세대마다 인사(ident) 내용이 달라 연결된 profile에 맞춰 만듦
  initFor: (profile) => {
    const ident = profile.service === ACAIA_OLD.service ? new Array(15).fill(0x2d) : ascii("012345678901234");
    return [ac(0x0b, ident), ac(0x0c, NOTIFY_REQ)];
  },
  heartbeat: { ms: 2000, frame: () => ac(0x00, [0x02, 0x00]) },
  commands: {
    tare: () => ac(0x04, [0x00]),
    timerStart: () => ac(0x0d, [0x00, 0x00]), timerStop: () => ac(0x0d, [0x00, 0x02]), timerReset: () => ac(0x0d, [0x00, 0x01]),
  },
};

export const DRIVERS = [timemore, acaia, bookoo, felicita, decent, difluid];

// 이름이 맞는 드라이버를 앞에 두고, 나머지는 서비스 판별용으로 뒤에
export function driversFor(name) {
  const hit = DRIVERS.filter((d) => d.match(name || ""));
  return [...hit, ...DRIVERS.filter((d) => !hit.includes(d))];
}
export const ALL_SERVICES = [...new Set(DRIVERS.flatMap((d) => d.profiles.map((p) => p.service)))];
export const ALL_NAME_PREFIXES = [...new Set(DRIVERS.flatMap((d) => d.names))];
export const isKnownScaleName = (name) => DRIVERS.some((d) => d.match(name || ""));
export const initFrames = (driver, profile) => (driver.initFor ? driver.initFor(profile) : driver.init);
