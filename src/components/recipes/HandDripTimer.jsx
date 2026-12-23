/* ============================================================
   BREWLOG NOTE — src/components/recipes/HandDripTimer.jsx
   핸드드립 전용 타이머
   ─ pourStages의 각 time 값은 "그 구간 자체의 길이(duration)"이며,
     배열 순서 = 실제 브루잉 순서. 절대시간이 아니므로 정렬하지 않고
     순서대로 누적(cumulative)해서 시작/종료 시점을 계산함
   ─ 기록 모드: 계획된 구간이 없을 때 — "구간 기록"으로 새로 만듦
     (직전 기록 시점 이후 흐른 시간이 그 구간의 duration으로 저장됨)
   ─ 가이드 모드: 이미 기록된 구간이 있을 때 — 누적 시간표대로 안내
     (진동+비프음, 현재/다음 단계 표시)
   ─ 블루투스 저울 연결 시(useScale):
     · "구간 추가" 때 그 순간 저울 무게를 누적 물량(amount)으로 자동 기록
     · 자동 시작(기본 켬): 물이 떨어져 무게가 꾸준히 오르기 시작하면 타이머·곡선 기록 시작
       (utils/scale/pourDetect — 영점 안 맞춰도 됨, 붓기 직전 무게를 기준으로 뺌)
     · 1초마다 "부은 물의 양"(현재 무게 − 기준)을 모아 실시간 그래프로 그리고,
       종료 시 onCurveChange({ device, interval, weights }) 호출
     · 자동 종료 옵션 (각각 따로 켜고 끔, AutoStopOptions):
       ① 목표 물량 도달 시 — 마지막 단계 누적 물량(계획 중 최대값)까지 부으면 바로 종료
       ② 무게가 멈추면 — 그 물량의 95% 이상 부은 뒤 4초 넘게 멈추면 종료 (뜸·푸어 사이 정체 무시)
          무게가 마지막으로 늘어난 시점을 끝으로 보고 시간·곡선을 거기까지로 기록
       ③ 드로다운까지 기록 — 저울에 서버만 올리는 방식. 곡선 = 서버로 떨어진 커피 무게
          → 마지막 단계가 시작된 뒤 6초 넘게 안 떨어지면 종료 (①은 쓸 수 없음: 커피는 부은 물보다 적음)
          → 자동 시작은 서버에 첫 방울이 떨어지는 순간 (느린 방울용 감지값 FIRST_DROPS)
          → 단계 안내는 붓는 시점 기준: "붓기 시작 → 첫 방울" 시간(dropLag)만큼 앞당겨 0초 = 붓기 시작
            dropLag는 드로다운 모드에서 시작 버튼을 직접 누른 추출에서 첫 방울까지 잰 값으로 익히고,
            화면에서 직접 고칠 수도 있음 (기본 8초). 곡선은 그 사이를 0으로 채우고 firstDrop(초) 저장
     · 첫 방울 기록: 드로다운 모드는 저울로 자동, 일반 모드(드리퍼+서버)는 무게로 알 수 없어
       추출 중 "첫 방울" 버튼으로 기록 (타이머 기준 초, 소수 1자리) → 곡선 firstDrop
          → 단계 물량 자동 기록·목표 비교도 끔, 곡선에 setup: "server" 저장
     · 타이머 시작/종료/초기화를 저울 화면 타이머와 맞춰 보냄
   ─ 안내 옵션 (gota.cafe 참고, utils/brewVoice):
     · 음성 안내(brewlog.handdrip.voice): 단계가 바뀔 때 "2단계, 150그램까지" / 목표 직전 "10그램 남았어요"
       / 목표 도달 / 추출 끝을 말해 줌 (브라우저 기본 음성 — 무료)
     · 목표 직전 알림: 저울 연결 + 가이드 모드에서 단계 목표까지 남은 양이 그 단계 물량의 15%
       (3~10g) 이하가 되면 짧은 비프 1번, 도달하면 2번 — 단계마다 한 번씩
     · 남은 양 표시: "목표 150g · 현재 130g · 20g 남음"
     · 3·2·1 카운트다운(brewlog.handdrip.countdown): 시작 버튼을 누르면 3초 세고 시작
       (세는 동안엔 자동 시작 감지를 쉼)
   ─ "AR 카메라로 기록": 같은 타이머를 카메라 화면 위에 겹쳐 녹화 (BrewArCamera)
   ============================================================ */
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useWakeLock } from "../../hooks/useWakeLock";
import {
  useScale, getScaleState, subscribeScale, scaleTimerStart, scaleTimerPause, scaleTimerReset,
} from "../../hooks/useScale";
import ScalePanel from "./ScalePanel";
import AutoStopOptions from "./AutoStopOptions";
import { usePersistedFlag } from "../../hooks/usePersistedFlag";
import ScaleCurveChart from "../feed/ScaleCurveChart";
import { createPourDetector, createStallDetector, FIRST_DROPS } from "../../utils/scale/pourDetect";
import BrewArCamera, { ArCameraButton } from "./BrewArCamera";
import { speak, tone, canSpeak } from "../../utils/brewVoice";
import BrewDock, { DockStatus, DockButton, StopIcon, PlusIcon, DropIcon } from "./BrewDock";

