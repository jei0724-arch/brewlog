/* ============================================================
   BREWLOG NOTE — src/hooks/useScale.js
   블루투스 저울 연결 (Web Bluetooth) — 현재 TIMEMORE Black Mirror 계열 지원
   ─ 연결 상태는 모듈 단위 싱글톤 → 레시피 모달을 닫았다 열어도 연결 유지
   ─ useScale()은 useSyncExternalStore로 구독 (무게 알림 100ms마다 갱신)
   ─ 지원: Chrome/Edge (PC), Chrome (안드로이드). iOS·Safari·Firefox는 미지원
   ─ 사용자 제스처(버튼 클릭) 안에서만 connect() 호출 가능 (브라우저 정책)
   ============================================================ */
import { useSyncExternalStore } from "react";
import {
  SERVICE_UUID, NOTIFY_UUID, WRITE_UUID,
  commands, createFrameParser,
} from "../utils/scale/timemore";

export const isScaleSupported =
  typeof navigator !== "undefined" && !!navigator.bluetooth && window.isSecureContext;

const initial = {
  status: "disconnected", // disconnected | connecting | connected
  deviceName: "",
  grams: null,
  flow: 0,
  battery: null,
  error: "",
  updatedAt: 0,
};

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
}

function friendlyError(err, lang) {
  const en = lang === "en";
  if (err?.name === "NotFoundError") return ""; // 사용자가 선택 창을 닫음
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
  if (state.status === "connecting") return;
  setState({ status: "connecting", error: "" });
  try {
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
    device = await navigator.bluetooth.requestDevice(options);
    device.removeEventListener("gattserverdisconnected", onDisconnected);
    device.addEventListener("gattserverdisconnected", onDisconnected);

    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    notifyChar = await service.getCharacteristic(NOTIFY_UUID);
    writeChar  = await service.getCharacteristic(WRITE_UUID);
    notifyChar.addEventListener("characteristicvaluechanged", onNotify);
    await notifyChar.startNotifications();

    // 초기화 순서: 단위(g) → 모드 설정해야 무게 알림이 오기 시작함
    await sleep(500);
    await send(commands.unitGrams());
    await sleep(200);
    await send(commands.mode());
    await sleep(100);
    await send(commands.readBattery());

    setState({ status: "connected", deviceName: device.name || "TIMEMORE", error: "" });
  } catch (err) {
    try { notifyChar?.removeEventListener("characteristicvaluechanged", onNotify); } catch { /* 이미 끊긴 경우 무시 */ }
    try { device?.gatt?.connected && device.gatt.disconnect(); } catch { /* 이미 끊긴 경우 무시 */ }
    writeChar = null;
    notifyChar = null;
    setState({ ...initial, error: friendlyError(err, lang) });
  }
}

export function disconnectScale() {
  try { device?.gatt?.connected && device.gatt.disconnect(); } catch { /* 이미 끊긴 경우 무시 */ }
  onDisconnected();
}

export const tareScale        = () => send(commands.tare());
export const scaleTimerStart  = () => send(commands.timerStart());
export const scaleTimerPause  = () => send(commands.timerPause());
export const scaleTimerReset  = () => send(commands.timerReset());

export function useScale() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
