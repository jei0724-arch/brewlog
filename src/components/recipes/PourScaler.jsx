/* ============================================================
   BREWLOG NOTE — src/components/recipes/PourScaler.jsx
   핸드드립 레시피 양 바꾸기 (gota.cafe 푸어 계산기 참고)
   ─ 쓰는 곳: components/modals/RecipeModal.jsx — 푸어 단계 목록 아래
   ─ 원두량(g)과 비율(1:x)을 바꾸면 모든 단계의 누적 물량을 같은 배율로 늘리거나 줄임
     (시간은 그대로 — 물량만 바뀜). 적용하면 onApply({ gram, stages })
   ─ 데이터: gram = form.gram(문자열), stages = form.pourStages [{ time, amount(누적, 문자열), label, desc }]
   ─ 단계 물량이 있고 원두량이 입력돼 있을 때만 보임
   ============================================================ */
import { useState } from "react";

const font = "'DM Sans',sans-serif";
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

export default function PourScaler({ gram, stages, onApply, lang }) {
  const en = lang === "en";
  const dose = num(gram);
  const amounts = (stages || []).map((s) => num(s.amount));
  const final = Math.max(0, ...amounts);
  const curRatio = dose > 0 && final > 0 ? Math.round((final / dose) * 10) / 10 : 0;
  const [open, setOpen] = useState(false);
  const [newDose, setNewDose] = useState("");
  const [newRatio, setNewRatio] = useState("");
  if (dose <= 0 || final <= 0) return null;

  const d = num(newDose) || dose;
  const r = num(newRatio) || curRatio;
  const newFinal = Math.round(d * r);
  const factor = newFinal / final;
  const changed = Math.abs(factor - 1) > 0.001 || d !== dose;
  const close = () => { setOpen(false); setNewDose(""); setNewRatio(""); };
  const apply = () => {
    onApply({
      gram: String(Math.round(d * 10) / 10),
      stages: stages.map((s) => (num(s.amount) > 0 ? { ...s, amount: String(Math.round(num(s.amount) * factor)) } : s)),
    });
    close();
  };
  const input = {
    width: "64px", padding: "6px 8px", border: "1px solid var(--steam)", borderRadius: "6px", background: "var(--cream)",
    color: "var(--espresso)", fontFamily: font, fontSize: "0.82rem", textAlign: "center",
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}
        style={{ width: "100%", padding: "8px", marginBottom: "8px", border: "1px solid var(--divider)", borderRadius: "8px", background: "var(--foam)", cursor: "pointer", fontFamily: font, fontSize: "0.76rem", color: "var(--espresso)" }}>
        {en ? `Scale this recipe (now ${dose}g · 1:${curRatio})` : `레시피 양 바꾸기 (지금 ${dose}g · 1:${curRatio})`}
      </button>
    );
  }
  return (
    <div style={{ marginBottom: "8px", padding: "10px 12px", border: "1px solid var(--divider)", borderRadius: "8px", background: "var(--foam)", fontFamily: font }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", fontSize: "0.74rem", color: "var(--muted)" }}>
        <label>{en ? "Dose" : "원두"}{" "}
          <input type="number" inputMode="decimal" min="1" value={newDose} placeholder={String(dose)}
            onChange={(e) => setNewDose(e.target.value)} style={input} /> g
        </label>
        <label>{en ? "Ratio" : "비율"} 1:{" "}
          <input type="number" inputMode="decimal" min="1" step="0.1" value={newRatio} placeholder={String(curRatio)}
            onChange={(e) => setNewRatio(e.target.value)} style={input} />
        </label>
      </div>
      <div style={{ marginTop: "8px", fontSize: "0.72rem", color: "var(--espresso)", lineHeight: 1.6 }}>
        {en ? "Water" : "물"} {final}g → <b>{newFinal}g</b>
        <span style={{ color: "var(--muted)" }}>
          {" · "}{stages.filter((s) => num(s.amount) > 0).map((s) => Math.round(num(s.amount) * factor)).join(" / ")}g
        </span>
      </div>
      <div style={{ display: "flex", gap: "6px", marginTop: "8px" }}>
        <button type="button" onClick={apply} disabled={!changed || newFinal <= 0}
          style={{ flex: 1, padding: "7px", borderRadius: "6px", border: "none", background: changed ? "var(--latte)" : "var(--steam)", color: "#fff", fontFamily: font, fontSize: "0.76rem", fontWeight: 600, cursor: changed ? "pointer" : "default" }}>
          {en ? "Apply" : "적용"}
        </button>
        <button type="button" onClick={close}
          style={{ padding: "7px 12px", borderRadius: "6px", border: "1px solid var(--steam)", background: "none", color: "var(--muted)", fontFamily: font, fontSize: "0.76rem", cursor: "pointer" }}>
          {en ? "Cancel" : "취소"}
        </button>
      </div>
    </div>
  );
}
