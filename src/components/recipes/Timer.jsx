/* ============================================================
   BREWLOG NOTE — src/components/recipes/Timer.jsx
   인퓨전 → 추출 → 완료 3단계 타이머
   ─ setInterval을 이 컴포넌트 내부에만 격리
   ─ 1초 tick이 부모 RecipeModal을 재렌더하지 않음
   ─ 완료 시 onChange(총초), onInfusionChange(인퓨전초) 호출
   ─ 수동 입력 필드(인퓨전 / 추출 / 총시간)와 병행 사용 가능
   ─ 자동 전환: 시작할 때 "인퓨전 (초)" 칸의 값을 예정 시간으로 잡고, 그 시간이 되면
     비프와 함께 추출로 자동 전환 (중간에 "추출 시작"을 누르면 바로 전환, 0초면 바로 추출)
   ─ 블루투스 저울 연결 시(useScale):
     · 인퓨전 시작 = 저울 영점 + 저울 타이머 시작
     · 진행 중 실시간 추출량(g)·비율(1:x)·목표 추출량 도달 알림
     · 종료 시 onYieldChange(추출량) — 남은 방울을 위해 3초 뒤 한 번 더 갱신
     · 자동 종료(각각 따로 켜고 끔, 기본 켬): 추출 중 ① 목표 추출량에 도달하거나 ② 무게가 4초 넘게
       멈추면(utils/scale/pourDetect의 createStallDetector) 종료. ②는 무게가 마지막으로 늘어난
       시점을 추출 끝으로 보고 시간·곡선을 거기까지로 기록
     · 첫 방울: 시작(영점) 뒤 0.3g을 넘고 1g까지 이어지면 확정 → 0.3g을 처음 넘은 시점(타이머 기준 초)
       진동으로 잠깐 튄 값은 0.2g 아래로 돌아오면 버림. 곡선에 firstDrop 저장, 그래프에 세로선
     · 곡선에 인퓨전 길이도 저장 { ..., infusion } → 그래프에 인퓨전 구간·추출 시작선 표시
   ─ 안내 옵션 (핸드드립과 같은 방식, utils/brewVoice):
     · 음성 안내(brewlog.espresso.voice): 인퓨전 시작 / 추출 시작 / 첫 방울 / 목표 직전 "5그램 남았어요"
       / 목표 도달 / 예정 시간 / 추출 끝(추출량)을 말해 줌
     · 목표 직전 알림: 저울 연결 시 목표 추출량까지 15%(2~6g) 남으면 짧은 비프 1번
     · 3·2·1 카운트다운(brewlog.espresso.countdown): 시작 버튼을 누르면 3초 세고 시작
       (머신 버튼을 누를 준비 시간 — 0이 되는 순간 영점·타이머 시작)
   ─ "AR 카메라로 기록": 같은 타이머를 카메라 화면 위에 겹쳐 녹화 (BrewArCamera)
   ============================================================ */
import { useState, useEffect, useRef, useCallback } from "react";
import { createStallDetector } from "../../utils/scale/pourDetect";
import {
  useScale, getScaleState, subscribeScale, tareScale, scaleTimerStart, scaleTimerPause, scaleTimerReset,
} from "../../hooks/useScale";
import ScalePanel from "./ScalePanel";
import AutoStopOptions from "./AutoStopOptions";
import { usePersistedFlag } from "../../hooks/usePersistedFlag";
import ScaleCurveChart from "../feed/ScaleCurveChart";
import BrewArCamera, { ArCameraButton } from "./BrewArCamera";
import { speak, tone, canSpeak } from "../../utils/brewVoice";
import BrewDock, { DockStatus, DockButton, HoldResetButton, StopIcon, PlayIcon } from "./BrewDock";

const SETTLE_MS = 3000; // 종료 후 마지막 방울까지 기다리는 시간
const LEGACY_STOP_KEY = "brewlog.espresso.autoStop"; // 예전 단일 토글 — 처음 한 번 기본값으로만 사용

function beep() {
  tone(880, 0.4);
  navigator.vibrate?.([200, 80, 200]);
}
const round1 = (g) => Math.max(0, Math.round(g * 10) / 10);
const CURVE_STEP = 0.5; // 에스프레소 곡선 기록 간격(초)
function fillGaps(raw, n) {
  const out = [];
  let last = 0;
  for (let i = 0; i <= n; i++) {
    if (raw[i] != null) last = raw[i];
    out.push(last);
  }
  return out;
}

// ── 포맷 헬퍼 ───────────────────────────────────────────────────
function fmt(s) {
  const m   = Math.floor(s / 60);
  const sec = s % 60;
  return m > 0 ? `${m}:${String(sec).padStart(2, "0")}` : `${String(sec).padStart(2, "0")}`;
}

