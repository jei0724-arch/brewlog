/* ============================================================
   BREWLOG NOTE — src/utils/brewVoice.js
   추출 안내 소리 — 음성(speechSynthesis) + 짧은 비프음 (무료, 브라우저 기본 기능)
   ─ 쓰는 곳: components/recipes/HandDripTimer.jsx (단계 안내·목표 직전 알림·카운트다운)
   ─ speak(text, lang): 이전 말을 끊고 새로 말함. 미지원 브라우저는 조용히 무시
   ─ tone(freq, sec): 짧은 비프 (AudioContext 하나를 재사용)
   ============================================================ */
export const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

export function speak(text, lang = "ko") {
  if (!canSpeak || !text) return;
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "en" ? "en-US" : "ko-KR";
    u.rate = 1.05;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch { /* 음성 막힘 */ }
}

let ctx = null;
export function tone(freq = 880, sec = 0.4, vol = 0.15) {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + sec);
    osc.start(); osc.stop(ctx.currentTime + sec);
  } catch { /* 소리 막힘 */ }
}
