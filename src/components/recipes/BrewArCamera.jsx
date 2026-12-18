/* ============================================================
   BREWLOG NOTE — src/components/recipes/BrewArCamera.jsx
   AR 카메라 기록 — 카메라 화면 위에 타이머·단계·저울 값을 겹쳐 보여주고
   그 화면 그대로 영상으로 녹화 (핸드드립 / 에스프레소 타이머 공용)
   ─ 타이머 로직은 갖지 않음. 부모 타이머가 hud(표시값)와 actions(버튼)를 넘겨줌
   ─ hud.running이 true가 되면 녹화 시작, false가 되면 TAIL_MS 뒤 녹화 종료
   ─ 캔버스에 카메라 + 정보를 합성 → captureStream + MediaRecorder로 저장
   ─ 화면을 탭하면 드리퍼/컵 표시 위치를 옮김 (화면 고정 좌표 — 물체를
     자동 추적하지 않으므로 폰을 거치대에 고정하고 쓰는 것을 전제로 함)
   ─ 영상은 서버에 올리지 않고 기기에만 저장. 소리는 녹음하지 않음
   ============================================================ */
import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useWakeLock } from "../../hooks/useWakeLock";

const TAIL_MS = 3500;   // 종료 후 마지막 방울·최종 추출량까지 담는 시간
const LONG_SIDE = 1280; // 녹화 해상도 (긴 변)
const FONT = "'DM Sans', sans-serif";

const isCameraSupported =
  typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
const canRecord =
  typeof MediaRecorder !== "undefined" &&
  typeof HTMLCanvasElement !== "undefined" &&
  !!HTMLCanvasElement.prototype.captureStream;

// H.264 레벨(avc1.42E01F 등)을 지정하지 말 것 — 세로로 긴 화면 비율이 레벨 한도를
// 넘으면 오류 없이 0바이트 영상이 됨. 레벨은 브라우저가 해상도에 맞춰 고르게 둠
function pickMime() {
  return ["video/mp4", "video/webm;codecs=vp9", "video/webm"]
    .find((m) => MediaRecorder.isTypeSupported(m)) || "";
}

function cameraError(err, en) {
  if (err?.name === "NotAllowedError") {
    return en
      ? "Camera access is blocked. Allow the camera in your browser's site settings."
      : "카메라 권한이 꺼져 있어요. 브라우저의 사이트 설정에서 카메라를 허용해 주세요.";
  }
  if (err?.name === "NotFoundError") return en ? "No camera found." : "사용할 수 있는 카메라가 없어요.";
  return en
    ? "Couldn't open the camera. Close other apps using it and try again."
    : "카메라를 열지 못했어요. 카메라를 쓰는 다른 앱을 닫고 다시 시도해 주세요.";
}

