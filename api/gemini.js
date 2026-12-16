// 제미나이 대신 호출해 주는 서버 함수 (키는 Vercel 환경변수 GEMINI_KEY 에만 보관)
const MODEL = "gemini-3.1-flash-lite";
const ALLOWED = [
  /^https:\/\/brewlog-jade\.vercel\.app$/,
  /^https:\/\/brewlog[a-z0-9-]*\.vercel\.app$/,
  /^http:\/\/localhost(:\d+)?$/,
];
const MAX_TEXT = 20000;   // 프롬프트 최대 글자 수
const MAX_TOKENS = 2048;  // 응답 최대 길이

function isAllowed(req) {
  const origin = req.headers.origin || "";
  const referer = req.headers.referer || "";
  const src = origin || (referer.match(/^https?:\/\/[^/]+/) || [""])[0];
  return ALLOWED.some(r => r.test(src));
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (origin && ALLOWED.some(r => r.test(origin))) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: { message: "Method not allowed" } });
  if (!isAllowed(req)) return res.status(403).json({ error: { message: "Forbidden" } });

  const apiKey = process.env.GEMINI_KEY;
  if (!apiKey) return res.status(500).json({ error: { message: "GEMINI_KEY not configured" } });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const contents = Array.isArray(body.contents) ? body.contents.slice(0, 4) : [];
  const textLen = JSON.stringify(contents).length;
  if (!contents.length || textLen > MAX_TEXT) {
    return res.status(400).json({ error: { message: "Invalid request" } });
  }
  const gc = body.generationConfig || {};
  const generationConfig = {
    temperature: typeof gc.temperature === "number" ? gc.temperature : 0.5,
    maxOutputTokens: Math.min(Number(gc.maxOutputTokens) || 512, MAX_TOKENS),
    thinkingConfig: { thinkingLevel: "minimal" },
  };

  try {
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({ contents, generationConfig }),
      }
    );
    const data = await r.json();
    return res.status(r.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: { message: "Gemini request failed" } });
  }
}
