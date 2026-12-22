/* ============================================================
   BREWLOG NOTE — src/hooks/useScale.js
   블루투스 저울 연결 — 현재 TIMEMORE Black Mirror 계열 지원
   ─ 웹: Web Bluetooth / 앱(Capacitor, 아이폰 포함): utils/scale/nativeBle (isNativeApp)
   ─ 연결 상태는 모듈 단위 싱글톤 → 레시피 모달을 닫았다 열어도 연결 유지
   ─ useScale()은 useSyncExternalStore로 구독 (무게 알림 100ms마다 갱신)
   ─ 지원: Chrome/Edge (PC), Chrome (안드로이드), 브루로그 앱(iOS). 웹 iOS·Safari·Firefox는 미지원
   ─ 사용자 제스처(버튼 클릭) 안에서만 connect() 호출 가능 (브라우저 정책)
   ─ 자동 연결: 한 번 연결을 허락한 저울은 navigator.bluetooth.getDevices()로 다시 찾아
     버튼 없이 연결 (타이머 화면이 떠 있는 동안 저울이 켜질 때까지 계속 시도,
     연결이 끊기면 다시 시도). 사용자가 "연결 해제"를 누르면 그 세션에선 멈춤
   ============================================================ */
import { useSyncExternalStore } from "react";
import {
  SERVICE_UUID, NOTIFY_UUID, WRITE_UUID,
  commands, createFrameParser, isTimemoreName,
} from "../utils/scale/timemore";
import {
  isNativeApp, nativeFindScale, nativeKnownScale, nativeAttach, nativeSend, nativeDisconnect,
} from "../utils/scale/nativeBle";

const hasWebBluetooth =
  typeof navigator !== "undefined" && !!navigator.bluetooth && window.isSecureContext;
export const isScaleSupported = isNativeApp || hasWebBluetooth;

const initial = {
  status: "disconnected", // disconnected | connecting | connected
  deviceName: "",
  grams: null,
  flow: 0,
  battery: null,
  error: "",
  updatedAt: 0,
  auto: false, // 지금 연결 시도가 자동 연결인지 (안내 문구용)
};

export const canAutoConnect = isNativeApp || (hasWebBluetooth && typeof navigator.bluetooth.getDevices === "function");
const LAST_ID_KEY = "brewlog.scale.lastId";
let autoUsers = 0;        // 자동 연결을 원하는 화면 수 (타이머가 떠 있는 동안 > 0)
let autoStopped = false;  // 사용자가 직접 연결 해제 → 이번 세션엔 자동 연결 안 함
let autoTimer = null;
let autoRunning = false;
let connectGen = 0;     // 수동 연결이 끼어들면 늦게 끝난 자동 시도가 상태를 덮지 않도록

let state = initial;
const listeners = new Set();
let device = null;
let writeChar = null;
let notifyChar = null;

function setState(patch) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

function subscribe(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}
function getSnapshot() { return state; }

export function getScaleState() { return state; }
export const subscribeScale = subscribe;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function send(frame) {
  if (isNativeApp) return nativeSend(frame);
  if (!writeChar) return false;
  try {
    if (writeChar.writeValueWithoutResponse) await writeChar.writeValueWithoutResponse(frame);
    else await writeChar.writeValue(frame);
    return true;
  } catch {
    return false;
  }
}

const parser = createFrameParser((ev) => {
  if (ev.type === "weight") {
    setState({ grams: ev.grams, flow: ev.flow, updatedAt: Date.now() });
  } else if (ev.type === "battery") {
    setState({ battery: ev.percent });
  }
});

function onNotify(e) { parser(e.target.value); }

function onDisconnected() {
  try { notifyChar?.removeEventListener("characteristicvaluechanged", onNotify); } catch { /* 이미 끊긴 경우 무시 */ }
  writeChar = null;
  notifyChar = null;
  setState({ ...initial, deviceName: state.deviceName });
  scheduleAuto(2000); // 저울이 꺼졌다 켜지거나 멀어졌다 돌아오면 다시 붙음
}

function friendlyError(err, lang) {
  const en = lang === "en";
  if (err?.name === "NotFoundError") return ""; // 사용자가 선택 창을 닫음
  if (/cancel/i.test(err?.message || "")) return ""; // 앱: 기기 목록을 닫음
  if (err?.name === "SecurityError") return en ? "Bluetooth is blocked on this page." : "이 페이지에서 블루투스 사용이 막혀 있어요.";
  if (/service/i.test(err?.message || "")) {
    return en ? "This device isn't a supported TIMEMORE scale." : "지원하는 타임모어 저울이 아니에요.";
  }
  return en
    ? "Couldn't connect. Close the TIMEMORE app and turn the scale off and on."
    : "연결하지 못했어요. 타임모어 앱을 닫고 저울을 껐다 켠 뒤 다시 시도해 주세요.";
}

// showAll: 기본 필터로 저울이 목록에 안 보일 때, 주변 기기 전체를 보여주는 대체 경로
export async function connectScale({ showAll = false, lang = "ko" } = {}) {
  if (!isScaleSupported) return;
  if (state.status === "connecting" && !state.auto) return;
  clearTimeout(autoTimer);
  connectGen += 1;
  setState({ status: "connecting", error: "", auto: false });
  try {
    if (isNativeApp) {
      const found = await nativeFindScale({ showAll });
      await attachNative(found);
      return;
    }
    const options = showAll
      ? { acceptAllDevices: true, optionalServices: [SERVICE_UUID] }
      : {
          filters: [
            { services: [SERVICE_UUID] },
            { namePrefix: "TIMEMORE" }, { namePrefix: "Timemore" },
            { namePrefix: "DOT" }, { namePrefix: "Dot" },
          ],
          optionalServices: [SERVICE_UUID],
        };
    const picked = await navigator.bluetooth.requestDevice(options);
    await attach(picked);
  } catch (err) {
    cleanupFailed();
    setState({ ...initial, error: friendlyError(err, lang) });
  }
}