// ── 합성 화면 그리기 ────────────────────────────────────────────
function drawFrame(ctx, video, hud, anchor) {
  const { width: w, height: h } = ctx.canvas;
  const u = Math.min(w, h) / 360;
  const font = (size, weight = 700) => { ctx.font = `${weight} ${size * u}px ${FONT}`; };

  // 카메라 — 화면을 꽉 채우도록 가운데 기준으로 자름
  const s = Math.max(w / video.videoWidth, h / video.videoHeight);
  const vw = video.videoWidth * s, vh = video.videoHeight * s;
  ctx.drawImage(video, (w - vw) / 2, (h - vh) / 2, vw, vh);

  // 글자 뒤 음영
  const scrim = (y0, y1, height) => {
    const g = ctx.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, "rgba(20,12,8,0.72)");
    g.addColorStop(1, "rgba(20,12,8,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, Math.min(y0, y1), w, height);
  };
  scrim(0, 120 * u, 120 * u);
  scrim(h, h - 70 * u, 70 * u);

  const pad = 16 * u;
  ctx.textBaseline = "alphabetic";

  // 왼쪽 위: 시간 + 현재 단계
  ctx.textAlign = "left";
  ctx.fillStyle = "#fff";
  font(46); ctx.fillText(hud.time, pad, 52 * u);
  ctx.fillStyle = hud.color;
  ctx.beginPath(); ctx.arc(pad + 4 * u, 71 * u, 4 * u, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff";
  font(15, 600); ctx.fillText(hud.label, pad + 14 * u, 76 * u, w * 0.6);

  // 오른쪽 위: 저울 무게 + 유량
  if (hud.grams != null) {
    ctx.textAlign = "right";
    font(32); ctx.fillText(`${hud.grams.toFixed(1)}g`, w - pad, 48 * u);
    font(14, 600); ctx.fillText(`${(hud.flow || 0).toFixed(1)} g/s`, w - pad, 76 * u);
  }

  // 드리퍼/컵 표시: 모서리 괄호 + 진행 원 + 옆 글자
  const ax = anchor.x * w, ay = anchor.y * h, r = 46 * u, b = 60 * u, c = 14 * u;
  ctx.lineCap = "round";
  ctx.strokeStyle = "rgba(255,255,255,0.9)";
  ctx.lineWidth = 2.5 * u;
  ctx.beginPath();
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
    ctx.moveTo(ax + sx * b, ay + sy * (b - c));
    ctx.lineTo(ax + sx * b, ay + sy * b);
    ctx.lineTo(ax + sx * (b - c), ay + sy * b);
  });
  ctx.stroke();
  if (hud.progress != null) {
    const p = Math.min(1, Math.max(0, hud.progress));
    ctx.lineWidth = 5 * u;
    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.beginPath(); ctx.arc(ax, ay, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = p >= 1 ? "#2ecc71" : hud.color;
    if (p > 0) {
      ctx.beginPath(); ctx.arc(ax, ay, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
    }
  }
  if (hud.marker) {
    font(16);
    const tw = ctx.measureText(hud.marker).width + 20 * u, th = 28 * u;
    // 기본은 괄호 아래, 화면 밖으로 나가면 위로
    const below = ay + b + 10 * u + th < h - 44 * u;
    const ty = below ? ay + b + 10 * u : ay - b - 10 * u - th;
    const tx = Math.min(w - pad - tw, Math.max(pad, ax - tw / 2));
    ctx.fillStyle = "rgba(20,12,8,0.72)";
    ctx.fillRect(tx, ty, tw, th);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.fillText(hud.marker, tx + tw / 2, ty + 20 * u);
  }

  // 아래: 다음 단계 + 로고
  ctx.fillStyle = "#fff";
  if (hud.next) {
    ctx.textAlign = "left";
    font(14, 600); ctx.fillText(hud.next, pad, h - 18 * u, w * 0.65);
  }
  ctx.textAlign = "right";
  font(12); ctx.fillText("BREWLOG", w - pad, h - 18 * u);
}

const btnStyle = {
  flex: 1, minHeight: "48px", padding: "0 12px", borderRadius: "10px", border: "none",
  fontFamily: FONT, fontSize: "0.95rem", fontWeight: 700, color: "#fff", cursor: "pointer",
};
const ghostBtn = { ...btnStyle, background: "transparent", border: "1px solid rgba(255,255,255,0.45)" };

// ── 타이머 안에 넣는 열기 버튼 ─────────────────────────────────
export function ArCameraButton({ onClick, lang }) {
  if (!isCameraSupported) return null;
  return (
    <button type="button" className="timer-reset" onClick={onClick}
      style={{ width: "100%", flex: "none", marginTop: "8px" }}>
      {lang === "en" ? "Record with AR camera" : "AR 카메라로 기록"}
    </button>
  );
}

// ─────────────────────────────────────────────────────────────────
export default function BrewArCamera({ hud, actions, onRetake, onClose, lang }) {
  const en = lang === "en";
  const [status, setStatus] = useState("opening"); // opening | ready | error
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recFailed, setRecFailed] = useState(!canRecord);
  const [result, setResult] = useState(null); // { url, file }
  const [placed, setPlaced] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const hudRef = useRef(hud);
  const anchorRef = useRef({ x: 0.5, y: 0.58 });
  const recorderRef = useRef(null);
  const tailRef = useRef(null);

  useWakeLock(!result);
  useEffect(() => { hudRef.current = hud; }, [hud]);

  // ── 카메라 열기 ───────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    let stream = null;
    const video = videoRef.current;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        stream.getVideoTracks()[0].addEventListener("ended", () => {
          if (cancelled) return;
          // 다른 앱이 카메라를 가져간 경우 — 지금까지 찍은 영상은 살림
          if (recorderRef.current?.state === "recording") recorderRef.current.stop();
          setError(cameraError(null, en));
          setStatus("error");
        });
        video.srcObject = stream;
        await video.play();
        if (!cancelled) setStatus("ready");
      } catch (err) {
        stream?.getTracks().forEach((t) => t.stop());
        if (cancelled) return;
        setError(cameraError(err, en));
        setStatus("error");
      }
    })();
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
    };
  }, [attempt, en]);

  // ── 합성 루프 ─────────────────────────────────────────────────
  useEffect(() => {
    if (status !== "ready") return;
    const canvas = canvasRef.current, video = videoRef.current;
    const ctx = canvas.getContext("2d");
    let raf;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!video.videoWidth) return;
      // 녹화 중 크기를 바꾸면 영상이 깨지므로 녹화 전에만 화면 비율에 맞춤
      if (recorderRef.current?.state !== "recording") {
        const { clientWidth: cw, clientHeight: ch } = canvas;
        if (!cw || !ch) return;
        const k = LONG_SIDE / Math.max(cw, ch);
        const w = Math.round((cw * k) / 2) * 2, h = Math.round((ch * k) / 2) * 2;
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      }
      drawFrame(ctx, video, hudRef.current, anchorRef.current);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [status]);

  // ── 녹화 ──────────────────────────────────────────────────────
  const startRecording = useCallback(() => {
    if (recorderRef.current) return;
    try {
      const mimeType = pickMime();
      const stream = canvasRef.current.captureStream(30);
      const rec = new MediaRecorder(stream, { ...(mimeType && { mimeType }), videoBitsPerSecond: 3_000_000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      rec.onstart = () => setRecording(true);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        if (recorderRef.current !== rec) return; // 화면을 닫은 뒤
        recorderRef.current = null;
        setRecording(false);
        if (!chunks.length) { setRecFailed(true); return; }
        const type = (rec.mimeType || "video/webm").split(";")[0];
        const stamp = new Date().toLocaleString("sv").replace(/\D/g, "").slice(0, 12);
        const file = new File(chunks, `brewlog-${stamp}.${type === "video/mp4" ? "mp4" : "webm"}`, { type });
        setResult({ url: URL.createObjectURL(file), file });
      };
      recorderRef.current = rec;
      rec.start(1000);
      // 인코더가 오류 없이 멈춰 있으면 끝까지 기다리지 말고 바로 알림 (onstop → recFailed)
      setTimeout(() => { if (!chunks.length && rec.state === "recording") rec.stop(); }, 4000);
    } catch (err) {
      console.warn("[BrewArCamera] 녹화 시작 실패:", err?.message);
      recorderRef.current = null;
      queueMicrotask(() => setRecFailed(true));
    }
  }, []);

  const stopRecording = useCallback(() => {
    clearTimeout(tailRef.current);
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  // 타이머 시작/종료에 맞춰 녹화 시작/종료
  useEffect(() => {
    if (status !== "ready" || !canRecord) return;
    if (hud.running) startRecording();
    else if (recorderRef.current) tailRef.current = setTimeout(stopRecording, TAIL_MS);
    return () => clearTimeout(tailRef.current);
  }, [hud.running, status, startRecording, stopRecording]);

  // 언마운트 — 진행 중이던 녹화는 버림
  useEffect(() => () => {
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec?.state === "recording") rec.stop();
  }, []);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);

  // ── 뒤로가기 ──────────────────────────────────────────────────
  // 여기서 직접 처리. MainApp의 popstate 핸들러는 data-ar-camera가 있으면 건너뜀.
  // 닫기 버튼도 history.back()을 거쳐 같은 길로 닫음
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    const push = () => { if (!window.history.state?.arCamera) window.history.pushState({ arCamera: true }, ""); };
    push();
    const onPop = () => {
      if (recorderRef.current?.state === "recording") { push(); stopRecording(); return; }
      onCloseRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [stopRecording]);

  // ── 조작 ──────────────────────────────────────────────────────
  const place = (e) => {
    const cv = canvasRef.current, box = cv.getBoundingClientRect();
    // object-fit: contain 여백을 뺀 실제 그림 영역 기준 좌표
    const k = Math.min(box.width / cv.width, box.height / cv.height);
    const x = (e.clientX - box.left - (box.width - cv.width * k) / 2) / (cv.width * k);
    const y = (e.clientY - box.top - (box.height - cv.height * k) / 2) / (cv.height * k);
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    anchorRef.current = { x, y };
    setPlaced(true);
  };
  const save = () => {
    const a = document.createElement("a");
    a.href = result.url;
    a.download = result.file.name;
    a.click();
  };
  const share = async () => {
    try { await navigator.share({ files: [result.file] }); } catch { /* 공유 창을 닫은 경우 */ }
  };
  const canShare = !!result && !!navigator.canShare?.({ files: [result.file] });

  const note = { fontFamily: FONT, fontSize: "0.85rem", color: "#fff", lineHeight: 1.5, textAlign: "center", margin: 0 };

  return createPortal(
    <div data-ar-camera role="dialog" aria-modal="true" aria-label={en ? "AR camera" : "AR 카메라"}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "fixed", inset: 0, zIndex: 10003, background: "#140c08",
        display: "flex", flexDirection: "column",
        paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)",
      }}>
      {/* 상단 바 */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 8px 4px 16px" }}>
        <span role="status" style={{ fontFamily: FONT, fontSize: "0.85rem", fontWeight: 700, color: recording ? "#ff7b6b" : "#fff" }}>
          {recording ? (en ? "● Recording" : "● 녹화 중") : result ? (en ? "Recorded video" : "녹화한 영상") : (en ? "AR camera" : "AR 카메라")}
        </span>
        {/* 녹화 중에 누르면 영상을 먼저 마무리해 보여줌 (타이머는 계속 진행) */}
        <button type="button" onClick={recording ? stopRecording : () => window.history.back()}
          style={{ ...ghostBtn, flex: "none", minHeight: "44px", border: "none" }}>
          {recording ? (en ? "End video" : "녹화 끝내기") : (en ? "Close" : "닫기")}
        </button>
      </div>

      {/* 카메라 화면 */}
      <div style={{ position: "relative", flex: 1, minHeight: 0 }}>
        <video ref={videoRef} playsInline muted aria-hidden="true"
          style={{ position: "absolute", width: "1px", height: "1px", opacity: 0, pointerEvents: "none" }}/>
        <canvas ref={canvasRef} onPointerDown={place}
          style={{
            position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain",
            visibility: status === "ready" && !result ? "visible" : "hidden",
          }}/>
        {result && (
          <video src={result.url} controls playsInline
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }}/>
        )}
        {status !== "ready" && !result && (
          <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "16px", padding: "24px" }}>
            <p style={note}>{status === "error" ? error : (en ? "Opening the camera…" : "카메라를 여는 중…")}</p>
            {status === "error" && (
              <button type="button" style={{ ...ghostBtn, flex: "none" }}
                onClick={() => { setStatus("opening"); setAttempt((n) => n + 1); }}>
                {en ? "Try again" : "다시 시도"}
              </button>
            )}
          </div>
        )}
      </div>

      {/* 하단 조작부 */}
      <div style={{ padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: "10px" }}>
        {result ? (
          <>
            <p style={note}>{en ? "Save it now. The video isn't uploaded and is lost when you close this." : "영상은 서버에 올라가지 않아요. 닫으면 사라지니 먼저 저장해 주세요."}</p>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" onClick={save} style={{ ...btnStyle, background: "#1e8449" }}>{en ? "Save video" : "영상 저장"}</button>
              {canShare && <button type="button" onClick={share} style={ghostBtn}>{en ? "Share" : "공유"}</button>}
              <button type="button" style={ghostBtn}
                onClick={() => { setResult(null); if (!hud.running) onRetake(); }}>
                {hud.running ? (en ? "Back to camera" : "카메라로") : (en ? "Retake" : "다시 찍기")}
              </button>
            </div>
          </>
        ) : (
          <>
            {status === "ready" && recFailed && (
              <p style={note}>{en ? "This browser can't record video. The timer still works." : "이 브라우저에서는 영상 녹화가 안 돼요. 타이머 기록은 그대로 남아요."}</p>
            )}
            {status === "ready" && !recFailed && !hud.running && !recording && !placed && (
              <p style={note}>{en ? "Fix your phone in place, then tap the dripper or cup." : "폰을 고정한 뒤 화면에서 드리퍼나 컵을 탭해 주세요."}</p>
            )}
            {hud.hint && <p style={note}>{hud.hint}</p>}
            <div style={{ display: "flex", gap: "8px" }}>
              {actions.map((a) => (
                <button key={a.label} type="button" onClick={a.onClick}
                  style={a.color ? { ...btnStyle, background: a.color } : ghostBtn}>
                  {a.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
