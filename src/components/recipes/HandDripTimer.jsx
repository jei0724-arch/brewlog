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
     · 자동 종료(기본 켬, 끌 수 있음): 계획된 단계 중 가장 큰 물량(= 마지막 단계 누적 물량)의
       95% 이상 부은 뒤 무게가 4초 넘게 멈추면 종료. 뜸·푸어 사이 정체에는 반응하지 않음.
       무게가 마지막으로 늘어난 시점을 끝으로 보고 시간·곡선을 거기까지로 기록
     · 타이머 시작/종료/초기화를 저울 화면 타이머와 맞춰 보냄
   ─ "AR 카메라로 기록": 같은 타이머를 카메라 화면 위에 겹쳐 녹화 (BrewArCamera)
   ============================================================ */
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useWakeLock } from "../../hooks/useWakeLock";
import {
  useScale, getScaleState, subscribeScale, scaleTimerStart, scaleTimerPause, scaleTimerReset,
} from "../../hooks/useScale";
import ScalePanel from "./ScalePanel";
import ScaleCurveChart from "../feed/ScaleCurveChart";
import { createPourDetector, createStallDetector } from "../../utils/scale/pourDetect";
import BrewArCamera, { ArCameraButton } from "./BrewArCamera";

const AUTO_KEY = "brewlog.scale.autoStart";
const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== "0"; } catch { return true; } };
const STOP_KEY = "brewlog.handdrip.autoStop";
const readStop = () => { try { return localStorage.getItem(STOP_KEY) !== "0"; } catch { return true; } };
const FINAL_RATIO = 0.95; // 마지막 단계 물량의 이만큼 부었으면 "다 부었다"로 봄
const round1 = (g) => Math.round(g * 10) / 10;

