/* ============================================================
   BREWLOG NOTE — src/utils/scale/nativeBle.js
   Capacitor 앱(아이폰 등)에서 쓰는 네이티브 블루투스 통로
   ─ 웹은 Web Bluetooth(navigator.bluetooth), 앱은 @capacitor-community/bluetooth-le
     → hooks/useScale이 isNativeApp이면 이 파일의 함수로 연결·전송
   ─ 플러그인은 앱 안에서만 동적 import (웹 번들 크기에 영향 없음)
   ─ 저울 찾기: 4초 동안 주변을 훑어 타임모어 이름(또는 0xFFF0 서비스)인 기기 중
     신호가 가장 센 것을 바로 고름 → 못 찾으면 기기 목록에서 직접 고르기
   ─ 자동 연결: 지난번 deviceId를 getDevices([id])로 다시 불러 연결 (iOS는 앱마다 id 고정)
   ============================================================ */
import { isTimemoreName } from "./timemore";

const uuid16 = (n) => `0000${n.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;
const SVC = uuid16(0xfff0);
const NOTIFY = uuid16(0xfff1);
const WRITE = uuid16(0xfff2);
const SCAN_MS = 4000;

export const isNativeApp =
  typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.();

let ble = null;
let ready = false;
let current = null; // 연결된 deviceId

async function client() {
  if (!ble) ({ BleClient: ble } = await import("@capacitor-community/bluetooth-le"));
  if (!ready) {
    await ble.initialize(); // iOS: 처음 한 번 블루투스 권한 창
    ready = true;
  }
  return ble;
}

function scanForScale(c) {
  return new Promise((resolve) => {
    let best = null;
    c.requestLEScan({ allowDuplicates: false }, (r) => {
      const name = r.device?.name || r.localName || "";
      const hasSvc = (r.uuids || []).some((u) => u.toLowerCase() === SVC);
      if (!isTimemoreName(name) && !hasSvc) return;
      if (!best || (r.rssi ?? -999) > best.rssi) best = { ...r.device, name: name || r.device?.name, rssi: r.rssi ?? -999 };
    })
      .then(() => setTimeout(() => { c.stopLEScan().catch(() => {}).finally(() => resolve(best)); }, SCAN_MS))
      .catch(() => resolve(null));
  });
}

// showAll: 자동으로 못 찾을 때 주변 기기 전체 목록에서 직접 고르기
export async function nativeFindScale({ showAll = false } = {}) {
  const c = await client();
  if (!showAll) {
    const found = await scanForScale(c);
    if (found) return found;
  }
  return c.requestDevice({ optionalServices: [SVC] });
}

export async function nativeKnownScale(deviceId) {
  if (!deviceId) return null;
  try {
    const c = await client();
    const [d] = await c.getDevices([deviceId]);
    return d || null;
  } catch {
    return null;
  }
}

export async function nativeAttach(deviceId, onData, onDisconnect) {
  const c = await client();
  await c.connect(deviceId, () => { if (current === deviceId) current = null; onDisconnect(); }, { timeout: 12000 });
  current = deviceId;
  await c.startNotifications(deviceId, SVC, NOTIFY, onData);
}

export async function nativeSend(frame) {
  if (!current || !ble) return false;
  try {
    await ble.writeWithoutResponse(current, SVC, WRITE, new DataView(frame.buffer, frame.byteOffset, frame.byteLength));
    return true;
  } catch {
    return false;
  }
}

export async function nativeDisconnect() {
  const id = current;
  current = null;
  if (id && ble) {
    try { await ble.disconnect(id); } catch { /* 이미 끊김 */ }
  }
}
