/* ============================================================
   BREWLOG NOTE — src/hooks/useScale.js
   블루투스 저울 연결 — 여러 브랜드 (utils/scale/drivers.js)
   TIMEMORE · Acaia · BOOKOO · Felicita · Decent · DiFluid (TIMEMORE 외는 베타)
   ─ 웹: Web Bluetooth / 앱(Capacitor, 아이폰 포함): utils/scale/nativeBle (isNativeApp)
   ─ 연결 상태는 모듈 단위 싱글톤 → 레시피 모달을 닫았다 열어도 연결 유지
   ─ useScale()은 useSyncExternalStore로 구독 (무게 알림마다 갱신)
   ─ 지원: Chrome/Edge (PC), Chrome (안드로이드), 브루로그 앱(iOS). 웹 iOS·Safari·Firefox는 미지원
   ─ 웹은 사용자 제스처(버튼 클릭) 안에서만 첫 연결 가능 (브라우저 정책)
   ─ 브랜드 판별: 기기 이름으로 드라이버를 먼저 시도 → 안 맞으면 저울이 가진 서비스·특성으로
   ─ 하트비트가 필요한 저울(Acaia·Decent)은 연결 동안 주기적으로 보냄
   ─ 유량(g/s)을 저울이 안 주면 최근 1.5초 무게 변화로 계산
   ─ 자동 연결: 한 번 연결을 허락한 저울은 getDevices()로 다시 찾아 버튼 없이 연결
     (타이머 화면이 떠 있는 동안 저울이 켜질 때까지 계속 시도, 끊기면 다시 시도).
     사용자가 "연결 해제"를 누르면 그 세션에선 멈춤
   ─ 저장: localStorage "brewlog.scale.lastId" = 마지막으로 연결한 기기 id
   ============================================================ */
import { useSyncExternalStore } from "react";
import { ALL_SERVICES, ALL_NAME_PREFIXES, driversFor, initFrames, isKnownScaleName } from "../utils/scale/drivers";
import {
  isNativeApp, nativeFindScale, nativeKnownScale, nativeConnect, nativeSubscribe, nativeSend, nativeDisconnect,
} from "../utils/scale/nativeBle";

const hasWebBluetooth =
  typeof navigator !== "undefined" && !!navigator.bluetooth && window.isSecureContext;
export const isScaleSupported = isNativeApp || hasWebBluetooth;

const initial = {
  status: "disconnected", // disconnected | connecting | connected
  deviceName: "",
  brand: "",     // 드라이버 이름 (TIMEMORE, Acaia …)
  beta: false,   // 실기 확인 전인 드라이버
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
let connectGen = 0;       // 수동 연결이 끼어들면 늦게 끝난 자동 시도가 상태를 덮지 않도록

let state = initial;
const listeners = new Set();
let device = null;        // 웹: BluetoothDevice / 앱: { deviceId, name }
let link = null;          // { driver, profile, notifyChar?, writeChar?, onValue?, noResponse }
let heartbeatTimer = null;
let flowSamples = [];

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
  if (!link || !frame) return false;
  if (isNativeApp) return nativeSend(link.profile.service, link.profile.write, frame, link.noResponse);
  const ch = link.writeChar;
  try {
    if (link.noResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(frame);
    else await ch.writeValue(frame);
    return true;
  } catch {
    return false;
  }
}
const sendCmd = (name) => {
  const make = link?.driver.commands[name];
  return make ? send(make()) : Promise.resolve(false);
};

// 저울이 유량을 안 주면 최근 1.5초 무게 변화로 계산
function flowFrom(grams, t) {
  flowSamples.push({ g: grams, t });
  flowSamples = flowSamples.filter((s) => t - s.t <= 1500);
  const a = flowSamples[0];
  return a && t - a.t >= 500 ? Math.max(0, (grams - a.g) / ((t - a.t) / 1000)) : 0;
}

function onEvent(ev) {
  if (ev.type === "weight") {
    if (!(ev.grams > -3000 && ev.grams < 5000)) return; // 비정상 값 방어
    const t = Date.now();
    const flow = ev.flow != null ? ev.flow : flowFrom(ev.grams, t);
    setState({ grams: Math.round(ev.grams * 10) / 10, flow, updatedAt: t });
  } else if (ev.type === "battery") {
    if (ev.percent !== state.battery) setState({ battery: ev.percent });
  }
}

function teardownLink() {
  clearInterval(heartbeatTimer);
  heartbeatTimer = null;
  if (link?.notifyChar && link.onValue) {
    try { link.notifyChar.removeEventListener("characteristicvaluechanged", link.onValue); } catch { /* 이미 끊김 */ }
  }
  link = null;
  flowSamples = [];
}

function onDisconnected() {
  teardownLink();
  setState({ ...initial, deviceName: state.deviceName });
  scheduleAuto(2000); // 저울이 꺼졌다 켜지거나 멀어졌다 돌아오면 다시 붙음
}

function friendlyError(err, lang) {
  const en = lang === "en";
  if (err?.name === "NotFoundError") return ""; // 사용자가 선택 창을 닫음
  if (/cancel/i.test(err?.message || "")) return ""; // 앱: 기기 목록을 닫음
  if (err?.name === "SecurityError") return en ? "Bluetooth is blocked on this page." : "이 페이지에서 블루투스 사용이 막혀 있어요.";
  if (err?.message === "unsupported") {
    return en ? "This device isn't a supported scale." : "지원하는 저울이 아니에요.";
  }
  return en
    ? "Couldn't connect. Close the scale's own app and turn the scale off and on."
    : "연결하지 못했어요. 저울 전용 앱을 닫고 저울을 껐다 켠 뒤 다시 시도해 주세요.";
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
      await attach(await nativeFindScale({ showAll }));
      return;
    }
    const options = showAll
      ? { acceptAllDevices: true, optionalServices: ALL_SERVICES }
      : {
          filters: [
            ...ALL_SERVICES.map((s) => ({ services: [s] })),
            ...ALL_NAME_PREFIXES.map((p) => ({ namePrefix: p })),
          ],
          optionalServices: ALL_SERVICES,
        };
    await attach(await navigator.bluetooth.requestDevice(options));
  } catch (err) {
    cleanupFailed();
    setState({ ...initial, error: friendlyError(err, lang) });
  }
}

