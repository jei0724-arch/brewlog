/* ============================================================
   BREWLOG NOTE — src/components/feed/ShareSheet.jsx
   레시피 공유 시트 (RecipeDetailModal의 공유 버튼)
   ─ 열리자마자 공유 카드 이미지를 만들고(utils/shareCard) 미리보기로 보여 줌
   ─ 이미지가 준비된 뒤 "이미지 공유"를 누르면 그 탭에서 바로 navigator.share 호출
     → 예전엔 버튼을 누른 뒤 이미지를 만드느라 2~5초가 지나서 휴대폰 브라우저가
       "사용자 동작 없음"으로 공유 창을 막았음 (NotAllowedError → "공유에 실패했어요")
   ─ 파일 공유를 못 하는 브라우저(PC 일부·인앱 브라우저)는 "이미지 저장"(다운로드)
   ─ 공개 레시피면 "링크 공유" — 휴대폰은 공유 창, 아니면 클립보드 복사
   ─ 오류는 alert 대신 시트 안에 표시
   ============================================================ */
import { useEffect, useState } from "react";
import { renderShareCard } from "../../utils/shareCard";
import { recipeLink } from "../../utils/shareLink";

const font = "'DM Sans',sans-serif";

export default function ShareSheet({ recipe, lang, date, onClose }) {
  const en = lang === "en";
  const [card, setCard] = useState(null);     // { blob, file, link }
  const [preview, setPreview] = useState(""); // object URL
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const isPublic = recipe.isPublic !== false && !!recipe.id;
  const link = isPublic ? recipeLink(recipe.id) : "";

  useEffect(() => {
    let alive = true, url = "";
    renderShareCard(recipe, { lang, date })
      .then((c) => {
        if (!alive) return;
        url = URL.createObjectURL(c.blob);
        setCard(c); setPreview(url);
      })
      .catch((e) => { console.error("[share card]", e); if (alive) setError(en ? "Couldn't make the image." : "이미지를 만들지 못했어요."); });
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [recipe, lang, date]); // eslint-disable-line react-hooks/exhaustive-deps -- en은 lang에서 나옴

  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(""), 2500);
    return () => clearTimeout(t);
  }, [msg]);

  const canShareFile = !!card && typeof navigator.canShare === "function" && navigator.canShare({ files: [card.file] });
  const title = `${recipe.bean || ""} ${en ? "recipe" : "레시피"}`.trim();

  const shareImage = async () => {
    if (!card) return;
    try {
      await navigator.share({ files: [card.file], title, text: `${en ? "A recipe on Brewlog Note" : "Brewlog Note 레시피"}${isPublic ? `\n${link}` : ""}` });
    } catch (e) {
      if (e.name === "AbortError") return;
      console.error("[share]", e);
      setError(en ? "Sharing was blocked. Save the image instead." : "공유 창을 열지 못했어요. 이미지 저장을 이용해 주세요.");
    }
  };
  const saveImage = () => {
    if (!card) return;
    const a = document.createElement("a");
    a.href = preview; a.download = card.file.name;
    document.body.appendChild(a); a.click(); a.remove();
    setMsg(en ? "Image saved" : "이미지를 저장했어요");
  };
  const shareLink = async () => {
    if (navigator.share) {
      try { await navigator.share({ title, text: en ? "A recipe on Brewlog Note" : "Brewlog Note 레시피", url: link }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(link); setMsg(en ? "Link copied" : "링크를 복사했어요"); }
    catch { window.prompt(en ? "Copy this link" : "이 링크를 복사하세요", link); }
  };

  const btn = (primary, disabled) => ({
    flex: 1, minHeight: "48px", borderRadius: "12px", cursor: disabled ? "default" : "pointer",
    border: primary ? "none" : "1px solid var(--steam)", background: primary ? "var(--espresso)" : "var(--foam)",
    color: primary ? "var(--cream)" : "var(--espresso)", fontFamily: font, fontSize: "0.86rem", fontWeight: 700,
    opacity: disabled ? 0.45 : 1, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "7px",
  });

  return (
    <div role="dialog" aria-modal="true" aria-label={en ? "Share recipe" : "레시피 공유"}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ position: "fixed", inset: 0, zIndex: 10050, background: "rgba(20,16,14,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center" }}>
      <div style={{ width: "100%", maxWidth: "460px", maxHeight: "92dvh", background: "var(--cream)", borderRadius: "18px 18px 0 0", padding: "14px 16px calc(14px + env(safe-area-inset-bottom))", boxSizing: "border-box", display: "flex", flexDirection: "column", gap: "12px" }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          <span style={{ fontFamily: font, fontSize: "0.95rem", fontWeight: 700, color: "var(--espresso)" }}>{en ? "Share recipe" : "레시피 공유"}</span>
          <button type="button" onClick={onClose} aria-label={en ? "Close" : "닫기"}
            style={{ marginLeft: "auto", width: "40px", height: "40px", marginRight: "-8px", border: "none", background: "none", color: "var(--muted)", cursor: "pointer" }}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
          </button>
        </div>

        <div style={{ flex: 1, minHeight: "180px", overflowY: "auto", borderRadius: "12px", background: "var(--steam)", display: "flex", justifyContent: "center", alignItems: preview ? "flex-start" : "center", padding: preview ? "12px" : 0 }}>
          {preview
            ? <img src={preview} alt={en ? "Share card preview" : "공유 카드 미리보기"} style={{ width: "100%", maxWidth: "340px", borderRadius: "10px", boxShadow: "0 6px 24px rgba(0,0,0,0.18)", display: "block" }} />
            : !error && (
              <div style={{ fontFamily: font, fontSize: "0.78rem", color: "var(--muted)", display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ width: "14px", height: "14px", border: "2px solid var(--muted)", borderTopColor: "transparent", borderRadius: "50%", animation: "shareSpin 0.8s linear infinite" }} />
                {en ? "Making the image…" : "공유 이미지 만드는 중…"}
                <style>{"@keyframes shareSpin{to{transform:rotate(360deg)}}"}</style>
              </div>
            )}
        </div>

        {error && <div style={{ fontFamily: font, fontSize: "0.74rem", color: "#c0392b", textAlign: "center" }}>{error}</div>}
        {msg && <div style={{ fontFamily: font, fontSize: "0.74rem", color: "#27ae60", textAlign: "center" }}>{msg}</div>}
        {!isPublic && (
          <div style={{ fontFamily: font, fontSize: "0.68rem", color: "var(--muted)", textAlign: "center" }}>
            {en ? "Private recipe — only the image can be shared (no link)." : "비공개 레시피라 링크 없이 이미지로만 공유돼요."}
          </div>
        )}

        <div style={{ display: "flex", gap: "8px" }}>
          {canShareFile ? (
            <>
              <button type="button" onClick={saveImage} disabled={!card} style={btn(false, !card)}>{en ? "Save" : "이미지 저장"}</button>
              <button type="button" onClick={shareImage} disabled={!card} style={{ ...btn(true, !card), flex: 1.5 }}>{en ? "Share image" : "이미지 공유"}</button>
            </>
          ) : (
            <button type="button" onClick={saveImage} disabled={!card} style={btn(true, !card)}>{en ? "Save image" : "이미지 저장"}</button>
          )}
        </div>
        {isPublic && (
          <button type="button" onClick={shareLink} style={btn(false, false)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /><path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
            {navigator.share ? (en ? "Share link" : "링크 공유") : (en ? "Copy link" : "링크 복사")}
          </button>
        )}
      </div>
    </div>
  );
}
