/* ============================================================
   BREWLOG NOTE — src/utils/scale/nativeBle.js
   Capacitor 앱(아이폰 등)에서 쓰는 네이티브 블루투스 통로 — 브랜드와 무관한 얇은 층
   ─ 웹은 Web Bluetooth(navigator.bluetooth), 앱은 @capacitor-community/bluetooth-le
     → hooks/useScale이 isNativeApp이면 이 파일 함수로 연결·구독·전송 (프로토콜은 drivers.js)
   ─ 플러그인은 앱 안에서만 동적 import (웹 번들 크기에 영향 없음)
   ─ 저울 찾기: 4초 동안 주변을 훑어 지원 브랜드 이름(또는 지원 서비스)인 기기 중
     신호가 가장 센 것을 바로 고름 → 못 찾으면 기기 목록에서 직접 고르기
   ─ 블루투스가 꺼져 있으면(안드로이드) 시스템 "블루투스를 켤까요?" 창을 먼저 띄움 → 그래도 꺼져 있으면 "bt-off" 오류
   ─ 안드로이드 12+는 위치 권한 없이 스캔(androidNeverForLocation — AndroidManifest의 neverForLocation과 짝)
   ─ nativeOpenSettings: 블루투스 설정 / 앱 권한 설정 화면 열기 (오류 안내 버튼용)
   ─ 자동 연결: 지난번 deviceId를 getDevices([id])로 다시 불러 연결 (iOS는 앱마다 id 고정)
   ============================================================ */
import { ALL_SERVICES, isKnownScaleName } from "./drivers";

const SCAN_MS = 4000;

export const isNativeApp =
  typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.();

let ble = null;
let ready = false;
let current = null; // 연결된 deviceId

async function client() {
  if (!ble) ({ BleClient: ble } = await import("@capacitor-community/bluetooth-le"));
  if (!ready) {
    await ble.initialize({ androidNeverForLocation: true }); // iOS·안드로이드: 처음 한 번 블루투스 권한 창
    ready = true;
  }
  return ble;
}

function scanForScale(c) {
  return new Promise((resolve) => {
    let best = null;
    c.requestLEScan({ allowDuplicates: false }, (r) => {
      const name = r.device?.name || r.localName || "";
      const hasSvc = (r.uuids || []).some((u) => ALL_SERVICES.includes(u.toLowerCase()));
      if (!isKnownScaleName(name) && !hasSvc) return;
      if (!best || (r.rssi ?? -999) > best.rssi) best = { ...r.device, name: name || r.device?.name, rssi: r.rssi ?? -999 };
    })
      .then(() => setTimeout(() => { c.stopLEScan().catch(() => {}).finally(() => resolve(best)); }, SCAN_MS))
      .catch(() => resolve(null));
  });
}

// 블루투스가 꺼져 있으면 켜 달라고 요청 (안드로이드: 시스템 창 / iOS: 요청 불가 → 바로 bt-off)
async function ensureEnabled(c) {
  if (await c.isEnabled().catch(() => true)) return;
  try { await c.requestEnable(); } catch { /* iOS 미지원 또는 사용자가 거절 */ }
  if (!(await c.isEnabled().catch(() => true))) throw new Error("bt-off");
}

export async function nativeOpenSettings(kind) {
  try {
    const c = await client();
    if (kind === "bluetooth") await c.openBluetoothSettings();
    else await c.openAppSettings();
  } catch { /* 지원 안 하는 플랫폼 */ }
}

// showAll: 자동으로 못 찾을 때 주변 기기 전체 목록에서 직접 고르기
export async function nativeFindScale({ showAll = false } = {}) {
  const c = await client();
  await ensureEnabled(c);
  if (!showAll) {
    const found = await scanForScale(c);
    if (found) return found;
  }
  return c.requestDevice({ optionalServices: ALL_SERVICES });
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

// 연결 후 저울이 가진 서비스·특성 목록 반환 → useScale이 드라이버 profile을 고름
export async function nativeConnect(deviceId, onDisconnect) {
  const c = await client();
  await c.connect(deviceId, () => { if (current === deviceId) current = null; onDisconnect(); }, { timeout: 12000 });
  current = deviceId;
  const services = await c.getServices(deviceId);
  return services.map((s) => ({
    uuid: s.uuid.toLowerCase(),
    characteristics: (s.characteristics || []).map((ch) => ({ uuid: ch.uuid.toLowerCase(), properties: ch.properties || {} })),
  }));
}

export async function nativeSubscribe(service, characteristic, onData) {
  const c = await client();
  await c.startNotifications(current, service, characteristic, onData);
}

export async function nativeSend(service, characteristic, frame, withoutResponse) {
  if (!current || !ble) return false;
  const dv = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  try {
    if (withoutResponse) await ble.writeWithoutResponse(current, service, characteristic, dv);
    else await ble.write(current, service, characteristic, dv);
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