function cleanupFailed() {
  teardownLink();
  if (isNativeApp) { nativeDisconnect(); return; }
  try { device?.gatt?.connected && device.gatt.disconnect(); } catch { /* 이미 끊긴 경우 무시 */ }
}

function withTimeout(p, ms) {
  let id;
  return Promise.race([p, new Promise((_, rej) => { id = setTimeout(() => rej(new Error("timeout")), ms); })])
    .finally(() => clearTimeout(id));
}

// 웹: 드라이버 후보를 차례로 — 서비스·특성이 다 있으면 그 드라이버
async function resolveWeb(server, name) {
  for (const driver of driversFor(name)) {
    for (const profile of driver.profiles) {
      try {
        const svc = await server.getPrimaryService(profile.service);
        const notifyChar = await svc.getCharacteristic(profile.notify);
        const writeChar = profile.write === profile.notify ? notifyChar : await svc.getCharacteristic(profile.write);
        return { driver, profile, notifyChar, writeChar, noResponse: !!writeChar.properties?.writeWithoutResponse };
      } catch { /* 이 profile 아님 → 다음 */ }
    }
  }
  throw new Error("unsupported");
}

// 앱: 연결 때 받은 서비스 목록에서 고름
function resolveNative(services, name) {
  const find = (s, c) => services.find((x) => x.uuid === s)?.characteristics.find((y) => y.uuid === c);
  for (const driver of driversFor(name)) {
    for (const profile of driver.profiles) {
      const n = find(profile.service, profile.notify);
      const w = find(profile.service, profile.write);
      if (n && w) return { driver, profile, noResponse: !!w.properties.writeWithoutResponse };
    }
  }
  throw new Error("unsupported");
}

// 고른(또는 다시 찾은) 기기에 연결 + 드라이버 판별 + 초기화
async function attach(dev) {
  device = dev;
  const name = dev.name || "";
  let id;
  if (isNativeApp) {
    id = dev.deviceId;
    const services = await nativeConnect(id, onDisconnected);
    link = resolveNative(services, name);
    await nativeSubscribe(link.profile.service, link.profile.notify, link.driver.createParser(onEvent));
  } else {
    id = dev.id;
    dev.removeEventListener("gattserverdisconnected", onDisconnected);
    dev.addEventListener("gattserverdisconnected", onDisconnected);
    const server = await withTimeout(dev.gatt.connect(), 12000);
    link = await resolveWeb(server, name);
    const parse = link.driver.createParser(onEvent);
    link.onValue = (e) => parse(e.target.value);
    link.notifyChar.addEventListener("characteristicvaluechanged", link.onValue);
    await link.notifyChar.startNotifications();
  }

  // 드라이버별 초기화 명령 (명령 사이 간격을 둬야 저울이 놓치지 않음)
  await sleep(400);
  for (const frame of initFrames(link.driver, link.profile)) {
    await send(frame);
    await sleep(200);
  }
  if (link.driver.heartbeat) {
    const hb = link.driver.heartbeat;
    heartbeatTimer = setInterval(() => send(hb.frame()), hb.ms);
  }

  autoStopped = false;
  try { localStorage.setItem(LAST_ID_KEY, id); } catch { /* 저장소 막힘 */ }
  setState({
    status: "connected", deviceName: name || link.driver.label, brand: link.driver.label,
    beta: link.driver.beta, error: "", auto: false,
  });
}

// ── 자동 연결 ────────────────────────────────────────────────────
function scheduleAuto(ms) {
  clearTimeout(autoTimer);
  // getDevices가 없어도, 이번에 앱을 연 뒤 한 번 연결했던 기기(device)로는 다시 붙을 수 있음
  if (!isScaleSupported || (!canAutoConnect && !device) || autoStopped || autoUsers <= 0) return;
  autoTimer = setTimeout(runAuto, ms);
}

async function findKnownScale() {
  let lastId = null;
  try { lastId = localStorage.getItem(LAST_ID_KEY); } catch { /* 저장소 막힘 */ }
  if (isNativeApp) return (await nativeKnownScale(lastId)) || device;
  if (!canAutoConnect) return device;
  const devices = await navigator.bluetooth.getDevices();
  return devices.find((d) => d.id === lastId) || devices.find((d) => isKnownScaleName(d.name || "")) || device || null;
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
    await attach(known);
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

export const tareScale        = () => sendCmd("tare");
export const scaleTimerStart  = () => sendCmd("timerStart");
export const scaleTimerPause  = () => sendCmd("timerStop");
export const scaleTimerReset  = () => sendCmd("timerReset");

export function useScale() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
