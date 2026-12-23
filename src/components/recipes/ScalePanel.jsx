/* ============================================================
   BREWLOG NOTE — src/components/recipes/ScalePanel.jsx
   블루투스 저울 연결 패널 (핸드드립 타이머 위에 표시)
   ─ 연결 전: "저울 연결" 버튼 (+ 목록에 안 보일 때 전체 기기 보기)
   ─ 연결 후: 실시간 무게 / 유량 / 배터리 + 영점 + 연결 해제
   ─ Web Bluetooth 미지원 브라우저(iOS 등)에서는 안내 문구만 표시
   ─ 화면에 뜨면 enableAutoConnect() → 전에 연결했던 저울을 버튼 없이 자동 연결
   ─ offset: 추출 중이면 붓기 시작 때의 무게를 빼서 "부은 물의 양"으로 표시
   ─ 지원 저울 목록(SupportedScales): utils/scale/drivers.js의 DRIVERS로 그림 (베타 표시 포함)
   ─ 연결 실패: 원인별 안내(useScale errorKind) + 앱에선 "블루투스 설정 열기"/"앱 권한 설정 열기" 버튼
   ─ 타이머 화면(기본)은 간단하게: 자동 연결 설정·지원 목록 같은 도움말은 장비 탭의 ScaleSetupCard로 옮김
     (setup 이 true면 설정 카드 안에서 쓰는 것 — 이때만 아래 도움말 링크를 숨김)
   ============================================================ */
import { useEffect, useState } from "react";
import { DRIVERS } from "../../utils/scale/drivers";
import {
  useScale, isScaleSupported, connectScale, disconnectScale, tareScale, enableAutoConnect,
  isNativeApp, openBluetoothSettings, openAppSettings,
} from "../../hooks/useScale";

const font = "'DM Sans',sans-serif";
const FLAG_URL = "chrome://flags/#enable-web-bluetooth-new-permissions-backend";

// getDevices()가 꺼진 Chrome: 앱을 새로 열 때 자동 연결이 안 됨 → 켜는 방법 안내 (chrome:// 주소는 링크로 못 열어 복사)
export function AutoConnectHelp({ en }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(FLAG_URL); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* 복사 막힘 */ }
  };
  return (
    <div style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", marginTop: "4px" }}>
      {en ? "Reconnects on its own after one tap. " : "한 번 누르면 그 뒤로는 끊겨도 자동으로 다시 연결돼요. "}
      <button type="button" onClick={() => setOpen(!open)}
        style={{ background: "none", border: "none", padding: 0, color: "var(--latte)", fontFamily: font, fontSize: "0.62rem", textDecoration: "underline", cursor: "pointer" }}>
        {en ? "Connect automatically when the app opens" : "앱을 열 때부터 자동 연결하려면"}
      </button>
      {open && (
        <div style={{ textAlign: "left", marginTop: "6px", padding: "8px 10px", background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "8px", lineHeight: 1.6, color: "var(--espresso)" }}>
          <div>{en ? "1. Copy this and paste it into Chrome's address bar" : "1. 아래 주소를 복사해 Chrome 주소창에 붙여 넣기"}</div>
          <div style={{ display: "flex", gap: "6px", alignItems: "center", margin: "3px 0" }}>
            <code style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontSize: "0.6rem", background: "var(--cream)", padding: "3px 5px", borderRadius: "4px" }}>{FLAG_URL}</code>
            <button type="button" onClick={copy}
              style={{ flexShrink: 0, padding: "3px 8px", borderRadius: "6px", border: "1px solid var(--steam)", background: "var(--cream)", color: "var(--espresso)", fontFamily: font, fontSize: "0.6rem", cursor: "pointer" }}>
              {copied ? (en ? "Copied" : "복사됨") : (en ? "Copy" : "복사")}
            </button>
          </div>
          <div>{en ? "2. Set \"Use the new permissions backend for Web Bluetooth\" to Enabled, then Relaunch" : "2. 'Use the new permissions backend for Web Bluetooth'를 Enabled로 바꾸고 Relaunch(다시 시작)"}</div>
          <div>{en ? "3. Come back and tap Connect once more — after that it connects by itself" : "3. 돌아와서 저울 연결을 한 번 더 누르면, 다음부터는 앱을 열 때 자동으로 연결돼요"}</div>
        </div>
      )}
    </div>
  );
}