function cleanupFailed() {
  if (isNativeApp) { nativeDisconnect(); return; }
  try { notifyChar?.removeEventListener("characteristicvaluechanged", onNotify); } catch { /* 이미 끊긴 경우 무시 */ }
  try { device?.gatt?.connected && device.gatt.disconnect(); } catch { /* 이미 끊긴 경우 무시 */ }
  writeChar = null;
  notifyChar = null;
}

function withTimeout(p, ms) {
  let id;
  return Promise.race([p, new Promise((_, rej) => { id = setTimeout(() => rej(new Error("timeout")), ms); })])
    .finally(() => clearTimeout(id));
}

// 고른(또는 다시 찾은) 기기에 GATT 연결 + 초기화
async function attach(dev) {
  device = dev;
  device.removeEventListener("gattserverdisconnected", onDisconnected);
  device.addEventListener("gattserverdisconnected", onDisconnected);

  const server = await withTimeout(device.gatt.connect(), 12000);
  const service = await server.getPrimaryService(SERVICE_UUID);
  notifyChar = await service.getCharacteristic(NOTIFY_UUID);
  writeChar  = await service.getCharacteristic(WRITE_UUID);
  notifyChar.addEventListener("characteristicvaluechanged", onNotify);
  await notifyChar.startNotifications();

  await initScale(device.id, device.name);
}

// 앱(네이티브): dev = { deviceId, name }
async function attachNative(dev) {
  device = dev;
  await nativeAttach(dev.deviceId, (dv) => parser(dv), onDisconnected);
  await initScale(dev.deviceId, dev.name);
}

// 초기화 순서: 단위(g) → 모드 설정해야 무게 알림이 오기 시작함
async function initScale(id, name) {
  await sleep(500);
  await send(commands.unitGrams());
  await sleep(200);
  await send(commands.mode());
  await sleep(100);
  await send(commands.readBattery());

  autoStopped = false;
  try { localStorage.setItem(LAST_ID_KEY, id); } catch { /* 저장소 막힘 */ }
  setState({ status: "connected", deviceName: name || "TIMEMORE", error: "", auto: false });
}

// ── 자동 연결 ────────────────────────────────────────────────────
function scheduleAuto(ms) {
  clearTimeout(autoTimer);
  // getDevices가 없어도, 이번에 앱을 연 뒤 한 번 연결했던 기기(device)로는 다시 붙을 수 있음
  if (!isScaleSupported || (!canAutoConnect && !device) || autoStopped || autoUsers <= 0) return;
  autoTimer = setTimeout(runAuto, ms);
}

async function findKnownScale() {
  if (isNativeApp) {
    let id = null;
    try { id = localStorage.getItem(LAST_ID_KEY); } catch { /* 저장소 막힘 */ }
    return (await nativeKnownScale(id)) || device;
  }
  if (!canAutoConnect) return device;
  const devices = await navigator.bluetooth.getDevices();
  let lastId = null;
  try { lastId = localStorage.getItem(LAST_ID_KEY); } catch { /* 저장소 막힘 */ }
  return devices.find((d) => d.id === lastId) || devices.find((d) => isTimemoreName(d.name || "")) || device || null;
}

async function runAuto() {
  if (autoRunning || autoStopped || autoUsers <= 0 || state.status !== "disconnected") return;
  autoRunning = true;
  const gen = ++connectGen;
  let known = null;
  try {
    known = await findKnownScale();
    if (!known) return; // 아직 한 번도 허락한 저울이 없음 → 버튼으로 첫 연결 필요
    setState({ status: "connecting", error: "", auto: true });
    await (isNativeApp ? attachNative(known) : attach(known));
  } catch {
    if (gen === connectGen) {
      cleanupFailed();
      setState({ ...initial, deviceName: state.deviceName });
    }
  } finally {
    autoRunning = false;
    // 저울이 꺼져 있으면 연결이 실패함 → 타이머 화면이 떠 있는 동안 조금 쉬었다 다시
    if (known && gen === connectGen && state.status === "disconnected") scheduleAuto(4000);
  }
}

// 타이머 화면이 뜰 때 호출 → 정리 함수 반환 (useEffect에서 그대로 사용)
export function enableAutoConnect() {
  autoUsers += 1;
  scheduleAuto(300);
  return () => {
    autoUsers = Math.max(0, autoUsers - 1);
    if (autoUsers === 0) clearTimeout(autoTimer);
  };
}

export function disconnectScale() {
  autoStopped = true;
  clearTimeout(autoTimer);
  if (isNativeApp) nativeDisconnect();
  else {
    try { device?.gatt?.connected && device.gatt.disconnect(); } catch { /* 이미 끊긴 경우 무시 */ }
  }
  onDisconnected();
}

export const tareScale        = () => send(commands.tare());
export const scaleTimerStart  = () => send(commands.timerStart());
export const scaleTimerPause  = () => send(commands.timerPause());
export const scaleTimerReset  = () => send(commands.timerReset());

export function useScale() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
