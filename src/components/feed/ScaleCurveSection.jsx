/* ============================================================
   BREWLOG NOTE — src/components/feed/ScaleCurveSection.jsx
   레시피 상세의 저울 곡선 + 다른 기록과 비교
   ─ 비교 후보: 같은 작성자 또는 지금 보는 사람의 기록 중 저울 곡선이 있는 것
     (같은 메뉴 먼저, 최신순)
   ─ 기본 비교 대상: 같은 작성자·같은 메뉴의 바로 이전 기록
   ============================================================ */
import { useMemo, useState } from "react";
import ScaleCurveChart, { CurveDiff } from "./ScaleCurveChart";

const font = "'DM Sans',sans-serif";
const hasCurve = (r) => r?.scaleCurve?.weights?.length > 1;
const ts = (r) => r?.createdAt?.seconds || 0;

export default function ScaleCurveSection({ recipe, allRecipes = [], currentUid, stageEnds = [], lang }) {
  const en = lang === "en";
  const candidates = useMemo(() => (
    allRecipes
      .filter((r) => r.id !== recipe.id && hasCurve(r) && (r.uid === recipe.uid || r.uid === currentUid))
      .sort((a, b) => (b.menuId === recipe.menuId) - (a.menuId === recipe.menuId) || ts(b) - ts(a))
      .slice(0, 8)
  ), [allRecipes, recipe.id, recipe.uid, recipe.menuId, currentUid]);

  const defaultId = useMemo(() => {
    const prev = candidates
      .filter((r) => r.uid === recipe.uid && r.menuId === recipe.menuId && ts(r) < ts(recipe))
      .sort((a, b) => ts(b) - ts(a))[0];
    return prev?.id || null;
  }, [candidates, recipe]);

  const [picked, setPicked] = useState(undefined); // undefined = 기본값 사용, null = 비교 안 함
  const compareId = picked === undefined ? defaultId : picked;
  const other = candidates.find((r) => r.id === compareId) || null;

  if (!hasCurve(recipe)) return null;

  const dateOf = (r) => r.createdAt?.toDate?.()?.toLocaleDateString(en ? "en-US" : "ko-KR", { month: "numeric", day: "numeric" }) || "";
  const nameOf = (r) => `${r.bean || r.menuLabel || ""}${r.uid !== recipe.uid ? (en ? " (mine)" : " (내 기록)") : ""}`;
  const chip = (active) => ({
    flex: "0 0 auto", maxWidth: "180px", minHeight: "36px", padding: "6px 10px", borderRadius: "8px", cursor: "pointer", textAlign: "left",
    border: `1px solid ${active ? "var(--espresso)" : "var(--steam)"}`,
    background: active ? "var(--espresso)" : "var(--foam)", color: active ? "var(--cream)" : "var(--espresso)",
    fontFamily: font, fontSize: "0.72rem", lineHeight: 1.3,
  });

  return (
    <div style={{ marginBottom: "1rem" }}>
      <ScaleCurveChart
        curve={recipe.scaleCurve}
        compare={other?.scaleCurve || null}
        stageEnds={stageEnds}
        labels={{ main: en ? "This recipe" : "이 기록", compare: other ? `${nameOf(other)} · ${dateOf(other)}` : "" }}
        lang={lang}
      />
      {other && <CurveDiff curve={recipe.scaleCurve} compare={other.scaleCurve} lang={lang} />}

      {candidates.length > 0 && (
        <div style={{ minWidth: 0 }}>
          <div style={{ fontFamily: font, fontSize: "0.68rem", color: "var(--muted)", marginBottom: "6px" }}>
            {en ? "Compare with another brew" : "다른 기록과 비교"}
          </div>
          <div className="hscroll" style={{ display: "flex", gap: "6px", overflowX: "auto", scrollbarWidth: "none", paddingBottom: "2px" }}>
            <button type="button" onClick={() => setPicked(null)} style={chip(!other)}>
              {en ? "None" : "비교 안 함"}
            </button>
            {candidates.map((r) => (
              <button key={r.id} type="button" onClick={() => setPicked(r.id)} style={chip(other?.id === r.id)}>
                <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(r)}</div>
                <div style={{ opacity: 0.7, whiteSpace: "nowrap" }}>{dateOf(r)} · {r.gram}g → {r.espressoMl}ml</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