// 지원하는 저울 목록 — 실기 확인 전 브랜드는 "베타"
export function SupportedScales({ en }) {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", marginTop: "4px" }}>
      <button type="button" onClick={() => setOpen(!open)}
        style={{ background: "none", border: "none", padding: 0, color: "var(--muted)", fontFamily: font, fontSize: "0.62rem", textDecoration: "underline", cursor: "pointer" }}>
        {en ? "Supported scales" : "지원하는 저울 보기"}
      </button>
      {open && (
        <div style={{ textAlign: "left", marginTop: "6px", padding: "8px 10px", background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "8px", lineHeight: 1.7, color: "var(--espresso)" }}>
          {DRIVERS.map((d) => (
            <div key={d.id}>
              <b>{d.label}</b> {d.models}
              {d.beta && <span style={{ marginLeft: "5px", padding: "0 5px", borderRadius: "999px", background: "#FDF6EF", color: "var(--latte)", fontSize: "0.56rem" }}>{en ? "beta" : "베타"}</span>}
            </div>
          ))}
          <div style={{ color: "var(--muted)", marginTop: "4px" }}>
            {en
              ? "Beta: built from the published protocol, not yet tested on that scale. Close the scale's own app before connecting."
              : "베타: 공개된 통신 규격대로 만들었지만 그 저울로 직접 확인하진 못했어요. 연결 전에 저울 전용 앱은 닫아 주세요."}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ScalePanel({ lang, offset = null, setup = false }) {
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
      <div style={{ width: "100%", marginBottom: "10px", textAlign: "center" }}>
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
            : (en ? "Connect Bluetooth scale" : "블루투스 저울 연결")}
        </button>
        {connecting && s.auto && (
          <div style={{ fontFamily: font, fontSize: "0.62rem", color: "var(--muted)", marginTop: "3px" }}>
            {en ? "Tap to pick a different scale" : "다른 저울을 쓰려면 눌러서 직접 고르세요"}
          </div>
        )}
        {!connecting && (
          <button type="button" onClick={() => connectScale({ lang, showAll: true })}
            style={{ background: "none", border: "none", color: "var(--muted)", fontFamily: font, fontSize: "0.64rem", textDecoration: "underline", cursor: "pointer", marginTop: "4px" }}>
            {en ? "Scale not in the list? Show all devices" : "목록에 저울이 안 보이나요? 모든 기기 보기"}
          </button>
        )}
        {s.error && (
          <div role="alert" style={{ textAlign: "left", fontFamily: font, fontSize: "0.7rem", lineHeight: 1.5, color: "#c0392b", marginTop: "6px", padding: "7px 10px", background: "#fdf0ee", borderRadius: "8px" }}>
            {s.error}
            {isNativeApp && (s.errorKind === "bt-off" || s.errorKind === "permission" || s.errorKind === "location") && (
              <div style={{ marginTop: "5px" }}>
                <button type="button" onClick={s.errorKind === "bt-off" ? openBluetoothSettings : openAppSettings}
                  style={{ ...smallBtn, color: "#c0392b", borderColor: "#e6b0aa", background: "var(--foam)" }}>
                  {s.errorKind === "bt-off"
                    ? (en ? "Open Bluetooth settings" : "블루투스 설정 열기")
                    : (en ? "Open app settings" : "앱 권한 설정 열기")}
                </button>
              </div>
            )}
          </div>
        )}
        {!connecting && !setup && (
          <div style={{ fontFamily: font, fontSize: "0.6rem", color: "var(--muted)", marginTop: "3px" }}>
            {en ? "Trouble connecting? See Equipment › Bluetooth scale." : "연결이 어렵다면 장비 탭 › 블루투스 저울에서 미리 연결해 보세요."}
          </div>
        )}
      </div>
    );
  }

  const net = offset != null && s.grams != null;
  const grams = net ? s.grams - offset : s.grams;
  return (
    <div style={{ width: "100%", boxSizing: "border-box", marginBottom: "10px", padding: "10px 12px", background: "var(--foam)", border: "1px solid var(--divider)", borderRadius: "10px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "4px" }}>
        <span style={{ fontFamily: font, fontSize: "0.64rem", color: "#27ae60", fontWeight: 700 }}>
          ● {s.deviceName}{s.beta ? (en ? " (beta)" : " (베타)") : ""}{s.battery != null ? ` · ${en ? "battery" : "배터리"} ${s.battery}%` : ""}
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