function fmt(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return `${m}:${String(sec).padStart(2, "0")}`;
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.4);
    osc.start(); osc.stop(ctx.currentTime + 0.4);
  } catch {}
}
function alertStage() {
  beep();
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

export default function HandDripTimer({ value, pourStages, onChange, onStagesChange, onCurveChange, referenceCurve, referenceLabel, lang }) {
  const [phase, setPhase] = useState("idle"); // idle | running | done
  const [elapsed, setElapsed] = useState(0);
  const [autoStart, setAutoStartState] = useState(readAuto); // 물이 떨어지면 자동 시작
  const [autoStop, setAutoStopState] = useState(readStop);   // 마지막 물량 + 무게 멈춤 → 자동 종료
  const [stopReason, setStopReason] = useState(null);        // "stall" | null(직접 종료)
  const stopRef = useRef(null);
  const baselineRef = useRef(0);             // 붓기 시작 때 무게 (곡선·목표는 이 값을 뺀 "부은 물")
  const [baseline, setBaseline] = useState(0); // 화면 표시용 사본
  const [arOpen, setArOpen] = useState(false);
  const [guided, setGuided] = useState(false); // 시작할 때 이미 계획된 구간이 있었는지 (AR 화면 문구용)
  const curveRef = useRef([]);               // 1초 간격 무게 기록 (index = 경과 초)
  const [liveWeights, setLiveWeights] = useState([]); // 실시간 그래프용 (빈 칸은 직전 값으로 채움)
  const scale = useScale();
  const scaleOn = scale.status === "connected";
  const armed = autoStart && scaleOn && phase === "idle"; // 붓기 감지 대기 중
  const netGrams = scaleOn && scale.grams != null ? scale.grams - (phase === "running" ? baseline : 0) : null;
  const setAutoStop = (v) => {
    setAutoStopState(v);
    try { localStorage.setItem(STOP_KEY, v ? "1" : "0"); } catch { /* 저장소 막힘 */ }
  };
  const setAutoStart = (v) => {
    setAutoStartState(v);
    try { localStorage.setItem(AUTO_KEY, v ? "1" : "0"); } catch { /* 저장소 막힘 */ }
  };
  const intervalRef = useRef(null);
  const firedRef = useRef(new Set());
  const lastLapRef = useRef(0); // 마지막 "구간 기록" 시점 (기록 모드에서 duration 계산용)

  useWakeLock(phase === "running");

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
    const offset = auto ? Math.max(0, Math.min(5, Math.round((Date.now() - pour.startedAt) / 1000))) : 0;
    setPhase("running");
    setElapsed(offset);
    setGuided(isGuideMode);
    setFinalTarget(plannedFinal);
    setStopReason(null);
    lastLapRef.current = 0;
    firedRef.current = new Set();
    curveRef.current = on ? [0] : [];
    if (on && offset > 0) curveRef.current[offset] = Math.max(0, round1(sc.grams - baselineRef.current));
    setLiveWeights(on ? fillGaps(curveRef.current, offset) : []);
    if (sc.status === "connected") scaleTimerStart();
    intervalRef.current = setInterval(() => setElapsed(p => p + 1), 1000);
  }, [clearTimer, isGuideMode, plannedFinal]);

  // 저울 연결 중이면 1초마다 무게 기록
  useEffect(() => {
    if (phase !== "running" || elapsed === 0) return;
    const sc = getScaleState();
    if (sc.status !== "connected" || sc.grams == null) return;
    curveRef.current[elapsed] = Math.max(0, round1(sc.grams - baselineRef.current));
    setLiveWeights(fillGaps(curveRef.current, elapsed));
  }, [elapsed, phase]);

  // 자동 종료 — 마지막 단계 물량의 95% 이상 부은 뒤 무게가 멈추면 종료 (저울 알림 직접 구독)
  useEffect(() => {
    if (phase !== "running" || !scaleOn || !autoStop || finalTarget <= 0) return;
    const stall = createStallDetector({ minGrams: finalTarget * FINAL_RATIO });
    let lastAt = 0;
    let done = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (done || sc.status !== "connected" || sc.grams == null || sc.updatedAt === lastAt) return;
      lastAt = sc.updatedAt;
      const r = stall(sc.grams - baselineRef.current, sc.updatedAt);
      if (r) { done = true; alertStage(); stopRef.current?.({ reason: "stall", endedAt: r.endedAt }); }
    });
  }, [phase, scaleOn, autoStop, finalTarget]);

  // 자동 시작 — 물이 떨어져 무게가 꾸준히 오르기 시작하면 타이머·곡선 기록 시작
  useEffect(() => {
    if (!armed) return;
    const detect = createPourDetector();
    let lastAt = 0;
    let fired = false;
    return subscribeScale(() => {
      const sc = getScaleState();
      if (fired || sc.status !== "connected" || sc.updatedAt === lastAt) return; // 무게 알림만 (배터리 등 제외)
      lastAt = sc.updatedAt;
      const pour = detect(sc.grams, sc.updatedAt);
      if (pour) { fired = true; start(pour); }
    });
  }, [armed, start]);

  // 가이드 모드 — 새 구간 시작 시점(start)에 도달하면 알림 (0번째는 시작 버튼으로 이미 인지했으니 스킵)
  useEffect(() => {
    if (phase !== "running" || !isGuideMode) return;
    plan.forEach((s, i) => {
      if (i === 0) return;
      if (s.dur <= 0) return;
      if (elapsed >= s.start && !firedRef.current.has(i)) {
        firedRef.current.add(i);
        alertStage();
      }
    });
  }, [elapsed, phase, isGuideMode, plan]);

  // 구간 기록 — 직전 기록 이후 흐른 시간을 이번 구간의 duration으로 저장
  const lap = useCallback(() => {
    const dur = Math.max(0, elapsed - lastLapRef.current);
    lastLapRef.current = elapsed;
    const stages = pourStages || [];
    const sc = getScaleState();
    const amount = sc.status === "connected" && sc.grams != null ? String(Math.max(0, Math.round(sc.grams - baselineRef.current))) : "";
    onStagesChange([...stages, { time: String(dur), amount, label: "", desc: "" }]);
  }, [elapsed, pourStages, onStagesChange]);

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
      onCurveChange?.({ device: getScaleState().deviceName || "TIMEMORE", interval: 1, weights });
    }
  }, [clearTimer, elapsed, onChange, onCurveChange]);
  useEffect(() => { stopRef.current = stop; }, [stop]);

  const reset = useCallback(() => {
    clearTimer();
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
      { label: en ? "Add Stage" : "구간 추가", onClick: lap, color: "#b9560f" },
      { label: en ? "Stop" : "종료", onClick: stop },
    ];
    if (phase === "done") return [{ label: en ? "Reset" : "초기화", onClick: reset }];
    return [{ label: en ? "Start" : "시작", onClick: () => start(), color: "#1e8449" }];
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
          curve={{ interval: 1, weights: phase === "idle" ? [] : liveWeights }}
          compare={referenceCurve || null}
          live={phase === "running"}
          minDuration={totalPlanned || 0}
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
          <div style={{ fontSize: "2rem", fontFamily: "'DM Sans', sans-serif", fontWeight: 700, color: "var(--steam)" }}>
            00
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
            {netGrams != null && currentTarget > 0 && (
              <div style={{ fontSize: "0.72rem", fontWeight: 600, color: netGrams >= currentTarget ? "#27ae60" : "#2980b9", fontFamily: "'DM Sans',sans-serif", marginTop: "2px" }}>
                {lang === "en" ? "Target" : "목표"} {currentTarget}g · {lang === "en" ? "now" : "현재"} {Math.round(netGrams)}g
                {netGrams >= currentTarget && (lang === "en" ? " ✓" : " ✓ 도달")}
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
                {en ? "Pour when ready — the timer and graph start on their own" : "물을 부으면 타이머와 그래프가 자동으로 시작돼요"}
              </div>
              <button type="button" onClick={() => setAutoStart(false)}
                style={{ background: "none", border: "none", color: "var(--muted)", fontSize: "0.62rem", textDecoration: "underline", cursor: "pointer", marginTop: "2px" }}>
                {en ? "Turn off auto-start" : "자동 시작 끄기"}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setAutoStart(true)}
              style={{ background: "none", border: "none", color: "#2980b9", fontSize: "0.7rem", textDecoration: "underline", cursor: "pointer" }}>
              {en ? "Turn on auto-start when water starts falling" : "물이 떨어지면 자동 시작 켜기"}
            </button>
          )}
        </div>
      )}

      {scaleOn && phase !== "done" && (phase === "running" ? finalTarget : plannedFinal) > 0 && (
        <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif" }}>
          <button type="button" onClick={() => setAutoStop(!autoStop)} aria-pressed={autoStop}
            style={{
              display: "inline-flex", alignItems: "center", gap: "6px", padding: "5px 10px", borderRadius: "999px",
              border: `1px solid ${autoStop ? "#27ae60" : "var(--steam)"}`, background: autoStop ? "#eefaf1" : "var(--foam)",
              color: autoStop ? "#1e8449" : "var(--muted)", fontSize: "0.68rem", fontWeight: 600, cursor: "pointer",
            }}>
            <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: autoStop ? "#27ae60" : "var(--steam)" }} />
            {autoStop
              ? (en
                  ? `Auto-stop on · after ${phase === "running" ? finalTarget : plannedFinal}g, when the weight stops`
                  : `자동 종료 켬 · ${phase === "running" ? finalTarget : plannedFinal}g 다 붓고 무게가 멈추면`)
              : (en ? "Auto-stop off" : "자동 종료 꺼짐")}
          </button>
        </div>
      )}
      {phase === "done" && stopReason === "stall" && (
        <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: "'DM Sans',sans-serif", fontSize: "0.68rem", color: "var(--muted)" }}>
          {en
            ? "All water poured and the weight stopped — stopped automatically"
            : "마지막 물량까지 붓고 무게가 멈춰 자동으로 종료했어요"}
        </div>
      )}

      <div className="timer-btns">
        {phase === "idle" && (
          <button type="button" className="timer-start" onClick={() => start()} style={{ background: "#27ae60" }}>
            {isGuideMode ? (lang === "en" ? "Start Guided Brew" : "가이드 시작") : (lang === "en" ? "Start" : "시작")}
          </button>
        )}
        {phase === "running" && (
          <>
            <button type="button" className="timer-start" onClick={lap} style={{ background: "#e67e22" }}>
              {lang === "en" ? "Add Stage" : "구간 추가"}
            </button>
            <button type="button" className="timer-start" onClick={stop} style={{ background: "var(--espresso)" }}>
              {lang === "en" ? "Stop" : "종료"}
            </button>
          </>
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