const AUTO_KEY = "brewlog.scale.autoStart";
const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; } };
const LEGACY_STOP_KEY = "brewlog.handdrip.autoStop"; // 예전 단일 토글 — 처음 한 번 기본값으로만 사용
const LAG_KEY = "brewlog.handdrip.firstDropLag";       // 붓기 시작 → 첫 방울 (초)
const LAG_LEARNED_KEY = "brewlog.handdrip.firstDropLagLearned";
const DEFAULT_LAG = 8;
const readLag = () => {
  try {
    const v = parseFloat(localStorage.getItem(LAG_KEY));
    return { s: Number.isFinite(v) && v >= 0 ? v : DEFAULT_LAG, learned: localStorage.getItem(LAG_LEARNED_KEY) === "1" };
  } catch { return { s: DEFAULT_LAG, learned: false }; }
};
const FINAL_RATIO = 0.95; // 마지막 단계 물량의 이만큼 부었으면 "다 부었다"로 봄
const round1 = (g) => Math.round(g * 10) / 10;

function fmt(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function alertStage() {
  tone(880, 0.4);
  if (navigator.vibrate) navigator.vibrate([200, 80, 200]);
}

// 1초 간격 기록의 빈 칸을 직전 값으로 채워 0..n 길이 배열로
function fillGaps(raw, n) {
  const out = [];
  let last = 0;
  for (let i = 0; i <= n; i++) {
    if (raw[i] != null) last = raw[i];
    out.push(last);
  }
  return out;
}

export default function HandDripTimer({ value, pourStages, onChange, onStagesChange, onCurveChange, referenceCurve, referenceLabel, lang, dock, onBrewingChange }) {
  const [phase, setPhase] = useState("idle"); // idle | running | done
  const [elapsed, setElapsed] = useState(0);
  const [autoStart, setAutoStartState] = useState(readAuto); // 물이 떨어지면 자동 시작
  const [stopAtTarget, setStopAtTarget] = usePersistedFlag("brewlog.handdrip.stopTarget", false, null);
  const [stopOnStall, setStopOnStall]   = usePersistedFlag("brewlog.handdrip.stopStall", true, LEGACY_STOP_KEY);
  const [drawdownPref, setDrawdown]     = usePersistedFlag("brewlog.handdrip.drawdown", false, null);
  const [voiceOn, setVoiceOn]           = usePersistedFlag("brewlog.handdrip.voice", false, null);
  const [countdownOn, setCountdownOn]   = usePersistedFlag("brewlog.handdrip.countdown", false, null);
  const [count, setCount] = useState(null); // 3·2·1 카운트다운 중인 숫자
  const countRef = useRef(null);
  const alertRef = useRef({ idx: -1 });     // 단계별 목표 직전·도달 알림 상태
  const [lockedDrawdown, setLockedDrawdown] = useState(false); // 추출 중엔 시작 때 설정으로 고정
  const [stopReason, setStopReason] = useState(null);        // "target" | "stall" | null(직접 종료)
  const [dropLag, setDropLagState] = useState(readLag);      // { s: 초, learned: 지난 추출에서 잰 값인지 }
  const [lagMsg, setLagMsg] = useState("");                  // 방금 익힌 값 안내
  const firstDropRef = useRef(null);                         // 이번 추출의 첫 방울 시점(초)
  const [firstDrop, setFirstDrop] = useState(null);          // 화면 표시용 사본
  const setDropLag = (sec, learned) => {
    const v = Math.max(0, Math.min(60, Math.round(sec)));
    setDropLagState({ s: v, learned });
    try {
      localStorage.setItem(LAG_KEY, String(v));
      localStorage.setItem(LAG_LEARNED_KEY, learned ? "1" : "0");
    } catch { /* 저장소 막힘 */ }
  };
  const stopRef = useRef(null);
  const baselineRef = useRef(0);             // 붓기 시작 때 무게 (곡선·목표는 이 값을 뺀 "부은 물")
  const [baseline, setBaseline] = useState(0); // 화면 표시용 사본
  const [arOpen, setArOpen] = useState(false);
  const [guided, setGuided] = useState(false); // 시작할 때 이미 계획된 구간이 있었는지 (AR 화면 문구용)
  const curveRef = useRef([]);               // 1초 간격 무게 기록 (index = 경과 초)
  const [liveWeights, setLiveWeights] = useState([]); // 실시간 그래프용 (빈 칸은 직전 값으로 채움)
  const scale = useScale();
  const scaleOn = scale.status === "connected";
  const drawdown = phase === "idle" ? drawdownPref : lockedDrawdown; // 서버만 올려 드로다운까지 기록
  const armed = autoStart && scaleOn && phase === "idle" && count == null; // 붓기(드로다운 모드는 첫 방울) 감지 대기 중
  const netGrams = scaleOn && scale.grams != null ? scale.grams - (phase === "running" ? baseline : 0) : null;
  const setAutoStart = (v) => {
    setAutoStartState(v);
    try { localStorage.setItem(AUTO_KEY, v ? "1" : "0"); } catch { /* 저장소 막힘 */ }
  };
  const intervalRef = useRef(null);
  const firedRef = useRef(new Set());
  const lastLapRef = useRef(0); // 마지막 "구간 기록" 시점 (기록 모드에서 duration 계산용)

  useWakeLock(phase === "running");
  // 추출 중엔 RecipeModal 하단 바(취소/저장)를 숨기고 조작 버튼을 그 자리에 (BrewDock)
  useEffect(() => { onBrewingChange?.(phase === "running"); }, [phase, onBrewingChange]);
  useEffect(() => () => onBrewingChange?.(false), [onBrewingChange]);

  // 배열 순서대로 누적(cumulative) 시작/종료 시점 계산 — duration 모델
  // 시간이 비어있는(0) "빈 단계"는 누적 계산 전에 제외 — 안 그러면 그 순간 즉시 "현재 단계"로
  // 판정되면서 다음(사실상 마지막) 단계로 순식간에 넘어가버리는 버그가 생김
  const plan = useMemo(() => {
    let cum = 0;
    return (pourStages || [])
      .filter(s => (parseInt(s.time) || 0) > 0)
      .map((s, idx) => {
        const dur = parseInt(s.time) || 0;
        const start = cum;
        cum += dur;
        return { ...s, _idx: idx, dur, start, end: cum };
      });
  }, [pourStages]);
  const isGuideMode = plan.length > 0;
  const totalPlanned = plan.length ? plan[plan.length - 1].end : 0;
  // 계획된 마지막(가장 큰) 누적 물량 — 가이드 모드에서만
  const plannedFinal = isGuideMode ? Math.max(0, ...plan.map((st) => parseInt(st.amount) || 0)) : 0;
  const [finalTarget, setFinalTarget] = useState(0); // 시작 시점에 고정 (도중 "구간 추가"로 안 바뀌게)
  const plannedLastStart = isGuideMode ? plan[plan.length - 1].start : 0;
  const lastStartRef = useRef(0);   // 마지막 단계 시작 시점(초) — 드로다운 모드 종료 판단용
  const startAtRef = useRef(0);     // 타이머 0초의 실제 시각(ms)

  const clearTimer = useCallback(() => {
    clearInterval(intervalRef.current);
    intervalRef.current = null;
  }, []);
  useEffect(() => () => clearTimer(), [clearTimer]);

  // pour: 자동 감지 결과 { baseline, startedAt } — 없으면(시작 버튼) 지금 무게를 기준으로
  const start = useCallback((pour) => {
    clearTimer();
    const sc = getScaleState();
    const on = sc.status === "connected" && sc.grams != null;
    const auto = pour && typeof pour.baseline === "number";
    baselineRef.current = auto ? pour.baseline : on ? sc.grams : 0;
    setBaseline(baselineRef.current);
    // 감지가 확정되기까지 걸린 시간만큼 앞당겨 시작 (실제로 물이 떨어진 순간 = 0초)
    // 첫 방울은 느려서 확정까지 오래 걸릴 수 있음 → 드로다운 모드는 더 많이 앞당김
    const maxBack = drawdownPref ? 15 : 5;
    const back = auto ? Math.max(0, Math.min(maxBack, Math.round((Date.now() - pour.startedAt) / 1000))) : 0;
    // 드로다운 모드 자동 시작: 첫 방울 감지 → 붓기 시작은 그보다 dropLag초 전 → 0초 = 붓기 시작
    const lag = auto && drawdownPref ? dropLag.s : 0;
    const offset = back + lag;
    firstDropRef.current = auto && drawdownPref ? lag : null;
    setFirstDrop(firstDropRef.current);
    setLagMsg("");
    setPhase("running");
    setElapsed(offset);
    setGuided(isGuideMode);
    setFinalTarget(plannedFinal);
    setLockedDrawdown(drawdownPref);
    lastStartRef.current = plannedLastStart;
    startAtRef.current = Date.now() - offset * 1000;
    setStopReason(null);
    lastLapRef.current = 0;
    firedRef.current = new Set();
    curveRef.current = on ? [0] : [];
    if (on && lag > 0) curveRef.current[lag] = 0; // 첫 방울 전까지는 서버에 커피 없음
    if (on && offset > 0) curveRef.current[offset] = Math.max(0, round1(sc.grams - baselineRef.current));
    setLiveWeights(on ? fillGaps(curveRef.current, offset) : []);
    if (sc.status === "connected") scaleTimerStart();
    intervalRef.current = setInterval(() => setElapsed(p => p + 1), 1000);
  }, [clearTimer, isGuideMode, plannedFinal, plannedLastStart, drawdownPref, dropLag.s]);

  // 드로다운 모드 + 시작 버튼으로 시작: 첫 방울이 언제 떨어지는지 재서 dropLag로 익힘
  useEffect(() => {
    if (phase !== "running" || !lockedDrawdown || !scaleOn || firstDropRef.current != null) return;
    const detect = createPourDetector(FIRST_DROPS);
    let lastAt = 0;
    let fired = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (fired || sc.status !== "connected" || sc.updatedAt === lastAt) return;
      lastAt = sc.updatedAt;
      const drop = detect(sc.grams, sc.updatedAt);
      if (!drop) return;
      fired = true;
      const sec = (drop.startedAt - startAtRef.current) / 1000;
      firstDropRef.current = Math.max(0, Math.round(sec * 10) / 10);
      setFirstDrop(firstDropRef.current);
      if (sec >= 1 && sec <= 60) {
        setDropLag(sec, true);
        setLagMsg(lang === "en"
          ? `First drop after ${Math.round(sec)}s — next auto-start will use this`
          : `첫 방울까지 ${Math.round(sec)}초 — 다음 자동 시작 때 이 값으로 맞춰요`);
      }
    });
  }, [phase, lockedDrawdown, scaleOn, lang]);

  // 저울 연결 중이면 1초마다 무게 기록
  useEffect(() => {
    if (phase !== "running" || elapsed === 0) return;
    const sc = getScaleState();
    if (sc.status !== "connected" || sc.grams == null) return;
    curveRef.current[elapsed] = Math.max(0, round1(sc.grams - baselineRef.current));
    setLiveWeights(fillGaps(curveRef.current, elapsed));
  }, [elapsed, phase]);

  // 자동 종료 — 저울 무게 알림을 직접 구독 (옵션은 위 BREWLOG NOTE 참고)
  useEffect(() => {
    if (phase !== "running" || !scaleOn) return;
    const useTarget = stopAtTarget && !lockedDrawdown && finalTarget > 0;
    let stall = null;
    if (stopOnStall && lockedDrawdown) {
      // 서버 무게: 마지막 단계가 시작된 뒤에만 판단 (계획이 없으면 40g 넘게 나온 뒤, 더 길게 확인)
      const planned = finalTarget > 0;
      stall = createStallDetector({
        minGrams: planned ? finalTarget * 0.5 : 40,
        ready: planned ? () => (Date.now() - startAtRef.current) / 1000 >= lastStartRef.current : null,
        windowMs: planned ? 6000 : 8000, range: 0.4,
      });
    } else if (stopOnStall && finalTarget > 0) {
      stall = createStallDetector({ minGrams: finalTarget * FINAL_RATIO });
    }
    if (!useTarget && !stall) return;
    let lastAt = 0;
    let done = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (done || sc.status !== "connected" || sc.grams == null || sc.updatedAt === lastAt) return;
      lastAt = sc.updatedAt;
      const net = sc.grams - baselineRef.current;
      if (useTarget && net >= finalTarget) {
        done = true; alertStage(); stopRef.current?.({ reason: "target" }); return;
      }
      const r = stall?.(net, sc.updatedAt);
      if (r) { done = true; alertStage(); stopRef.current?.({ reason: lockedDrawdown ? "drawdown" : "stall", endedAt: r.endedAt }); }
    });
  }, [phase, scaleOn, stopAtTarget, stopOnStall, lockedDrawdown, finalTarget]);

  // 자동 시작 — 물이 떨어져 무게가 꾸준히 오르기 시작하면 타이머·곡선 기록 시작
  useEffect(() => {
    if (!armed) return;
    const detect = createPourDetector(drawdown ? FIRST_DROPS : undefined);
    let lastAt = 0;
    let fired = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (fired || sc.status !== "connected" || sc.updatedAt === lastAt) return; // 무게 알림만 (배터리 등 제외)
      lastAt = sc.updatedAt;
      const pour = detect(sc.grams, sc.updatedAt);
      if (pour) { fired = true; start(pour); }
    });
  }, [armed, start, drawdown]);

  // 가이드 모드 — 새 구간 시작 시점(start)에 도달하면 알림 (0번째는 시작 버튼으로 이미 인지했으니 스킵)
  useEffect(() => {
    if (phase !== "running" || !isGuideMode) return;
    plan.forEach((s, i) => {
      if (s.dur <= 0) return;
      if (elapsed >= s.start && !firedRef.current.has(i)) {
        firedRef.current.add(i);
        if (i > 0) alertStage();
        if (voiceOn) {
          const en = lang === "en";
          const name = s.label || (en ? `Stage ${i + 1}` : `${i + 1}단계`);
          const amt = parseInt(s.amount) || 0;
          speak(amt > 0 ? (en ? `${name}. Pour to ${amt} grams` : `${name}. ${amt}그램까지`) : name, lang);
        }
      }
    });
  }, [elapsed, phase, isGuideMode, plan, voiceOn, lang]);

  // 구간 기록 — 직전 기록 이후 흐른 시간을 이번 구간의 duration으로 저장
  // 일반 모드: 서버에 첫 방울이 떨어지는 걸 보고 누름
  const markDrop = useCallback(() => {
    const sec = Math.max(0, Math.round((Date.now() - startAtRef.current) / 100) / 10);
    firstDropRef.current = sec;
    setFirstDrop(sec);
  }, []);
  const clearDrop = useCallback(() => {
    firstDropRef.current = null;
    setFirstDrop(null);
  }, []);

  const lap = useCallback(() => {
    const dur = Math.max(0, elapsed - lastLapRef.current);
    lastLapRef.current = elapsed;
    const stages = pourStages || [];
    const sc = getScaleState();
    // 드로다운 모드는 서버 무게라 부은 물량이 아님 → 자동 기록 안 함
    const amount = !lockedDrawdown && sc.status === "connected" && sc.grams != null ? String(Math.max(0, Math.round(sc.grams - baselineRef.current))) : "";
    onStagesChange([...stages, { time: String(dur), amount, label: "", desc: "" }]);
  }, [elapsed, pourStages, onStagesChange, lockedDrawdown]);

  // opts: 자동 종료면 { reason, endedAt } — 버튼이면 클릭 이벤트가 들어오므로 무시
  const stop = useCallback((opts) => {
    clearTimer();
    const auto = opts && typeof opts.reason === "string" ? opts : null;
    setStopReason(auto?.reason || null);
    // 멈춘 걸 확인하느라 기다린 시간은 빼고, 무게가 마지막으로 늘어난 시점까지를 기록
    const lag = auto?.endedAt ? Math.round((Date.now() - auto.endedAt) / 1000) : 0;
    const end = Math.max(1, elapsed - lag);
    setElapsed(end);
    setPhase("done");
    onChange(String(end));
    if (getScaleState().status === "connected") scaleTimerPause();
    // 무게 기록이 있으면 곡선으로 저장 (빈 칸은 직전 값으로 채움)
    const raw = curveRef.current;
    if (raw.some((w) => w != null) && raw.length > 1) {
      const weights = fillGaps(raw, end);
      setLiveWeights(weights);
      onCurveChange?.({
        device: getScaleState().deviceName || getScaleState().brand || "scale", interval: 1, weights,
        ...(lockedDrawdown ? { setup: "server" } : {}),
        ...(firstDropRef.current != null ? { firstDrop: firstDropRef.current } : {}),
      });
    }
  }, [clearTimer, elapsed, onChange, onCurveChange, lockedDrawdown]);
  useEffect(() => { stopRef.current = stop; }, [stop]);

  const reset = useCallback(() => {
    clearTimer();
    setLagMsg("");
    firstDropRef.current = null;
    setFirstDrop(null);
    setPhase("idle");
    setElapsed(0);
    baselineRef.current = 0;
    setBaseline(0);
    setStopReason(null);
    lastLapRef.current = 0;
    firedRef.current = new Set();
    curveRef.current = [];
    setLiveWeights([]);
    if (getScaleState().status === "connected") scaleTimerReset();
  }, [clearTimer]);

  const currentStageIdx = isGuideMode
    ? plan.reduce((acc, s, i) => (elapsed >= s.start ? i : acc), -1)
    : -1;
  const nextStage = isGuideMode ? plan[currentStageIdx + 1] : null;

  const currentTarget = isGuideMode && currentStageIdx >= 0 ? parseInt(plan[currentStageIdx].amount) || 0 : 0;
  // 이번 단계에서 새로 부을 양 (직전 단계 목표와의 차이) → 목표 직전 알림 기준
  const prevTarget = currentStageIdx > 0 ? Math.max(0, ...plan.slice(0, currentStageIdx).map((st) => parseInt(st.amount) || 0)) : 0;
  const nearGap = Math.max(3, Math.min(10, Math.round((currentTarget - prevTarget) * 0.15)));
  const remaining = netGrams != null && currentTarget > 0 ? Math.round(currentTarget - netGrams) : null;

  // 목표 직전·도달 알림 (단계마다 한 번씩) — 단계 시작 때 이미 넘겨 있으면 울리지 않음
  useEffect(() => {
    if (phase !== "running" || !guided || drawdown || remaining == null) { alertRef.current = { idx: -1 }; return; }
    let a = alertRef.current;
    if (a.idx !== currentStageIdx) a = alertRef.current = { idx: currentStageIdx, below: false, near: false, reached: false };
    if (remaining > nearGap) { a.below = true; return; }
    if (!a.below) return;
    if (remaining > 0 && !a.near) {
      a.near = true;
      tone(1175, 0.15);
      if (voiceOn) speak(lang === "en" ? `${remaining} grams left` : `${remaining}그램 남았어요`, lang);
    } else if (remaining <= 0 && !a.reached) {
      a.near = a.reached = true;
      tone(1320, 0.12); setTimeout(() => tone(1320, 0.12), 180);
      if (voiceOn) speak(lang === "en" ? "Target reached" : "목표 도달", lang);
    }
  }, [phase, guided, drawdown, remaining, currentStageIdx, nearGap, voiceOn, lang]);

  // 추출이 끝나면 음성으로 알림
  useEffect(() => {
    if (phase === "done" && voiceOn) speak(lang === "en" ? "Brew finished" : "추출 끝", lang);
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps -- 끝난 순간에만

  // 3·2·1 카운트다운 후 시작 (시작 버튼)
  useEffect(() => () => clearTimeout(countRef.current), []);
  const startManual = useCallback(() => {
    if (!countdownOn) { start(); return; }
    if (count != null) return;
    let n = 3;
    const tick = () => {
      if (n === 0) { setCount(null); tone(1320, 0.5); start(); return; }
      setCount(n);
      tone(660, 0.15);
      n -= 1;
      countRef.current = setTimeout(tick, 1000);
    };
    tick();
  }, [countdownOn, count, start]);

  // ── AR 카메라에 넘길 표시값 / 버튼 ────────────────────────────
  const en = lang === "en";
  const stageName = (i) => plan[i]?.label || (en ? `Stage ${i + 1}` : `${i + 1}단계`);
  const arHud = () => {
    const grams = netGrams;
    const base = {
      running: phase === "running", time: fmt(elapsed), color: "#e67e22",
      grams, flow: scale.flow, progress: null, marker: "", next: "", label: "",
      hint: armed ? (en ? "Start pouring — the timer and graph start themselves" : "물을 부으면 타이머와 그래프가 자동으로 시작돼요") : "",
    };
    if (phase === "idle") return { ...base, label: en ? "Ready" : "준비", next: isGuideMode ? `${en ? "First: " : "첫 단계: "}${stageName(0)}` : "" };
    if (phase === "done") return { ...base, color: "#2ecc71", label: en ? "Done" : "완료" };
    if (!guided) {
      const n = (pourStages || []).length + 1;
      return { ...base, label: en ? `Recording stage ${n}` : `${n}단계 기록 중` };
    }
    if (elapsed >= totalPlanned) return { ...base, color: "#2ecc71", progress: 1, label: en ? "Plan finished" : "계획한 단계 끝" };
    const cur = plan[currentStageIdx];
    const byWeight = grams != null && currentTarget > 0;
    const left = cur.end - elapsed;
    return {
      ...base,
      label: stageName(currentStageIdx),
      progress: byWeight ? grams / currentTarget : (elapsed - cur.start) / cur.dur,
      marker: byWeight ? `${Math.round(grams)} / ${currentTarget}g` : currentTarget > 0 ? `${en ? "to" : "목표"} ${currentTarget}g` : `${left}${en ? "s" : "초"}`,
      next: nextStage ? `${en ? "Next: " : "다음: "}${stageName(currentStageIdx + 1)} · ${left}${en ? "s" : "초 뒤"}` : "",
    };
  };
  const arActions = () => {
    if (phase === "running") return [
      ...(scaleOn && !drawdown && firstDrop == null ? [{ label: en ? "First drop" : "첫 방울", onClick: markDrop, color: "#21618c" }] : []),
      { label: en ? "Add Stage" : "구간 추가", onClick: lap, color: "#b9560f" },
      { label: en ? "Stop" : "종료", onClick: stop },
    ];
    if (phase === "done") return [{ label: en ? "Reset" : "초기화", onClick: reset }];
    return [{ label: en ? "Start" : "시작", onClick: startManual, color: "#1e8449" }];
  };

  return (
    <div className="timer-box">
      <style>{`
        @keyframes handdripPulse {
          0%, 100% { filter: brightness(1); opacity: 1; }
          50% { filter: brightness(1.25); opacity: 0.55; }
        }
      `}</style>
      {arOpen && (
        <BrewArCamera hud={arHud()} actions={arActions()} onRetake={reset} onClose={() => setArOpen(false)} lang={lang} />
      )}
      <ScalePanel lang={lang} offset={phase === "running" ? baseline : null} />
      {scaleOn && (phase !== "idle" || referenceCurve) && (
        <ScaleCurveChart
          curve={{
            interval: 1, weights: phase === "idle" ? [] : liveWeights,
            ...(phase !== "idle" && drawdown ? { setup: "server" } : {}),
            ...(phase !== "idle" && firstDrop != null ? { firstDrop } : {}),
          }}
          compare={referenceCurve || null}
          live={phase === "running"}
          minDuration={totalPlanned || 0}
          target={drawdown ? 0 : phase === "idle" ? plannedFinal : finalTarget}
          stageEnds={plan.map((st) => st.end)}
          title={phase === "running" ? (en ? "Live pour curve" : "실시간 추출 곡선") : undefined}
          labels={{ compare: referenceLabel }}
          lang={lang}
        />
      )}
      {isGuideMode && (
        <div style={{ fontSize: "0.62rem", fontWeight: 700, color: "var(--latte)", textAlign: "center", marginBottom: "6px", letterSpacing: "0.04em", textTransform: "uppercase" }}>
          {lang === "en"
            ? `Guide Mode · ${plan.length} stages · Total ${fmt(totalPlanned)}`
            : `가이드 모드 · 단계 ${plan.length}개 · 총 ${fmt(totalPlanned)}`}
        </div>
      )}

      <div style={{ textAlign: "center", marginBottom: "8px" }}>
        {phase === "idle" && (
          <div aria-live="assertive" style={{ fontSize: count != null ? "3rem" : "2rem", fontFamily: "'DM Sans', sans-serif", fontWeight: 700, color: count != null ? "var(--latte)" : "var(--steam)" }}>
            {count != null ? count : "00"}
          </div>
        )}
        {phase !== "idle" && (
          <div className={`timer-display ${phase === "running" ? "running" : ""}`}
            style={{ color: phase === "running" ? "#27ae60" : "var(--espresso)" }}>
            {fmt(elapsed)}
          </div>
        )}

        {isGuideMode && phase === "running" && (
          <div style={{ marginTop: "4px" }}>
            {currentStageIdx >= 0 && (
              <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#27ae60", fontFamily: "'DM Sans',sans-serif" }}>
                {lang === "en" ? "Now: " : "진행 중: "}{plan[currentStageIdx].label || (lang === "en" ? `Stage ${currentStageIdx + 1}` : `${currentStageIdx + 1}단계`)}
              </div>
            )}
            {netGrams != null && currentTarget > 0 && !drawdown && (
              <div style={{ fontSize: "0.72rem", fontWeight: 600, color: netGrams >= currentTarget ? "#27ae60" : "#2980b9", fontFamily: "'DM Sans',sans-serif", marginTop: "2px" }}>
                {lang === "en" ? "Target" : "목표"} {currentTarget}g · {lang === "en" ? "now" : "현재"} {Math.round(netGrams)}g
                {remaining > 0
                  ? <b style={{ color: remaining <= nearGap ? "#d35400" : undefined }}> · {remaining}g {lang === "en" ? "to go" : "남음"}</b>
                  : (lang === "en" ? " ✓" : " ✓ 도달")}
              </div>
            )}
            {nextStage && (
              <div style={{ fontSize: "0.68rem", color: "var(--muted)", fontFamily: "'DM Sans',sans-serif", marginTop: "2px" }}>
                {lang === "en" ? "Next: " : "다음: "}{nextStage.label || (lang === "en" ? `Stage ${plan.indexOf(nextStage)+1}` : `${plan.indexOf(nextStage)+1}단계`)} · {Math.max(0, nextStage.start - elapsed)}{lang==="en"?"s":"초"} {lang==="en"?"left":"뒤"}
              </div>
            )}
            {!nextStage && currentStageIdx === plan.length - 1 && (
              <div style={{ fontSize: "0.68rem", color: "var(--muted)", fontFamily: "'DM Sans',sans-serif", marginTop: "2px" }}>
                {lang === "en" ? "Last stage — finish when ready" : "마지막 단계예요 — 준비되면 종료하세요"}
              </div>
            )}
          </div>
        )}

        {scaleOn && phase !== "idle" && (
          <div style={{ marginTop: "4px", fontFamily: "'DM Sans', sans-serif", fontSize: "0.68rem", fontWeight: 600 }}>
            {firstDrop != null ? (
              <span style={{ color: "#2980b9" }}>
                {en ? `First drop at ${firstDrop}s` : `첫 방울 ${firstDrop}초`}
                {phase === "running" && !drawdown && (
                  <button type="button" onClick={clearDrop}
                    style={{ marginLeft: "6px", background: "none", border: "none", color: "var(--muted)", fontSize: "0.62rem", textDecoration: "underline", cursor: "pointer" }}>
                    {en ? "undo" : "취소"}
                  </button>
                )}
              </span>
            ) : phase === "running" && drawdown ? (
              <span style={{ color: "var(--muted)" }}>{en ? "Waiting for the first drop…" : "첫 방울 기다리는 중…"}</span>
            ) : phase === "running" ? (
              <span style={{ color: "var(--muted)", fontWeight: 500 }}>
                {en ? "Tap \"First drop\" below when it falls" : "첫 방울이 떨어지면 아래 '첫 방울'을 누르세요"}
              </span>
            ) : null}
          </div>
        )}

        {(pourStages || []).length > 0 && !isGuideMode && (
          <div style={{ fontSize: "0.65rem", color: "var(--muted)", marginTop: "4px", fontFamily: "'DM Sans', sans-serif" }}>
            {lang === "en" ? `${pourStages.length} stage(s) recorded` : `구간 ${pourStages.length}개 기록됨`}
          </div>
        )}
      </div>

      {isGuideMode && phase !== "idle" && totalPlanned > 0 && (
        <div style={{ marginBottom: "12px", width: "100%" }}>
          {/* 진행 바 + 현재 위치 마커 */}
          <div style={{ position: "relative", marginBottom: "6px" }}>
            <div style={{ display: "flex", width: "100%", height: "34px", borderRadius: "6px", overflow: "hidden", background: "var(--steam)" }}>
              {plan.map((s, i) => {
                const isPast = elapsed >= s.end;
                const isCurrent = currentStageIdx === i;
                return (
                  <div key={i} style={{
                    width: `${(s.dur / totalPlanned) * 100}%`,
                    background: isPast ? "#27ae60" : isCurrent ? "#e67e22" : "var(--steam)",
                    borderRight: i < plan.length - 1 ? "2px solid var(--foam)" : "none",
                    display: "flex", alignItems: "center", justifyContent: "center",
                    transition: "background 0.3s",
                    animation: isCurrent ? "handdripPulse 1.2s ease-in-out infinite" : "none",
                    position: "relative",
                  }}>
                    <span style={{ fontSize: "0.8rem", fontWeight: 700, color: (isPast || isCurrent) ? "#fff" : "var(--muted)" }}>
                      {i + 1}
                    </span>
                  </div>
                );
              })}
            </div>
            {/* 현재 위치 재생헤드 마커 */}
            {phase === "running" && (
              <div style={{
                position: "absolute", top: "-4px",
                left: `${Math.min(100, (elapsed / totalPlanned) * 100)}%`,
                transform: "translateX(-50%)",
                width: 0, height: 0,
                borderLeft: "5px solid transparent", borderRight: "5px solid transparent",
                borderTop: "6px solid var(--espresso)",
                transition: "left 1s linear",
              }}/>
            )}
          </div>

          {/* 단계별 이름 라벨 (바 아래, 각 구간 폭에 맞춰 정렬) */}
          <div style={{ display: "flex", width: "100%" }}>
            {plan.map((s, i) => {
              const isCurrent = currentStageIdx === i;
              const isPast = elapsed >= s.end;
              return (
                <div key={i} style={{ width: `${(s.dur / totalPlanned) * 100}%`, textAlign: "center", overflow: "hidden" }}>
                  <span style={{
                    fontSize: "0.6rem", fontFamily: "'DM Sans',sans-serif", whiteSpace: "nowrap",
                    color: isCurrent ? "#e67e22" : isPast ? "#27ae60" : "var(--muted)",
                    fontWeight: isCurrent ? 700 : 400,
                  }}>
                    {s.label || `${i+1}${lang==="en"?"":"단계"}`}
                  </span>
                </div>
              );
            })}
          </div>

        </div>
      )}

      {phase === "idle" && scaleOn && (
        <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif" }}>
          {autoStart ? (
            <>
              <div style={{ fontSize: "0.76rem", color: "#2980b9", fontWeight: 600 }}>
                <span style={{ display: "inline-block", width: "7px", height: "7px", borderRadius: "50%", background: "#2980b9", marginRight: "6px", animation: "handdripPulse 1.2s ease-in-out infinite" }} />
                {drawdown
                  ? (en ? "The timer and graph start when the first drop hits the server" : "서버에 첫 방울이 떨어지면 타이머와 그래프가 자동으로 시작돼요")
                  : (en ? "Pour when ready — the timer and graph start on their own" : "물을 부으면 타이머와 그래프가 자동으로 시작돼요")}
              </div>
              <button type="button" onClick={() => setAutoStart(false)}
                style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "0.62rem", textDecoration: "underline", cursor: "pointer", marginTop: "2px" }}>
                {en ? "Turn off auto-start" : "자동 시작 끄기"}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setAutoStart(true)}
              style={{ background: "none", border: "none", color: "#2980b9", fontSize: "0.7rem", textDecoration: "underline", cursor: "pointer" }}>
              {drawdown
                ? (en ? "Turn on auto-start at the first drop" : "첫 방울이 떨어지면 자동 시작 켜기")
                : (en ? "Turn on auto-start when water starts falling" : "물이 떨어지면 자동 시작 켜기")}
            </button>
          )}
        </div>
      )}

      {scaleOn && phase !== "done" && (() => {
        const goal = phase === "running" ? finalTarget : plannedFinal;
        return (
          <AutoStopOptions
            title={en ? "AUTO-STOP" : "자동 종료"}
            options={[
              {
                key: "target", on: stopAtTarget, onToggle: setStopAtTarget, disabled: goal <= 0 || drawdown,
                label: drawdown
                  ? (en ? "At target (n/a in drawdown)" : "목표 도달 시 (드로다운 모드에선 안 씀)")
                  : goal > 0
                  ? (en ? `At ${goal}g poured` : `${goal}g 다 부으면`)
                  : (en ? "At target (needs stage amounts)" : "목표 도달 시 (단계 물량 필요)"),
              },
              {
                key: "stall", on: stopOnStall, onToggle: setStopOnStall, disabled: !drawdown && goal <= 0,
                label: drawdown
                  ? (en ? "When drips stop" : "커피가 다 떨어지면")
                  : (en ? "When the weight stops" : "다 붓고 무게가 멈추면"),
              },
              {
                key: "drawdown", on: drawdownPref, onToggle: setDrawdown, disabled: phase === "running",
                label: en ? "Record drawdown (server only on scale)" : "드로다운까지 기록 (서버만 올림)",
              },
            ]}
            note={drawdown
              ? (en
                  ? (autoStart
                      ? `Put only the server on the scale. At the first drop the timer jumps back ${dropLag.s}s, so stage cues follow your pouring.`
                      : "Put only the server on the scale. Tap Start when you begin pouring — the time to the first drop is measured for next time.")
                  : (autoStart
                      ? `저울에 서버만 올려 두세요. 첫 방울이 떨어지면 ${dropLag.s}초 앞당겨 시작해서, 단계 안내가 붓는 시점에 맞춰져요.`
                      : "저울에 서버만 올려 두세요. 붓기 시작할 때 시작을 누르면, 첫 방울까지 걸린 시간을 재서 다음에 써요."))
              : null}
          />
        );
      })()}
      {scaleOn && drawdown && phase === "idle" && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "6px", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif", fontSize: "0.68rem", color: "var(--muted)" }}>
          <label htmlFor="drop-lag">{en ? "Pour → first drop" : "붓기 시작 → 첫 방울"}</label>
          <input id="drop-lag" type="number" inputMode="numeric" min="0" max="60" value={dropLag.s}
            onChange={(e) => setDropLag(Number(e.target.value) || 0, false)}
            style={{ width: "52px", padding: "4px 6px", border: "1px solid var(--steam)", borderRadius: "6px", background: "var(--cream)", color: "var(--espresso)", fontFamily: "'DM Sans',sans-serif", fontSize: "0.78rem", textAlign: "center" }} />
          <span>{en ? "s" : "초"}</span>
          <span style={{ fontSize: "0.6rem" }}>
            {dropLag.learned ? (en ? "(measured last time)" : "(지난 추출에서 잰 값)") : (en ? "(set manually)" : "(직접 입력·기본값)")}
          </span>
        </div>
      )}
      {phase !== "done" && (
        <AutoStopOptions
          title={en ? "GUIDANCE" : "안내"}
          options={[
            {
              key: "voice", on: voiceOn, onToggle: setVoiceOn, disabled: !canSpeak,
              label: canSpeak ? (en ? "Voice guide" : "음성 안내") : (en ? "Voice guide (not supported)" : "음성 안내 (이 브라우저 미지원)"),
            },
            {
              key: "countdown", on: countdownOn, onToggle: setCountdownOn, disabled: phase === "running",
              label: en ? "3·2·1 countdown" : "3·2·1 카운트다운",
            },
          ]}
        />
      )}
      {lagMsg && (
        <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif", fontSize: "0.66rem", color: "#2980b9" }}>{lagMsg}</div>
      )}
      {phase === "done" && stopReason && (
        <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif", fontSize: "0.68rem", color: "var(--muted)" }}>
          {{
            target: en ? "Reached the final amount — stopped automatically" : "마지막 물량까지 부어 자동으로 종료했어요",
            stall: en ? "All water poured and the weight stopped — stopped automatically" : "마지막 물량까지 붓고 무게가 멈춰 자동으로 종료했어요",
            drawdown: en ? "Drawdown finished — stopped automatically" : "드로다운이 끝나 자동으로 종료했어요",
          }[stopReason]}
        </div>
      )}

      {phase === "done" && dock && (
        <div style={{ width: "100%", textAlign: "center", padding: "8px 10px", borderRadius: "10px", background: "#eaf7ef", color: "#1e8449", fontFamily: "'DM Sans',sans-serif", fontSize: "0.72rem", fontWeight: 600 }}>
          {en ? "Brew recorded — check the values and tap Save below" : "추출 기록 완료 — 값을 확인하고 아래 '기록 저장'을 누르세요"}
        </div>
      )}
      <div className="timer-btns">
        {phase === "idle" && (
          <button type="button" className="timer-start" onClick={startManual} disabled={count != null} style={{ background: "#27ae60" }}>
            {isGuideMode ? (lang === "en" ? "Start Guided Brew" : "가이드 시작") : (lang === "en" ? "Start" : "시작")}
          </button>
        )}
        {phase === "running" && (
          <BrewDock dock={dock}>
            <DockStatus lang={lang} time={fmt(elapsed)} grams={netGrams} flow={scaleOn ? scale.flow || 0 : null}
              label={guided && currentStageIdx >= 0 ? stageName(currentStageIdx) : undefined} />
            <div style={{ display: "flex", gap: "8px" }}>
              {scaleOn && !drawdown && firstDrop == null && (
                <DockButton kind="drop" onClick={markDrop} icon={<DropIcon />}>{en ? "Drop" : "첫 방울"}</DockButton>
              )}
              <DockButton kind="stage" onClick={lap} icon={<PlusIcon />}>{en ? "Stage" : "구간 추가"}</DockButton>
              <DockButton kind="stop" onClick={stop} icon={<StopIcon />}>{en ? "Stop" : "종료"}</DockButton>
            </div>
          </BrewDock>
        )}
        {phase === "done" && (
          <button type="button" className="timer-reset" onClick={reset}>
            {lang === "en" ? "Reset" : "초기화"}
          </button>
        )}
      </div>
      <ArCameraButton onClick={() => setArOpen(true)} lang={lang} />
    </div>
  );
}
