/* ============================================================
   BREWLOG NOTE — src/utils/googleSignIn.js
   구글 로그인 — 웹/앱 공통 진입점
   ─ 웹: signInWithPopup (기존 그대로)
   ─ 앱(Capacitor): 구글이 WebView 안 로그인을 막음(disallowed_useragent)
     → @capgo/capacitor-social-login으로 안드로이드 기본 계정 선택 창(Credential Manager)을 띄워 idToken을 받고
       Firebase signInWithCredential로 로그인 → 웹과 같은 Firebase 계정(uid)으로 이어짐
   ─ 필요한 설정: Firebase 프로젝트에 Android 앱(com.brewlognote.app) + 서명 키 SHA-1 등록,
     android/app/google-services.json, 아래 WEB_CLIENT_ID = 그 파일의 웹 클라이언트(client_type 3)
   ─ 사용자가 계정 선택 창을 닫으면 { cancelled: true } — 호출하는 쪽은 아무 안내 없이 넘어가면 됨
   ============================================================ */
import { GoogleAuthProvider, signInWithCredential, signInWithPopup } from "firebase/auth";
import { auth, googleProvider } from "../config/firebase";

const WEB_CLIENT_ID = "638702089903-bsguhe7kln50gntusg6al96dgf955qkd.apps.googleusercontent.com";
const isNative = () => typeof window !== "undefined" && !!window.Capacitor?.isNativePlatform?.();

let initPromise = null;

// 반환: Firebase UserCredential, 또는 취소 시 { cancelled: true }
export async function signInWithGoogle() {
  if (!isNative()) return signInWithPopup(auth, googleProvider);

  const { SocialLogin } = await import("@capgo/capacitor-social-login");
  if (!initPromise) {
    initPromise = SocialLogin.initialize({
      // 기본 BridgeActivity에서 권한 추가 단계가 멈추는 경우가 있어 건너뜀 — 로그인엔 idToken만 있으면 됨
      google: { webClientId: WEB_CLIENT_ID, skipAuthOnlyAuthorizationAfterSignIn: true },
    }).catch((e) => { initPromise = null; throw e; });
  }
  await initPromise;

  let res;
  try {
    res = await SocialLogin.login({ provider: "google", options: {} });
  } catch (e) {
    if (/cancel/i.test(String(e?.message || e))) return { cancelled: true };
    throw e;
  }
  const idToken = res?.result?.idToken;
  if (!idToken) throw new Error("google-no-id-token");
  return signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}