// 페이즈별 색상 맵
const PHASE_COLOR = {
  idle:       "var(--muted)",
  infusing:   "#e67e22",
  extracting: "#27ae60",
  done:       "var(--espresso)",
};

// ─────────────────────────────────────────────────────────────────
export default function Timer({
  value, infusionValue, onChange, onInfusionChange, lang, t,
  dose, targetYield, onYieldChange, onCurveChange, referenceCurve, referenceLabel, dock, onBrewingChange,
}) {
  // phase: "idle" | "infusing" | "extracting" | "done"
  const [phase,          setPhase]          = useState("idle");
  const [infusionSecs,   setInfusionSecs]   = useState(0);
  const [extractionSecs, setExtractionSecs] = useState(0);
  const [elapsed,        setElapsed]        = useState(0); // 현재 페이즈 경과 초

  const [arOpen, setArOpen] = useState(false);

  const intervalRef = useRef(null);

  // ── 저울 ──────────────────────────────────────────────────────
  const scale = useScale();
  const scaleOn = scale.status === "connected";
  const [yieldG, setYieldG]     = useState(null); // 종료 시 기록된 추출량
  const [settling, setSettling] = useState(false);
  const settleRef  = useRef(null);
  const targetHitRef = useRef(false);
  const [stopAtTarget, setStopAtTarget] = usePersistedFlag("brewlog.espresso.stopTarget", true, LEGACY_STOP_KEY);
  const [stopOnStall, setStopOnStall]   = usePersistedFlag("brewlog.espresso.stopStall", true, LEGACY_STOP_KEY);
  const [stopReason, setStopReason] = useState(null); // "target" | "stall" | null(직접 종료)
  const [voiceOn, setVoiceOn]           = usePersistedFlag("brewlog.espresso.voice", false, null);
  const [countdownOn, setCountdownOn]   = usePersistedFlag("brewlog.espresso.countdown", false, null);
  const voiceRef = useRef(false);          // 구독 콜백·자동 전환에서 읽는 최신 값
  useEffect(() => { voiceRef.current = voiceOn; }, [voiceOn]);
  const say = useCallback((ko, en) => { if (voiceRef.current) speak(lang === "en" ? en : ko, lang); }, [lang]);
  const nearHitRef = useRef(false);
  const [count, setCount] = useState(null); // 3·2·1 카운트다운 중인 숫자
  const countRef = useRef(null);
  const [target, setTarget] = useState(0); // 인퓨전 시작 시점의 목표 추출량
  const nearGap = Math.max(2, Math.min(6, Math.round(target * 0.15))); // 목표 직전 알림 기준(g)
  const [plan, setPlan] = useState({ infusion: 0, total: 0 }); // 시작 시점의 예정 인퓨전·총 시간
  const planInf = parseInt(infusionValue) || 0;
  const planTotal = parseInt(value) || 0;
  // 추출 곡선 — 인퓨전 시작(영점 직후)부터 0.5초 간격 기록
  const curveRef  = useRef([]);
  const sampleRef = useRef(null);
  const t0Ref     = useRef(0);
  const [liveWeights, setLiveWeights] = useState([]);
  const stopSampling = () => { clearInterval(sampleRef.current); sampleRef.current = null; };
  const startSampling = () => {
    stopSampling();
    curveRef.current = [];
    t0Ref.current = Date.now();
    const sample = () => {
      const sc = getScaleState();
      if (sc.status !== "connected" || sc.grams == null) return;
      const idx = Math.round((Date.now() - t0Ref.current) / (CURVE_STEP * 1000));
      curveRef.current[idx] = round1(sc.grams);
      setLiveWeights(fillGaps(curveRef.current, idx));
    };
    sample();
    sampleRef.current = setInterval(sample, CURVE_STEP * 1000);
  };
  // endAt: 무게가 멈춘 시각(ms) — 주어지면 곡선을 그 시점까지만 저장
  const finishCurve = (infusion, endAt) => {
    stopSampling();
    let raw = curveRef.current;
    if (endAt) {
      const endIdx = Math.round((endAt - t0Ref.current) / (CURVE_STEP * 1000));
      if (endIdx > 0 && endIdx < raw.length - 1) raw = raw.slice(0, endIdx + 1);
    }
    if (raw.length > 1) {
      const weights = fillGaps(raw, raw.length - 1);
      setLiveWeights(weights);
      onCurveChange?.({
        device: getScaleState().deviceName || getScaleState().brand || "scale", interval: CURVE_STEP, weights, infusion,
        ...(firstDropRef.current != null ? { firstDrop: firstDropRef.current } : {}),
      });
    }
  };
  useEffect(() => () => { clearTimeout(settleRef.current); stopSampling(); }, []);

  const running = phase === "infusing" || phase === "extracting";
  // 추출 중(마지막 방울 기다리는 동안 포함)엔 RecipeModal 하단 바(취소/저장)를 숨기고 조작 버튼을 그 자리에 (BrewDock)
  useEffect(() => { onBrewingChange?.(running || settling); }, [running, settling, onBrewingChange]);
  useEffect(() => () => onBrewingChange?.(false), [onBrewingChange]);

  const stopRef = useRef(null);
  // ── 첫 방울 ────────────────────────────────────────────────────
  const startMsRef = useRef(0);          // 타이머 0초의 실제 시각
  const tareReadyRef = useRef(Infinity); // 영점이 끝난 뒤부터만 판단
  const firstDropRef = useRef(null);
  const [firstDrop, setFirstDrop] = useState(null); // 초 (소수 1자리)
  useEffect(() => {
    if (!running || !scaleOn) return;
    firstDropRef.current = null; // 새 추출 시작 (running이 true로 바뀔 때만 다시 실행됨)
    let crossAt = null;
    let prevG = 0;
    let lastAt = 0;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (firstDropRef.current != null || sc.status !== "connected" || sc.grams == null || sc.updatedAt === lastAt) return;
      lastAt = sc.updatedAt;
      if (sc.updatedAt < tareReadyRef.current) return;
      const g = sc.grams;
      if (g < 0.2) crossAt = null;                     // 진동으로 튄 값 → 다시 대기
      else if (g >= 0.3 && crossAt == null) crossAt = sc.updatedAt;
      if (crossAt != null && g >= 1 && prevG >= 0.8) {
        const sec = Math.max(0, Math.round((crossAt - startMsRef.current) / 100) / 10);
        firstDropRef.current = sec;
        setFirstDrop(sec);
      }
      prevG = g;
    });
  }, [running, scaleOn]);
  // 목표 추출량 도달 알림 + 자동 종료 (저울 무게 알림을 직접 구독)
  useEffect(() => {
    if (!running || !scaleOn) return;
    const startG = getScaleState().grams ?? 0;
    // 추출 단계에서만, 시작 후 충분히 나온 뒤에만 "멈춤" 판단 (펌프 압력 올라가는 동안 오판 방지)
    const stall = phase === "extracting" && stopOnStall
      ? createStallDetector({ minGrams: startG + Math.max(3, target * 0.2) })
      : null;
    let lastAt = 0;
    let done = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (done || sc.status !== "connected" || sc.grams == null || sc.updatedAt === lastAt) return;
      lastAt = sc.updatedAt;
      const left = target - sc.grams;
      if (target > 0 && left > 0 && left <= nearGap && sc.grams > startG + 1 && !nearHitRef.current) {
        nearHitRef.current = true;
        tone(1175, 0.15);
        say(`${Math.ceil(left)}그램 남았어요`, `${Math.ceil(left)} grams left`);
      }
      if (target > 0 && sc.grams >= target && !targetHitRef.current) {
        targetHitRef.current = true;
        beep();
        if (stopAtTarget) { done = true; stopRef.current?.({ reason: "target" }); return; }
        say("목표 도달", "Target reached");
      }
      if (stall) {
        const r = stall(sc.grams, sc.updatedAt);
        if (r) { done = true; beep(); stopRef.current?.({ reason: "stall", endedAt: r.endedAt }); }
      }
    });
  }, [running, scaleOn, phase, target, stopAtTarget, stopOnStall, nearGap, say]);

  // ── 타이머 헬퍼 ───────────────────────────────────────────────
  const autoExtractRef = useRef(null); // 예정 인퓨전 시간에 추출로 넘기는 타이머
  const clearTimer = useCallback(() => {
    clearInterval(intervalRef.current);
    intervalRef.current = null;
    clearTimeout(autoExtractRef.current);
    autoExtractRef.current = null;
  }, []);

  const tick = () => setElapsed((p) => p + 1);

  const startExtractionRef = useRef(null);

  // ── 언마운트 시 정리 ──────────────────────────────────────────
  useEffect(() => () => clearTimer(), [clearTimer]);

  // ── 인퓨전 시작 ───────────────────────────────────────────────
  const startInfusion = useCallback(() => {
    clearTimer();
    startMsRef.current = Date.now();
    setFirstDrop(null);
    setPlan({ infusion: planInf, total: planTotal });
    setPhase(planInf > 0 ? "infusing" : "extracting"); // 예정 인퓨전이 0초면 바로 추출
    if (planInf > 0) {
      // 예정 시간이 되면 비프와 함께 추출로 자동 전환
      autoExtractRef.current = setTimeout(() => { beep(); startExtractionRef.current(planInf); }, planInf * 1000);
    }
    setElapsed(0);
    setInfusionSecs(0);
    setExtractionSecs(0);
    clearTimeout(settleRef.current);
    setSettling(false);
    setYieldG(null);
    setStopReason(null);
    targetHitRef.current = false;
    nearHitRef.current = false;
    setTarget(parseFloat(targetYield) || 0);
    setLiveWeights([]);
    if (getScaleState().status === "connected") {
      tareReadyRef.current = Infinity;
      tareScale().then(() => { tareReadyRef.current = Date.now() + 300; scaleTimerStart(); startSampling(); });
    }
    intervalRef.current = setInterval(tick, 1000);
  }, [clearTimer, targetYield, planInf, planTotal]); // eslint-disable-line react-hooks/exhaustive-deps -- startSampling은 ref·setState만 사용

  // ── 추출 시작 (인퓨전 → 추출 전환) ────────────────────────────
  // inf: 자동 전환이면 예정 인퓨전 시간(초), 버튼이면 지금까지 흐른 시간
  const startExtraction = useCallback((inf) => {
    clearTimer();
    if (typeof inf !== "number") inf = elapsed;
    setInfusionSecs(inf);
    setElapsed(0);
    setPhase("extracting");
    intervalRef.current = setInterval(tick, 1000);
  }, [clearTimer, elapsed]);
  useEffect(() => { startExtractionRef.current = startExtraction; }, [startExtraction]);

  // ── 종료 ──────────────────────────────────────────────────────
  // opts: 자동 종료면 { reason, endedAt } — 버튼이면 클릭 이벤트가 들어오므로 무시
  const stop = useCallback((opts) => {
    clearTimer();
    const auto = opts && typeof opts.reason === "string" ? opts : null;
    setStopReason(auto?.reason || null);
    // 무게가 멈춰서 끝낸 경우: 멈춘 걸 확인하느라 기다린 시간은 추출 시간에서 뺌
    const lag = auto?.endedAt ? Math.round((Date.now() - auto.endedAt) / 1000) : 0;
    const ext = Math.max(0, elapsed - lag);
    setExtractionSecs(ext);
    setPhase("done");
    setElapsed(0);
    // 폼에 즉시 반영
    onInfusionChange(String(infusionSecs));
    onChange(String(infusionSecs + ext));

    // 저울 추출량 기록 — 지금 값으로 먼저 넣고, 3초 뒤 떨어진 방울까지 반영해 갱신
    const sc = getScaleState();
    if (sc.status === "connected" && sc.grams != null) {
      scaleTimerPause();
      const now = round1(sc.grams);
      setYieldG(now);
      onYieldChange?.(String(now));
      setSettling(true);
      settleRef.current = setTimeout(() => {
        const after = getScaleState();
        if (after.status === "connected" && after.grams != null) {
          const fin = round1(after.grams);
          setYieldG(fin);
          onYieldChange?.(String(fin));
        }
        setSettling(false);
        finishCurve(infusionSecs, auto?.endedAt);
      }, SETTLE_MS);
    } else {
      stopSampling();
    }
  }, [clearTimer, elapsed, infusionSecs, onChange, onInfusionChange, onYieldChange]); // eslint-disable-line react-hooks/exhaustive-deps -- finishCurve는 ref·setState만 사용
  useEffect(() => { stopRef.current = stop; }, [stop]);

  // ── 리셋 ──────────────────────────────────────────────────────
  const reset = useCallback(() => {
    clearTimer();
    setPhase("idle");
    setElapsed(0);
    setInfusionSecs(0);
    setExtractionSecs(0);
    clearTimeout(settleRef.current);
    setSettling(false);
    setYieldG(null);
    setStopReason(null);
    setFirstDrop(null);
    stopSampling();
    curveRef.current = [];
    setLiveWeights([]);
    if (getScaleState().status === "connected") scaleTimerReset();
  }, [clearTimer]);

  // ── 음성 안내 — 단계가 바뀔 때 / 첫 방울 / 예정 시간 ──────────────
  useEffect(() => {
    if (phase === "infusing") say("인퓨전", "Infusion");
    else if (phase === "extracting") say("추출 시작", "Extraction");
    else if (phase === "done") say("추출 끝", "Brew finished");
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps -- 단계가 바뀐 순간에만
  useEffect(() => {
    if (firstDrop != null && running) say(`첫 방울 ${Math.round(firstDrop)}초`, `First drop, ${Math.round(firstDrop)} seconds`);
  }, [firstDrop]); // eslint-disable-line react-hooks/exhaustive-deps -- 처음 잡힌 순간에만
  useEffect(() => {
    // 저울 목표가 없을 때만: 예정 총 시간이 되면 알림 (저울이 있으면 무게 기준 안내가 우선)
    if (phase !== "extracting" || plan.total <= 0 || (scaleOn && target > 0)) return;
    if (infusionSecs + elapsed === plan.total) { beep(); say("예정 시간이에요", "Planned time"); }
  }, [elapsed]); // eslint-disable-line react-hooks/exhaustive-deps -- 1초마다 한 번 확인

  // ── 3·2·1 카운트다운 후 시작 ────────────────────────────────────
  useEffect(() => () => clearTimeout(countRef.current), []);
  const startManual = useCallback(() => {
    if (!countdownOn) { startInfusion(); return; }
    if (count != null) return;
    let n = 3;
    const step = () => {
      if (n === 0) { setCount(null); tone(1320, 0.5); startInfusion(); return; }
      setCount(n);
      tone(660, 0.15);
      n -= 1;
      countRef.current = setTimeout(step, 1000);
    };
    step();
  }, [countdownOn, count, startInfusion]);

  // ── 완료 후 수동 적용 ─────────────────────────────────────────
  const applyManual = useCallback(() => {
    onInfusionChange(String(infusionSecs));
    onChange(String(infusionSecs + extractionSecs));
  }, [infusionSecs, extractionSecs, onChange, onInfusionChange]);

  const totalSecs = infusionSecs + extractionSecs;

  // ── 수동 입력 필드 3개 정의 ────────────────────────────────────
  const manualFields = [
    {
      lbl: lang === "en" ? "Infusion (s)" : "인퓨전 (초)",
      val: infusionValue,
      onChange: (v) => {
        onInfusionChange(v);
        onChange(String((parseInt(v) || 0) + (parseInt(value) || 0) - (parseInt(infusionValue) || 0)));
      },
      highlight: false,
    },
    {
      lbl: lang === "en" ? "Extraction (s)" : "추출 (초)",
      val: String(Math.max(0, (parseInt(value) || 0) - (parseInt(infusionValue) || 0))),
      onChange: (v) => onChange(String((parseInt(infusionValue) || 0) + (parseInt(v) || 0))),
      highlight: false,
    },
    {
      lbl: lang === "en" ? "Total (s)" : "총 시간 (초)",
      val: value,
      onChange: (v) => onChange(v),
      highlight: true,
    },
  ];

  // ── 페이즈 인디케이터 정의 ─────────────────────────────────────
  const phases = [
    { key: "infusing",   lbl: lang === "en" ? "Infusion"  : "인퓨전" },
    { key: "extracting", lbl: lang === "en" ? "Extraction": "추출" },
    { key: "done",       lbl: lang === "en" ? "Done"      : "완료" },
  ];

  // ── AR 카메라에 넘길 표시값 / 버튼 ────────────────────────────
  const en = lang === "en";
  const arHud = () => {
    const grams = phase === "done" ? yieldG : scaleOn ? scale.grams : null;
    const d = parseFloat(dose) || 0;
    const goal = running ? target : parseFloat(targetYield) || 0;
    const sec = en ? "s" : "초";
    return {
      running,
      time: fmt(phase === "done" ? totalSecs : infusionSecs + elapsed),
      color: { infusing: "#e67e22", extracting: "#2ecc71", done: "#2ecc71" }[phase] || "#fff",
      label: {
        idle: en ? "Ready" : "준비",
        infusing: plan.infusion > 0
          ? `${en ? "Infusion" : "인퓨전"} · ${Math.max(0, plan.infusion - elapsed)}${sec} ${en ? "to extraction" : "뒤 추출"}`
          : (en ? "Infusion" : "인퓨전"),
        extracting: `${en ? "Extraction" : "추출"} ${elapsed}${sec}`,
        done: `${en ? "Infusion" : "인퓨전"} ${infusionSecs}${sec} + ${en ? "extraction" : "추출"} ${extractionSecs}${sec}`,
      }[phase],
      grams, flow: running ? scale.flow : 0,
      progress: running && grams != null && goal > 0 ? grams / goal : null,
      marker: phase !== "idle" && grams > 0 && d > 0 ? `1:${(grams / d).toFixed(1)}` : "",
      next: goal > 0 && phase !== "done" ? `${en ? "Target" : "목표"} ${goal}g` : "",
      hint: "",
    };
  };
  const arActions = {
    idle: [{ label: planInf > 0 ? (en ? "Start" : "시작") : (en ? "Start Extraction" : "추출 시작"), onClick: startManual, color: planInf > 0 ? "#b9560f" : "#1e8449" }],
    infusing: [{ label: en ? "Extract now" : "지금 추출로", onClick: startExtraction, color: "#1e8449" }],
    extracting: [{ label: en ? "Stop" : "종료", onClick: stop }],
    done: [{ label: t?.timerReset || "초기화", onClick: reset }],
  }[phase];

  return (
    <div>
      {arOpen && (
        <BrewArCamera hud={arHud()} actions={arActions} onRetake={reset} onClose={() => setArOpen(false)} lang={lang} />
      )}
      {/* ── 수동 입력 행 3개 ── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1.2fr", gap: "8px", marginBottom: "10px" }}>
        {manualFields.map(({ lbl, val, onChange: oc, highlight }) => (
          <div key={lbl}>
            <div style={{
              fontSize: "0.62rem",
              color: highlight ? "var(--espresso)" : "var(--muted)",
              fontWeight: highlight ? 600 : 400,
              marginBottom: "4px",
              fontFamily: "'DM Sans', sans-serif",
            }}>
              {lbl}
            </div>
            <input
              type="number"
              value={val}
              min="0"
              onChange={(e) => oc(String(Math.max(0, Number(e.target.value))))}
              style={{
                width: "100%",
                padding: "0.65rem 0.4rem",
                border: `1px solid ${highlight ? "var(--latte)" : "var(--steam)"}`,
                borderRadius: "8px",
                background: highlight ? "var(--highlight-bg)" : "var(--cream)",
                fontFamily: "'DM Sans', sans-serif",
                fontSize: "0.9rem",
                color: "var(--espresso)",
                outline: "none",
                boxSizing: "border-box",
                fontWeight: highlight ? 600 : 400,
                textAlign: "center",
              }}
            />
          </div>
        ))}
      </div>

      {/* ── 타이머 박스 ── */}
      <div className="timer-box">
        <ScalePanel lang={lang} />
        {scaleOn && (phase !== "idle" || referenceCurve) && (
          <ScaleCurveChart
            curve={{ interval: CURVE_STEP, weights: phase === "idle" ? [] : liveWeights, firstDrop: phase === "idle" ? null : firstDrop }}
            compare={referenceCurve || null}
            live={running || settling}
            target={running ? target : parseFloat(targetYield) || 0}
            minDuration={Math.max(30, running ? plan.total : 0)}
            infusion={phase === "infusing" ? plan.infusion : phase === "idle" ? 0 : infusionSecs}
            title={running ? (lang === "en" ? "Live extraction curve" : "실시간 추출 곡선") : undefined}
            labels={{ compare: referenceLabel }}
            lang={lang}
          />
        )}
        {scaleOn && phase === "idle" && (
          <div style={{ fontSize: "0.66rem", color: "var(--muted)", textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans', sans-serif" }}>
            {lang === "en"
              ? "Put the cup on the scale. Starting the timer tares the scale automatically."
              : "컵을 저울에 올려 두세요. 타이머를 시작하면 자동으로 영점이 맞춰져요."}
          </div>
        )}
        {/* 페이즈 인디케이터 도트 */}
        <div style={{ display: "flex", gap: "4px", marginBottom: "10px", justifyContent: "center" }}>
          {phases.map((p, i) => {
            const isActive = phase === p.key;
            const isPassed =
              (phase === "extracting" && i === 0) ||
              (phase === "done"       && i <= 1);
            return (
              <span key={p.key} style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                <span style={{
                  width: "6px", height: "6px", borderRadius: "50%",
                  background: isActive ? PHASE_COLOR[p.key] : isPassed ? "#aaa" : "var(--steam)",
                  display: "inline-block",
                  transition: "all 0.3s",
                }}/>
                <span style={{
                  fontSize: "0.62rem",
                  fontFamily: "'DM Sans', sans-serif",
                  color: isActive ? PHASE_COLOR[p.key] : "var(--muted)",
                  fontWeight: isActive ? 700 : 400,
                }}>
                  {p.lbl}
                </span>
                {i < 2 && (
                  <span style={{ fontSize: "0.6rem", color: "var(--steam)", margin: "0 2px" }}>→</span>
                )}
              </span>
            );
          })}
        </div>

        {/* 경과 시간 디스플레이 */}
        <div style={{ textAlign: "center", marginBottom: "10px" }}>
          {phase === "idle" && (
            <div aria-live="assertive" style={{ fontSize: count != null ? "3rem" : "2rem", fontFamily: "'DM Sans', sans-serif", fontWeight: 700, color: count != null ? "#e67e22" : "var(--steam)" }}>
              {count != null ? count : "00"}
            </div>
          )}

          {phase === "done" && (
            <div>
              <div style={{ fontSize: "0.68rem", color: "var(--muted)", marginBottom: "2px", fontFamily: "'DM Sans', sans-serif" }}>
                {lang === "en"
                  ? `Infusion ${fmt(infusionSecs)}s + Extraction ${fmt(extractionSecs)}s`
                  : `인퓨전 ${fmt(infusionSecs)}초 + 추출 ${fmt(extractionSecs)}초`}
                {firstDrop != null && (lang === "en" ? ` · first drop ${firstDrop}s` : ` · 첫 방울 ${firstDrop}초`)}
              </div>
              <div style={{ fontSize: "2rem", fontFamily: "'DM Sans', sans-serif", fontWeight: 700, color: "var(--espresso)" }}>
                {fmt(totalSecs)}
                <span style={{ fontSize: "0.75rem", color: "var(--muted)", marginLeft: "4px" }}>
                  {lang === "en" ? "total" : "총"}
                </span>
              </div>
            </div>
          )}

          {(phase === "infusing" || phase === "extracting") && (
            <div>
              <div style={{
                fontSize: "0.65rem",
                color: PHASE_COLOR[phase],
                fontWeight: 600,
                fontFamily: "'DM Sans', sans-serif",
                marginBottom: "2px",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
              }}>
                {phase === "infusing"
                  ? (lang === "en" ? "Infusing…"   : "인퓨전 중…")
                  : (lang === "en" ? "Extracting…" : "추출 중…")}
              </div>
              <div className="timer-display running" style={{ color: PHASE_COLOR[phase] }}>
                {fmt(elapsed)}
              </div>
              {phase === "infusing" && plan.infusion > 0 && (
                <div style={{ fontSize: "0.68rem", color: "#e67e22", marginTop: "2px", fontFamily: "'DM Sans', sans-serif", fontWeight: 600 }}>
                  {lang === "en"
                    ? `Extraction starts in ${Math.max(0, plan.infusion - elapsed)}s`
                    : `${Math.max(0, plan.infusion - elapsed)}초 뒤 추출로 넘어가요`}
                </div>
              )}
              {scaleOn && (
                <div style={{ fontSize: "0.66rem", marginTop: "2px", fontFamily: "'DM Sans', sans-serif", fontWeight: 600, color: firstDrop != null ? "#2980b9" : "var(--muted)" }}>
                  {firstDrop != null
                    ? (lang === "en" ? `First drop at ${firstDrop}s` : `첫 방울 ${firstDrop}초`)
                    : (lang === "en" ? "Waiting for the first drop…" : "첫 방울 기다리는 중…")}
                </div>
              )}
              {phase === "extracting" && (
                <div style={{ fontSize: "0.62rem", color: "var(--muted)", marginTop: "2px", fontFamily: "'DM Sans', sans-serif" }}>
                  {lang === "en"
                    ? `Infusion: ${fmt(infusionSecs)}s`
                    : `인퓨전: ${fmt(infusionSecs)}초`}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 저울 추출량 — 진행 중 실시간 / 완료 후 기록값 */}
        {scaleOn && (running || yieldG != null) && (() => {
          const g = running ? (scale.grams ?? 0) : yieldG;
          const d = parseFloat(dose) || 0;
          const hit = running && target > 0 && g >= target;
          return (
            <div style={{ textAlign: "center", marginBottom: "10px", fontFamily: "'DM Sans', sans-serif" }}>
              <div style={{ fontSize: "0.62rem", color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                {lang === "en" ? "Yield" : "추출량"}
              </div>
              <div style={{ fontSize: "1.5rem", fontWeight: 700, color: "var(--espresso)" }}>
                {g.toFixed(1)}<span style={{ fontSize: "0.85rem", color: "var(--muted)", marginLeft: "2px" }}>g</span>
                {d > 0 && g > 0 && (
                  <span style={{ fontSize: "0.8rem", color: "var(--muted)", fontWeight: 400, marginLeft: "8px" }}>
                    1:{(g / d).toFixed(1)}
                  </span>
                )}
              </div>
              {running && target > 0 && (
                <div style={{ fontSize: "0.68rem", fontWeight: 600, color: hit ? "#27ae60" : "var(--muted)" }}>
                  {lang === "en" ? `Target ${target}g` : `목표 ${target}g`}
                  {hit
                    ? (lang === "en" ? " ✓ reached" : " ✓ 도달")
                    : <span style={{ color: target - g <= nearGap ? "#d35400" : "#2980b9" }}> · {Math.ceil(Math.max(0, target - g) * 10) / 10}g {lang === "en" ? "to go" : "남음"}</span>}
                </div>
              )}
              {!running && (
                <div style={{ fontSize: "0.66rem", color: settling ? "#e67e22" : "#27ae60" }}>
                  {settling
                    ? (lang === "en" ? "Waiting for the last drops…" : "마지막 방울 기다리는 중…")
                    : (lang === "en" ? "Saved to Yield" : "추출량에 기록했어요")}
                  {stopReason && (
                    <div style={{ color: "var(--muted)", marginTop: "1px" }}>
                      {stopReason === "target"
                        ? (lang === "en" ? "Stopped automatically at the target yield" : "목표 추출량에 도달해 자동으로 종료했어요")
                        : (lang === "en" ? "Stopped automatically when the weight stopped changing" : "무게가 멈춰 추출이 끝난 것으로 보고 종료했어요")}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* 자동 종료 옵션 — 목표 도달 / 무게 멈춤 각각 선택 */}
        {scaleOn && phase !== "done" && (() => {
          const goal = running ? target : parseFloat(targetYield) || 0;
          return (
            <AutoStopOptions
              title={lang === "en" ? "AUTO-STOP" : "자동 종료"}
              options={[
                {
                  key: "target", on: stopAtTarget, onToggle: setStopAtTarget, disabled: goal <= 0,
                  label: goal > 0
                    ? (lang === "en" ? `At target ${goal}g` : `목표 ${goal}g 도달 시`)
                    : (lang === "en" ? "At target (set a yield)" : "목표 도달 시 (추출량 입력 필요)"),
                },
                {
                  key: "stall", on: stopOnStall, onToggle: setStopOnStall,
                  label: lang === "en" ? "When the weight stops" : "무게가 멈추면",
                },
              ]}
            />
          );
        })()}

        {/* 안내 옵션 — 음성 / 카운트다운 */}
        {phase !== "done" && (
          <AutoStopOptions
            title={lang === "en" ? "GUIDANCE" : "안내"}
            options={[
              {
                key: "voice", on: voiceOn, onToggle: setVoiceOn, disabled: !canSpeak,
                label: canSpeak ? (lang === "en" ? "Voice guide" : "음성 안내") : (lang === "en" ? "Voice guide (not supported)" : "음성 안내 (이 브라우저 미지원)"),
              },
              {
                key: "countdown", on: countdownOn, onToggle: setCountdownOn, disabled: running,
                label: lang === "en" ? "3·2·1 countdown" : "3·2·1 카운트다운",
              },
            ]}
          />
        )}

        {phase === "done" && !settling && dock && (
          <div style={{ width: "100%", textAlign: "center", padding: "8px 10px", borderRadius: "10px", background: "#eaf7ef", color: "#1e8449", fontFamily: "'DM Sans',sans-serif", fontSize: "0.72rem", fontWeight: 600, boxSizing: "border-box" }}>
            {en ? "Brew recorded — check the values and tap Save below" : "추출 기록 완료 — 값을 확인하고 아래 '기록 저장'을 누르세요"}
          </div>
        )}
        {/* 컨트롤 버튼 */}
        <div className="timer-btns">
          {phase === "idle" && (
            <button type="button" className="timer-start" onClick={startManual} disabled={count != null} style={{ background: planInf > 0 ? "#e67e22" : "#27ae60" }}>
              {planInf > 0
                ? (lang === "en" ? `Start (infusion ${planInf}s → extraction)` : `시작 (인퓨전 ${planInf}초 → 추출)`)
                : (lang === "en" ? "Start Extraction" : "추출 시작")}
            </button>
          )}

          {running && (
            <BrewDock dock={dock}>
              <DockStatus lang={lang} time={`${Math.floor((infusionSecs + elapsed) / 60)}:${String((infusionSecs + elapsed) % 60).padStart(2, "0")}`}
                grams={scaleOn ? scale.grams ?? 0 : null} flow={scaleOn ? scale.flow || 0 : null}
                color={PHASE_COLOR[phase]}
                label={phase === "infusing" ? (en ? "INFUSION" : "인퓨전") : (en ? "EXTRACTING" : "추출 중")} />
              <div style={{ display: "flex", gap: "8px" }}>
                <HoldResetButton onReset={reset} lang={lang} />
                {phase === "infusing"
                  ? <DockButton kind="go" onClick={startExtraction} icon={<PlayIcon />}>{en ? "Extract now" : "지금 추출로"}</DockButton>
                  : <DockButton kind="stop" onClick={stop} icon={<StopIcon />}>{en ? "Stop" : "종료"}</DockButton>}
              </div>
            </BrewDock>
          )}
          {settling && dock && (
            <BrewDock dock={dock}>
              <style>{"@keyframes dockPulse{0%,100%{opacity:1}50%{opacity:.3}}"}</style>
              <div style={{ minHeight: "50px", display: "flex", alignItems: "center", justifyContent: "center", gap: "8px", fontFamily: "'DM Sans',sans-serif", fontSize: "0.82rem", fontWeight: 600, color: "#e67e22" }}>
                <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#e67e22", animation: "dockPulse 1s ease-in-out infinite" }} />
                {en ? "Waiting for the last drops…" : "마지막 방울 기다리는 중… 잠시 뒤 저장할 수 있어요"}
              </div>
            </BrewDock>
          )}

          {phase === "done" && (
            <>
              <button type="button" className="timer-start" onClick={applyManual} style={{ background: "#27ae60" }}>
                {lang === "en"
                  ? `Apply (${fmt(totalSecs)}s total)`
                  : `적용 (총 ${fmt(totalSecs)}초)`}
              </button>
              <button type="button" className="timer-reset" onClick={reset}>
                {t?.timerReset || "초기화"}
              </button>
            </>
          )}
        </div>
        <ArCameraButton onClick={() => setArOpen(true)} lang={lang} />
      </div>
    </div>
  );
}
