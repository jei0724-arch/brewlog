/* ============================================================
   BREWLOG NOTE — src/components/recipes/ScaleSetupCard.jsx
   장비 탭 맨 위 "블루투스 저울" 카드 — 추출 전에 미리 연결·확인하는 곳
   ─ 연결 전: 3단계 체크리스트(저울 켜기 / 전용 앱 닫기 / 블루투스 켜기) + 연결 버튼(ScalePanel setup)
   ─ 연결 후: 무게가 바뀌는지 확인 안내 + 자동 연결 안내
     (앱·getDevices 지원 Chrome: "다음부터 저울만 켜면 자동" / 아니면 AutoConnectHelp로 Chrome 설정 안내)
   ─ 연결 상태는 useScale 싱글톤 → 여기서 연결해 두면 레시피 기록 타이머에서 그대로 이어짐
   ─ 접기/펼치기: 연결돼 있거나 처음이면 펼침, 접은 상태는 localStorage에 기억
   ============================================================ */
import { useState } from "react";
import ScalePanel, { AutoConnectHelp, SupportedScales } from "./ScalePanel";
import { useScale, isScaleSupported, canAutoConnect, isNativeApp } from "../../hooks/useScale";

const font = "'DM Sans',sans-serif";
const OPEN_KEY = "brewlog.scaleCard.open";

function Step({ n, children }) {
  return (
    <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
      <span style={{ flexShrink: 0, width: "18px", height: "18px", borderRadius: "50%", background: "#FDF6EF", color: "var(--latte)", fontSize: "0.62rem", fontWeight: 800, display: "inline-flex", alignItems: "center", justifyContent: "center", marginTop: "1px" }}>{n}</span>
      <span>{children}</span>
    </div>
  );
}

export default function ScaleSetupCard({ lang }) {
  const en = lang === "en";
  const s = useScale();
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(OPEN_KEY) !== "0"; } catch { return true; }
  });
  const toggle = () => {
    const v = !open; setOpen(v);
    try { localStorage.setItem(OPEN_KEY, v ? "1" : "0"); } catch { /* 저장소 막힘 */ }
  };
  const connected = s.status === "connected";
  const show = open || connected;

  return (
    <div style={{ background: "var(--foam)", border: `1px solid ${connected ? "#27ae6055" : "var(--divider)"}`, borderRadius: "12px", padding: "12px 14px", marginBottom: "22px" }}>
      <button type="button" onClick={toggle} aria-expanded={show}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: "8px", background: "none", border: "none", padding: 0, cursor: "pointer", textAlign: "left" }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={connected ? "#27ae60" : "var(--latte)"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 7l10 10-5 5V2l5 5L7 17" />
        </svg>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: "block", fontFamily: font, fontSize: "0.86rem", fontWeight: 700, color: "var(--espresso)" }}>
            {en ? "Bluetooth scale" : "블루투스 저울"}
          </span>
          <span style={{ display: "block", fontFamily: font, fontSize: "0.66rem", color: connected ? "#27ae60" : "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {connected
              ? `${en ? "Connected" : "연결됨"} · ${s.deviceName}`
              : (en ? "Connect once here before you brew" : "추출 전에 여기서 미리 연결해 두세요")}
          </span>
        </span>
        {!connected && <span style={{ fontFamily: font, fontSize: "0.8rem", color: "var(--muted)" }}>{show ? "▴" : "▾"}</span>}
      </button>

      {show && (
        <div style={{ marginTop: "10px" }}>
          {!isScaleSupported ? (
            <div style={{ fontFamily: font, fontSize: "0.72rem", lineHeight: 1.6, color: "var(--muted)" }}>
              {en
                ? "This browser can't use Bluetooth. Open Brewlog in Chrome on Android, Chrome/Edge on PC, or the Brewlog Android app."
                : "이 브라우저에서는 블루투스를 쓸 수 없어요. 안드로이드 Chrome, PC Chrome·Edge, 또는 브루로그 안드로이드 앱에서 열어 주세요."}
            </div>
          ) : (
            <>
              {!connected && s.status !== "connecting" && (
                <div style={{ display: "flex", flexDirection: "column", gap: "5px", fontFamily: font, fontSize: "0.72rem", lineHeight: 1.45, color: "var(--espresso)", marginBottom: "10px" }}>
                  <Step n="1">{en ? "Turn the scale on." : "저울 전원을 켜 주세요."}</Step>
                  <Step n="2">{en ? "Fully close the scale's own app (it holds the connection)." : "저울 전용 앱(타이모어 등)은 완전히 닫아 주세요. 켜져 있으면 연결을 붙잡고 있어요."}</Step>
                  <Step n="3">
                    {isNativeApp
                      ? (en ? "Tap Connect — the app finds the closest scale by itself." : "아래 버튼을 누르면 가장 가까운 저울을 알아서 찾아 연결해요.")
                      : (en ? "Tap Connect and pick your scale in the list." : "아래 버튼을 누르고, 뜨는 목록에서 저울 이름을 골라 주세요.")}
                  </Step>
                </div>
              )}

              <ScalePanel lang={lang} setup />

              {connected && (
                <div style={{ fontFamily: font, fontSize: "0.7rem", lineHeight: 1.55, color: "var(--espresso)", marginTop: "-2px" }}>
                  <div>{en ? "✓ Put a cup on — the number should change." : "✓ 컵을 올려 숫자가 바뀌는지 확인해 보세요."}</div>
                  <div>{en ? "✓ Recipe timers use this connection as is." : "✓ 레시피 기록 타이머에서 이 연결을 그대로 써요."}</div>
                  {canAutoConnect
                    ? <div style={{ color: "var(--muted)" }}>{en ? "Next time, just turn the scale on — it reconnects by itself." : "다음부터는 저울만 켜 두면 자동으로 연결돼요."}</div>
                    : <AutoConnectHelp en={en} />}
                </div>
              )}

              <SupportedScales en={en} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
