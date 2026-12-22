/* ============================================================
   BREWLOG NOTE — src/components/recipes/ScalePanel.jsx
   블루투스 저울 연결 패널 (핸드드립 타이머 위에 표시)
   ─ 연결 전: "저울 연결" 버튼 (+ 목록에 안 보일 때 전체 기기 보기)
   ─ 연결 후: 실시간 무게 / 유량 / 배터리 + 영점 + 연결 해제
   ─ Web Bluetooth 미지원 브라우저(iOS 등)에서는 안내 문구만 표시
   ─ 화면에 뜨면 enableAutoConnect() → 전에 연결했던 저울을 버튼 없이 자동 연결
   ─ offset: 추출 중이면 붓기 시작 때의 무게를 빼서 "부은 물의 양"으로 표시
   ============================================================ */
import { useEffect } from "react";
import {
  useScale, isScaleSupported, canAutoConnect, connectScale, disconnectScale, tareScale, enableAutoConnect,
} from "../../hooks/useScale";

const font = "'DM Sans',sans-serif";

export default function ScalePanel({ lang, offset = null }) {
  const s = useScale();
  const en = lang === "en";
  useEffect(() => (isScaleSupported ? enableAutoConnect() : undefined), []);

  if (!isScaleSupported) {
    return (
      <div style={{ fontFamily: font, fontSize: "0.66rem", color: "var(--muted)", textAlign: "center", marginBottom: "8px" }}>
        {en
          ? "Bluetooth scale: available in Chrome on Android and Chrome/Edge on PC."
          : "블루투스 저울 연결은 안드로이드 Chrome, PC Chrome·Edge에서 쓸 수 있어요."}
      </div>
    );
  }

  const connected = s.status === "connected";
  const connecting = s.status === "connecting";
  const smallBtn = {
    padding: "5px 10px", borderRadius: "999px", border: "1px solid var(--steam)",
    background: "var(--foam)", color: "var(--muted)", fontFamily: font, fontSize: "0.7rem", cursor: "pointer",
  };

  if (!connected) {
    return (
      <div style={{ marginBottom: "10px", textAlign: "center" }}>
        <button type="button" disabled={connecting && !s.auto}
          onClick={() => connectScale({ lang })}
          style={{
            width: "100%", padding: "9px", borderRadius: "10px", border: "1px dashed var(--latte)",
            background: "#FDF6EF", color: "var(--latte)", fontFamily: font, fontSize: "0.8rem", fontWeight: 600,
            cursor: connecting && !s.auto ? "wait" : "pointer",
          }}>
          {connecting && s.auto
            ? (en ? `Connecting to ${s.deviceName || "your scale"} automatically…` : `${s.deviceName || "저울"} 자동 연결 중… (저울을 켜 두세요)`)
            : connecting
            ? (en ? "Connecting…" : "연결 중…")
            : (en ? "Connect Bluetooth scale (TIMEMORE)" : "블루투스 저울 연결 (타임모어)")}
        </button>
        {connecting && s.auto && (
          <div style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", marginTop: "3px" }}>
            {en ? "Tap to pick a different scale" : "다른 저울을 쓰려면 눌러서 직접 고르세요"}
          </div>
        )}
        {!connecting && !canAutoConnect && (
          <div style={{ fontFamily: font, fontSize: "0.6rem", color: "var(--muted)", marginTop: "3px" }}>
            {en
              ? "Tap once after opening the app — it reconnects on its own after that."
              : "앱을 열 때 한 번만 누르면, 그 뒤로 끊겨도 자동으로 다시 연결돼요."}
          </div>
        )}
        {!connecting && (
          <button type="button" onClick={() => connectScale({ lang, showAll: true })}
            style={{ background: "none", border: "none", color: "var(--muted)", fontFamily: font, fontSize: "0.64rem", textDecoration: "underline", cursor: "pointer", marginTop: "4px" }}>
            {en ? "Scale not in the list? Show all devices" : "목록에 저울이 안 보이나요? 모든 기기 보기"}
          </button>
        )}
        {s.error && (
          <div style={{ fontFamily: font, fontSize: "0.7rem", color: "#c0392b", marginTop: "4px" }}>{s.error}</div>
        )}
      </div>
    );
  }

  const net = offset != null && s.grams != null;
  const grams = net ? s.grams - offset : s.grams;
  return (
    <div style={{ marginBottom: "10px", padding: "10px 12px", background: "var(--cream)", border: "1px solid var(--divider)", borderRadius: "10px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "4px" }}>
        <span style={{ fontFamily: font, fontSize: "0.64rem", color: "#27ae60", fontWeight: 700 }}>
          ● {s.deviceName}{s.battery != null ? ` · ${en ? "battery" : "배터리"} ${s.battery}%` : ""}
        </span>
        <button type="button" onClick={disconnectScale}
          style={{ background: "none", border: "none", color: "var(--muted)", fontFamily: font, fontSize: "0.64rem", cursor: "pointer" }}>
          {en ? "Disconnect" : "연결 해제"}
        </button>
      </div>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between" }}>
        <div>
          <span style={{ fontFamily: font, fontSize: "1.8rem", fontWeight: 700, color: "var(--espresso)" }}>
            {grams == null ? "—" : grams.toFixed(1)}
          </span>
          <span style={{ fontFamily: font, fontSize: "0.9rem", color: "var(--muted)", marginLeft: "3px" }}>g</span>
          {net && (
            <span style={{ fontFamily: font, fontSize: "0.6rem", color: "var(--muted)", marginLeft: "4px" }}>
              {en ? "poured" : "부은 물"}
            </span>
          )}
          <span style={{ fontFamily: font, fontSize: "0.72rem", color: "#2980b9", marginLeft: "10px" }}>
            {(s.flow || 0).toFixed(1)} g/s
          </span>
        </div>
        {/* 추출 중 영점을 바꾸면 기록 기준이 틀어지므로 숨김 */}
        {!net && (
          <button type="button" onClick={tareScale} style={smallBtn}>
            {en ? "Tare" : "영점"}
          </button>
        )}
      </div>
    </div>
  );
}
