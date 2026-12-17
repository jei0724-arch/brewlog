/* ============================================================
   BREWLOG NOTE — src/utils/scale/timemore.js
   TIMEMORE Black Mirror (DOT TES017 등) BLE 프로토콜
   ─ 출처: TIMEMORE-COFFEE/open-scale-protocol (v1.0.3) 문서를 보고 직접 구현
   ─ GATT: 서비스 0xFFF0 / 수신(notify) 0xFFF1 / 송신(write w/o response) 0xFFF2
   ─ 프레임: A5 5A | opcode | cmd | len(2B, BE) | payload | CRC16(2B, BE)
     opcode 0x01=Notify 0x02=Read 0x03=Write
   ─ CRC: CRC-16/MODBUS (reflected poly 0xA001, init 0xFFFF), 헤더부터 payload까지
   ─ 무게 알림(cmd 0x01, 100ms마다): int32 BE 무게(0.1g) | int16 BE 유량(0.1g/s)
     | uint16 BE 저울 타이머(초) | uint8 과부하
   ─ 브라우저/React와 무관한 순수 함수만 둠 → 테스트하기 쉬움
   ============================================================ */

export const SERVICE_UUID = 0xfff0;
export const NOTIFY_UUID  = 0xfff1;
export const WRITE_UUID   = 0xfff2;

const H1 = 0xa5;
const H2 = 0x5a;
const OP_NOTIFY = 0x01;
const OP_READ   = 0x02;
const OP_WRITE  = 0x03;

const CMD_WEIGHT  = 0x01;
const CMD_TIMER   = 0x02;
const CMD_BATTERY = 0x05;
const CMD_UNIT    = 0x06;
const CMD_MODE    = 0x08; // 문서에는 없지만 이걸 보내야 무게 알림이 시작됨 (커뮤니티 구현 공통)
const CMD_TARE    = 0x0d;

const MAX_PAYLOAD = 64;

export function crc16(bytes) {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
    }
  }
  return crc & 0xffff;
}

export function buildFrame(opcode, cmd, payload = []) {
  const len = payload.length;
  const body = [H1, H2, opcode, cmd, (len >> 8) & 0xff, len & 0xff, ...payload];
  const crc = crc16(body);
  return new Uint8Array([...body, (crc >> 8) & 0xff, crc & 0xff]);
}

export const commands = {
  tare:         () => buildFrame(OP_WRITE, CMD_TARE),
  timerStart:   () => buildFrame(OP_WRITE, CMD_TIMER, [0x01]),
  timerPause:   () => buildFrame(OP_WRITE, CMD_TIMER, [0x02]),
  timerReset:   () => buildFrame(OP_WRITE, CMD_TIMER, [0x03]),
  unitGrams:    () => buildFrame(OP_WRITE, CMD_UNIT, [0x00]),
  mode:         () => buildFrame(OP_WRITE, CMD_MODE, [0x01, 0x00]),
  readBattery:  () => buildFrame(OP_READ, CMD_BATTERY),
};

function readInt32BE(p, o) {
  return (p[o] << 24) | (p[o + 1] << 16) | (p[o + 2] << 8) | p[o + 3]; // JS 비트연산 = 부호 있는 32비트
}
function readInt16BE(p, o) {
  const v = (p[o] << 8) | p[o + 1];
  return v & 0x8000 ? v - 0x10000 : v;
}

// 패킷 하나 해석 → 이벤트 객체 또는 null
export function parseFrame(opcode, cmd, payload) {
  if (opcode === OP_NOTIFY && cmd === CMD_WEIGHT && payload.length >= 9) {
    const grams = readInt32BE(payload, 0) / 10;
    if (grams < -3000 || grams > 5000) return null; // 비정상 값 방어
    return {
      type: "weight",
      grams,
      flow: readInt16BE(payload, 4) / 10,
      scaleSeconds: (payload[6] << 8) | payload[7],
      overload: payload[8] === 1,
    };
  }
  if (cmd === CMD_BATTERY && payload.length >= 1) {
    const pct = payload.length >= 2 ? payload[1] : payload[0];
    return pct <= 100 ? { type: "battery", percent: pct } : null;
  }
  return null;
}

// 수신 바이트를 이어 붙여 프레임 단위로 잘라 주는 파서 (알림이 쪼개지거나 붙어 와도 처리)
export function createFrameParser(onEvent) {
  let buf = [];
  return function push(dataView) {
    for (let i = 0; i < dataView.byteLength; i++) buf.push(dataView.getUint8(i));
    for (;;) {
      // 헤더 A5 5A 위치로 재동기화
      let start = -1;
      for (let i = 0; i + 1 < buf.length; i++) {
        if (buf[i] === H1 && buf[i + 1] === H2) { start = i; break; }
      }
      if (start < 0) { buf = buf.length && buf[buf.length - 1] === H1 ? [H1] : []; return; }
      if (start > 0) buf = buf.slice(start);
      if (buf.length < 6) return;
      const len = (buf[4] << 8) | buf[5];
      if (len > MAX_PAYLOAD) { buf = buf.slice(1); continue; }
      const total = 6 + len + 2;
      if (buf.length < total) return;
      const frame = buf.slice(0, total);
      buf = buf.slice(total);
      // CRC는 펌웨어에 따라 0000으로 오는 경우가 있다고 알려져 있어 불일치해도 버리지 않음
      const ev = parseFrame(frame[2], frame[3], frame.slice(6, 6 + len));
      if (ev) onEvent(ev);
    }
  };
}

export function isTimemoreName(name = "") {
  const n = name.toLowerCase();
  return n.includes("timemore") || n.includes("dot") || n.includes("tes017") || n.includes("basic");
}
