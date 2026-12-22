/* ============================================================
   BREWLOG NOTE — src/components/recipes/AutoStopOptions.jsx
   타이머 자동 종료 옵션 칩 (에스프레소 Timer / 핸드드립 HandDripTimer 공용)
   ─ options: [{ key, label, on, onToggle, disabled?, hint? }] — 각각 따로 켜고 끔
   ─ 켜짐/꺼짐 저장은 hooks/usePersistedFlag
   ============================================================ */
const font = "'DM Sans',sans-serif";

export default function AutoStopOptions({ title, options, note }) {
  const shown = options.filter(Boolean);
  if (!shown.length) return null;
  return (
    <div style={{ textAlign: "center", marginBottom: "8px", fontFamily: font }}>
      {title && (
        <div style={{ fontSize: "0.6rem", color: "var(--muted)", marginBottom: "4px", letterSpacing: "0.04em" }}>{title}</div>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", justifyContent: "center" }}>
        {shown.map((o) => {
          const on = o.on && !o.disabled;
          return (
            <button key={o.key} type="button" aria-pressed={on} disabled={o.disabled}
              onClick={() => o.onToggle(!o.on)} title={o.hint || undefined}
              style={{
                display: "inline-flex", alignItems: "center", gap: "6px", padding: "6px 10px", minHeight: "32px",
                borderRadius: "999px", fontFamily: font, fontSize: "0.68rem", fontWeight: 600,
                border: `1px solid ${on ? "#27ae60" : "var(--steam)"}`,
                background: on ? "#eefaf1" : "var(--foam)",
                color: on ? "#1e8449" : "var(--muted)",
                cursor: o.disabled ? "not-allowed" : "pointer", opacity: o.disabled ? 0.5 : 1,
              }}>
              <span aria-hidden="true" style={{
                width: "12px", height: "12px", borderRadius: "3px", flexShrink: 0,
                border: `1.5px solid ${on ? "#27ae60" : "var(--steam)"}`, background: on ? "#27ae60" : "transparent",
                color: "#fff", fontSize: "9px", lineHeight: "10px", textAlign: "center",
              }}>{on ? "✓" : ""}</span>
              {o.label}
            </button>
          );
        })}
      </div>
      {note && <div style={{ fontSize: "0.62rem", color: "var(--muted)", marginTop: "4px" }}>{note}</div>}
    </div>
  );
}
