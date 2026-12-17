/* ============================================================
   BREWLOG NOTE — src/components/recipes/ScalePanel.jsx
   블루투스 저울 연결 패널 (핸드드립 타이머 위에 표시)
   ─ 연결 전: "저울 연결" 버튼 (+ 목록에 안 보일 때 전체 기기 보기)
   ─ 연결 후: 실시간 무게 / 유량 / 배터리 + 영점 + 연결 해제
   ─ Web Bluetooth 미지원 브라우저(iOS 등)에서는 안내 문구만 표시
   ============================================================ */
import {
  useScale, isScaleSupported, connectScale, disconnectScale, tareScale,
} from "../../hooks/useScale";

const font = "'DM Sans',sans-serif";

export default function ScalePanel({ lang }) {
  const s = useScale();
  const en = lang === "en";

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
        <button type="button" disabled={connecting}
          onClick={() => connectScale({ lang })}
          style={{
            width: "100%", padding: "9px", borderRadius: "10px", border: "1px dashed var(--latte)",
            background: "#FDF6EF", color: "var(--latte)", fontFamily: font, fontSize: "0.8rem", fontWeight: 600,
            cursor: connecting ? "wait" : "pointer",
          }}>
          {connecting
            ? (en ? "Connecting…" : "연결 중…")
            : (en ? "Connect Bluetooth scale (TIMEMORE)" : "블루투스 저울 연결 (타임모어)")}
        </button>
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

  const grams = s.grams;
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
          <span style={{ fontFamily: font, fontSize: "0.72rem", color: "#2980b9", marginLeft: "10px" }}>
            {(s.flow || 0).toFixed(1)} g/s
          </span>
        </div>
        <button type="button" onClick={tareScale} style={smallBtn}>
          {en ? "Tare" : "영점"}
        </button>
      </div>
    </div>
  );
}
