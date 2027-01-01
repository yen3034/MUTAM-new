import { NextRequest, NextResponse } from "next/server";
import { createSign } from "node:crypto";
import { detectIntent } from "@/lib/core/request-routing";
import { checkRequestPolicy } from "@/lib/core/policy";
import {
  MODIFICATION_BASE_BRANCH,
  checkGeneratedCode,
  isModificationPath,
} from "@/lib/core/modification";

export const runtime = "nodejs";

const GITHUB_API = "https://api.github.com";
const REPOSITORY = "yen3034/MUTAM-new";

function githubHeaders(token: string) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };
}

async function githubJson(url: string, token: string, init?: RequestInit) {
  const headers = new Headers(githubHeaders(token));
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  const response = await fetch(url, { ...init, headers, cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = typeof data?.message === "string" ? data.message : `GitHub request failed (${response.status}).`;
    throw new Error(message);
  }
  return data;
}

function base64Url(value: string | Buffer) {
  return Buffer.from(value).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function getGitHubToken() {
  const appId = process.env.MUTAM_GITHUB_APP_ID;
  const installationId = process.env.MUTAM_GITHUB_INSTALLATION_ID;
  const privateKeyValue = process.env.MUTAM_GITHUB_PRIVATE_KEY;
  if (appId && installationId && privateKeyValue) {
    const now = Math.floor(Date.now() / 1000);
    const header = base64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = base64Url(JSON.stringify({ iat: now - 30, exp: now + 540, iss: appId }));
    const unsigned = `${header}.${payload}`;
    const privateKey = privateKeyValue.replace(/\\n/g, "\n");
    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();
    const jwt = `${unsigned}.${signer.sign(privateKey, "base64url")}`;
    const response = await fetch(`${GITHUB_API}/app/installations/${encodeURIComponent(installationId)}/access_tokens`, {
      method: "POST",
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${jwt}`, "X-GitHub-Api-Version": "2022-11-28" },
      cache: "no-store"
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || typeof data?.token !== "string") {
      throw new Error(typeof data?.message === "string" ? data.message : `Could not obtain the MUTAM GitHub App installation token (${response.status}).`);
    }
    return data.token as string;
  }
  const legacyToken = process.env.GITHUB_TOKEN;
  if (legacyToken) return legacyToken;
  throw new Error("GitHub App credentials are not configured. Add MUTAM_GITHUB_APP_ID, MUTAM_GITHUB_INSTALLATION_ID and MUTAM_GITHUB_PRIVATE_KEY in Vercel Preview.");
}

async function readFile(path: string, token: string) {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  const data = await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/contents/${encoded}?ref=${MODIFICATION_BASE_BRANCH.split("/").map(encodeURIComponent).join("/")}`, token);
  if (data?.type !== "file" || typeof data.content !== "string" || typeof data.sha !== "string") {
    throw new Error(`MUTAM could not read ${path} from the development branch.`);
  }
  return {
    sha: data.sha as string,
    content: Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8")
  };
}

function parseModelJson(text: string) {
  const cleaned = text.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  return JSON.parse(cleaned) as { path?: unknown; content?: unknown; summary?: unknown };
}

// Immutable snapshot of MUTAM's original ivory-and-sage interface.
// Restore requests use this exact file instead of asking the model to guess the old design.
const ORIGINAL_DEFAULT_CSS = ":root {\n  --background: #F7F4EA;\n  --foreground: #242424;\n  --muted: #858585;\n  --accent: #9ABF8D;\n  --border: #e7e7e7;\n  --font: Arial, Helvetica, sans-serif;\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; min-height: 100%; background: var(--background); color: var(--foreground); font-family: var(--font); }\nbody { min-height: 100dvh; }\nbutton, textarea { font: inherit; }\nbutton { color: inherit; }\n.app-shell { min-height: 100dvh; display: flex; flex-direction: column; background: var(--background); }\n.app-header { height: 64px; flex: none; display: flex; align-items: center; justify-content: flex-start; gap: 20px; padding: 0 16px; }\n.app-logo { display: block; width: 108px; height: auto; filter: brightness(0); }\n.menu-toggle { width: 36px; height: 36px; flex: none; display: grid; place-items: center; padding: 7px; border: 0; border-radius: 9px; background: transparent; color: #242424; cursor: pointer; }\n.menu-toggle:hover, .menu-close:hover { background: #f2f2f2; }\n.menu-toggle svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }\n.menu-backdrop { position: fixed; z-index: 10; inset: 0; background: rgba(0,0,0,.22); animation: menu-fade .18s ease-out; }\n.side-menu { position: absolute; inset: 0 auto 0 0; width: min(320px, calc(100vw - 54px)); display: flex; flex-direction: column; padding: 18px 14px 14px; background: #fff; box-shadow: 8px 0 28px rgba(0,0,0,.12); animation: menu-slide .22s ease-out; }\n.side-menu-top { display: flex; align-items: center; justify-content: space-between; padding: 0 4px 20px 10px; }\n.side-menu-logo { display: block; width: 82px; height: auto; filter: brightness(0); }\n.menu-close { width: 34px; height: 34px; border: 0; border-radius: 8px; background: transparent; font-size: 25px; line-height: 1; cursor: pointer; }\n.menu-new-chat { width: 100%; min-height: 44px; display: flex; align-items: center; gap: 12px; padding: 0 11px; border: 1px solid #e8e8e8; border-radius: 11px; background: #fff; text-align: left; font-size: 14px; cursor: pointer; }\n.menu-new-chat:hover, .menu-history-item:hover { background: #f5f5f5; }\n.menu-new-chat svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; }\n.menu-section-label { margin: 25px 10px 9px; color: #888; font-size: 11px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase; }\n.menu-history { min-height: 0; flex: 1; overflow-y: auto; }\n.menu-history-item { width: 100%; overflow: hidden; padding: 11px 10px; border: 0; border-radius: 9px; background: transparent; color: #333; text-align: left; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; cursor: pointer; }\n.menu-empty-history { padding: 0 10px; color: #999; font-size: 12px; line-height: 1.5; }\n.menu-footer { padding: 13px 10px 4px; border-top: 1px solid #eee; color: #999; font-size: 11px; }\n@keyframes menu-fade { from { opacity: 0; } to { opacity: 1; } }\n@keyframes menu-slide { from { transform: translateX(-100%); } to { transform: translateX(0); } }\n.chat-area { width: min(760px, 100%); flex: 1; min-height: 0; margin: 0 auto; padding: 28px 28px 170px; display: flex; flex-direction: column; }\n.welcome { margin: auto 0; text-align: center; padding-bottom: 28px; }\n.welcome h1 { margin: 0; font-size: clamp(24px, 4vw, 32px); font-weight: 500; letter-spacing: -1px; }\n.welcome p { margin: 13px 0 0; color: var(--muted); font-size: 15px; }\n.messages { width: 100%; margin-top: auto; }\n.message { display: flex; width: 100%; margin: 24px 0; }\n.message.user { justify-content: flex-end; }\n.message.user .message-text { max-width: min(80%, 560px); padding: 12px 17px; border-radius: 20px; background: #9ABF8D; color: #172016; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }\n.message.assistant { justify-content: flex-start; }\n.message.assistant .message-text { width: 100%; padding: 2px 0; color: #292929; line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }\n.composer-area { position: fixed; z-index: 2; bottom: 0; left: 0; right: 0; padding: 18px 24px 14px; background: linear-gradient(to bottom, transparent, var(--background) 22%); }\n.composer { width: min(760px, 100%); min-height: 62px; margin: 0 auto; display: flex; align-items: center; gap: 12px; padding: 13px 14px 11px 19px; border: 1px solid #dedede; border-radius: 22px; background: #fff; box-shadow: 0 2px 12px rgba(0,0,0,.045); }\n.composer:focus-within { border-color: #b8b8b8; }\n.composer textarea { flex: 1; min-width: 0; resize: none; outline: none; border: 0; background: transparent; color: #242424; font-size: 15px; line-height: 1.5; min-height: 25px; max-height: 160px; padding: 0; }\n.composer textarea::placeholder { color: #999; }\n.composer button { width: 34px; height: 34px; flex: none; display: flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 50%; background: #9ABF8D; color: #172016; font-size: 22px; line-height: 1; cursor: pointer; }\n.composer button:disabled { opacity: .45; cursor: default; }\n.disclaimer { margin: 10px auto 0; text-align: center; color: #999; font-size: 11px; }\n.typing { display: flex; gap: 5px; padding: 8px 0; }\n.typing i { width: 6px; height: 6px; background: #999; border-radius: 50%; animation: pulse 1s infinite ease-in-out; }\n.typing i:nth-child(2) { animation-delay: .15s; }\n.typing i:nth-child(3) { animation-delay: .3s; }\n@keyframes pulse { 0%,70%,100% { opacity: .3; transform: translateY(0); } 35% { opacity: 1; transform: translateY(-4px); } }\n.error-message { margin: 16px 0; color: #a33; font-size: 13px; }\n@media (max-width: 600px) {\n  .app-header { height: 56px; gap: 14px; padding: 0 10px; }\n  .app-logo { width: 92px; }\n  .chat-area { padding: 20px 17px 150px; }\n  .welcome h1 { font-size: 25px; }\n  .composer-area { padding: 12px 12px 10px; }\n  .composer { min-height: 58px; border-radius: 20px; }\n  .message.user .message-text { max-width: 88%; }\n}\n\n\n.modification-review { width: min(760px, 100%); margin: 0 auto 14px; padding: 16px; border: 1px solid #d9e2d5; border-radius: 16px; background: #fbfdf9; color: #242424; }\n.modification-review-heading { font-size: 14px; font-weight: 600; }\n.modification-review p { margin: 8px 0; font-size: 14px; line-height: 1.5; }\n.modification-file { margin: 8px 0 12px; color: #666; font-size: 12px; }\n.modification-file code { color: #333; }\n.modification-review details { margin: 10px 0; }\n.modification-review summary { cursor: pointer; color: #555; font-size: 13px; }\n.modification-review pre { max-height: 220px; overflow: auto; padding: 12px; border-radius: 9px; background: #f1f1f1; color: #333; font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }\n.modification-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }\n.modification-actions button { min-height: 36px; padding: 8px 12px; border-radius: 10px; border: 1px solid #d7d7d7; font-size: 12px; cursor: pointer; }\n.modification-actions .approve-change { border-color: #9ABF8D; background: #9ABF8D; color: #172016; }\n.modification-actions .reject-change { background: #fff; color: #333; }\n.modification-actions button:disabled { opacity: .5; cursor: default; }\n.modification-review small { display: block; margin-top: 10px; color: #777; font-size: 11px; line-height: 1.4; }\n.modification-status { width: min(760px, 100%); margin: 0 auto 12px; color: #536b4b; font-size: 12px; }\n\n.owner-access-input { display: block; width: 100%; min-height: 40px; margin: 10px 0; padding: 9px 11px; border: 1px solid #d7d7d7; border-radius: 9px; background: #fff; color: #242424; font-size: 14px; outline: none; }\n.owner-access-input:focus { border-color: #9ABF8D; }\n.modification-status a { color: #536b4b; text-decoration: underline; }\n";

function isRestoreDefaultRequest(value: string) {
  return /\b(?:original|default)\b/i.test(value) && /\b(?:back|restore|return|revert|reset|change|switch|set|go)\b/i.test(value);
}

async function propose(requestText: string, token: string) {
  const [page, styles] = await Promise.all([
    readFile("app/page.tsx", token),
    readFile("app/globals.css", token)
  ]);
  const prompt = `Prepare ONE small, safe change to the MUTAM user interface based on this request:
${requestText}

You may change exactly one of these files: app/page.tsx or app/globals.css.
Choose the smallest suitable change and make the requested visual result clearly visible in the running interface.
For background colour requests, update every relevant shared background surface in app/globals.css (including html/body, .app-shell, and the composer-area gradient) so the requested colour is actually visible; keep text readable and preserve the accent colour unless asked otherwise.
Treat feature names as requests for working capabilities, not decorative visuals. Infer the normal user expectation and implement actual behaviour: connect controls to real event handlers, state, browser capabilities, or existing application APIs. A microphone means real speech-to-text; search means accepting a query and performing a search; image upload means opening a file picker and handling the selected image; dark mode means a working theme toggle; settings means opening usable settings. Never add a button, icon, toggle, animation, or placeholder that merely looks functional. Never insert fake/demo output to simulate a capability.\nBefore generating code, identify the intended outcome, triggering interaction, actual behaviour, and how success or unsupported capability is communicated. Implement these parts for feature requests.\nThe permitted scope remains exactly one file: app/page.tsx or app/globals.css. Use app/page.tsx for behaviour and app/globals.css for appearance. Do not claim a capability is implemented if it requires an unavailable API, backend route, dependency, credential, or additional file. If it cannot genuinely work within the permitted scope, do not create a fake control; clearly explain the limitation in the summary. Do not change unrelated features.
Preserve the existing logo, layout and behaviour unless the user explicitly asks to change them.
Do not add external network requests, new storage access, analytics, tracking, authentication changes, API routes, secrets, or dependencies. A normal link to https://chatgpt.com is allowed only when the user explicitly asks for it. Do not add other external links.
Return JSON only with exactly these fields: {"path":"app/page.tsx or app/globals.css","content":"the complete replacement file as a JSON string","summary":"one short sentence describing the change"}.
The content field must contain the ENTIRE replacement file, not a diff. Do not use markdown fences.

CURRENT app/page.tsx:
${page.content}

CURRENT app/globals.css:
${styles.content}`;

  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_3;
  if (!apiKey) throw new Error("Gemini is not configured. Add GEMINI_API_KEY or GEMINI_API_3 in Vercel Preview.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.15, maxOutputTokens: 8000, responseMimeType: "application/json" }
    }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || `Gemini could not prepare the change (${response.status}).`);
  const text = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty modification proposal.");
  const parsed = parseModelJson(text);
  if (typeof parsed.path !== "string" || !isModificationPath(parsed.path) || typeof parsed.content !== "string") {
    throw new Error("Gemini returned a file or format that MUTAM does not allow.");
  }
  if (parsed.content.length > 60_000) throw new Error("The proposed file is too large for this first version.");
  const base = parsed.path === "app/page.tsx" ? page : styles;
  if (parsed.content === base.content) throw new Error("Gemini did not make a change to the selected file. Please try describing the requested result more specifically.");
  const codeIssue = checkGeneratedCode(parsed.content, base.content);
  if (codeIssue) throw new Error(codeIssue);
  const outputPolicy = checkRequestPolicy(parsed.content);
  if (!outputPolicy.allowed) throw new Error("The proposed code did not pass MUTAM's safety checks.");
  return {
    path: parsed.path,
    baseSha: base.sha,
    content: parsed.content,
    baseContent: base.content,
    summary: typeof parsed.summary === "string" ? parsed.summary.slice(0, 240) : "A proposed interface change."
  };
}


export async function GET() {
  // Safe, read-only diagnostics for the isolated testing preview. Never return secrets.
  if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== MODIFICATION_BASE_BRANCH) {
    return NextResponse.json({ error: "Diagnostics are available only on the MUTAM testing preview." }, { status: 403 });
  }
  const checks: Record<string, unknown> = {
    modificationEnabled: process.env.MUTAM_MODIFICATIONS_ENABLED === "true",
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GEMINI_API_3),
    githubAppConfigured: Boolean(process.env.MUTAM_GITHUB_APP_ID && process.env.MUTAM_GITHUB_INSTALLATION_ID && process.env.MUTAM_GITHUB_PRIVATE_KEY),
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"
  };
  try {
    const token = await getGitHubToken();
    await readFile("app/page.tsx", token);
    checks.github = { ok: true, repositoryRead: true };
  } catch (error) {
    checks.github = { ok: false, error: error instanceof Error ? error.message : "GitHub diagnostic failed." };
  }
  try {
    const key = process.env.GEMINI_API_KEY || process.env.GEMINI_API_3;
    if (!key) throw new Error("GEMINI_API_KEY and GEMINI_API_3 are both missing.");
    const model = String(checks.model);
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "Reply with exactly OK." }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 8 }
      }),
      cache: "no-store"
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      checks.gemini = { ok: false, status: response.status, error: data?.error?.message || "Gemini request failed." };
    } else {
      const reply = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("").trim();
      checks.gemini = { ok: Boolean(reply), status: response.status, reply: reply || "No text returned." };
    }
  } catch (error) {
    checks.gemini = { ok: false, error: error instanceof Error ? error.message : "Gemini diagnostic failed." };
  }
  const passed = Boolean((checks.github as {ok?:boolean})?.ok && (checks.gemini as {ok?:boolean})?.ok && checks.modificationEnabled);
  return NextResponse.json({ ok: passed, checks });
}

type InstantTheme = {
  backgroundColor: string; foregroundColor: string; accentColor: string; mutedColor: string;
  surfaceColor: string; surfaceTextColor: string; borderColor: string;
  userBubbleColor: string; userBubbleTextColor: string; assistantTextColor: string;
  composerColor: string; composerTextColor: string; backgroundSecondaryColor: string;
  backgroundMode: "solid" | "gradient"; surfaceMode: "solid" | "glass";
  shadowMode: "none" | "soft" | "glow"; fontFamily: "arial" | "modern" | "monospace" | "serif";
  cornerStyle: "sharp" | "soft" | "round"; summary: string;
};

async function createInstantTheme(requestText: string): Promise<InstantTheme> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GEMINI_API_3;
  if (!apiKey) throw new Error("Gemini is not configured.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const prompt = "You are MUTAM's universal interface design interpreter. Interpret the complete intent of this natural-language design request and return a coordinated design system for the existing chat interface. Do not merely change the background colour. Account for the requested aesthetic, palette, typography, panels, borders, corners, shadows, gradient treatment and readability. References such as Jarvis, holographic, futuristic, minimal, luxury, retro terminal, paper and glass are design directions; translate them into a coherent complete visual result. Preserve layout and working controls unless explicitly asked otherwise. Explicit colour instructions take priority. This operation styles the interface only; do not claim to generate subject images.\n\nUSER REQUEST:\n" + requestText + "\n\nReturn JSON only with exactly these fields: backgroundColor, foregroundColor, accentColor, mutedColor, surfaceColor, surfaceTextColor, borderColor, userBubbleColor, userBubbleTextColor, assistantTextColor, composerColor, composerTextColor, backgroundSecondaryColor (each a six-digit #RRGGBB colour); backgroundMode (solid|gradient); surfaceMode (solid|glass); shadowMode (none|soft|glow); fontFamily (arial|modern|monospace|serif); cornerStyle (sharp|soft|round); summary (one short sentence). Use a gradient when appropriate, glass only for a glass aesthetic, glow for holographic/neon styles while preserving legibility. No CSS, HTML, JavaScript, URLs or extra fields.";
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
    body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 900, responseMimeType: "application/json" } }),
    cache: "no-store"
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error?.message || "Gemini could not interpret the design request (" + response.status + ").");
  const raw = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("").trim();
  if (!raw) throw new Error("Gemini returned an empty design specification.");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const validHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);
  const fields = ["backgroundColor","foregroundColor","accentColor","mutedColor","surfaceColor","surfaceTextColor","borderColor","userBubbleColor","userBubbleTextColor","assistantTextColor","composerColor","composerTextColor","backgroundSecondaryColor"];
  for (const field of fields) if (!validHex(parsed[field])) throw new Error("The design specification contained an invalid colour. Please try again.");
  const pick = (v: unknown, allowed: string[], fallback: string) => typeof v === "string" && allowed.includes(v) ? v : fallback;
  return {
    backgroundColor: parsed.backgroundColor as string, foregroundColor: parsed.foregroundColor as string, accentColor: parsed.accentColor as string,
    mutedColor: parsed.mutedColor as string, surfaceColor: parsed.surfaceColor as string, surfaceTextColor: parsed.surfaceTextColor as string,
    borderColor: parsed.borderColor as string, userBubbleColor: parsed.userBubbleColor as string, userBubbleTextColor: parsed.userBubbleTextColor as string,
    assistantTextColor: parsed.assistantTextColor as string, composerColor: parsed.composerColor as string, composerTextColor: parsed.composerTextColor as string,
    backgroundSecondaryColor: parsed.backgroundSecondaryColor as string,
    backgroundMode: pick(parsed.backgroundMode,["solid","gradient"],"solid") as InstantTheme["backgroundMode"],
    surfaceMode: pick(parsed.surfaceMode,["solid","glass"],"solid") as InstantTheme["surfaceMode"],
    shadowMode: pick(parsed.shadowMode,["none","soft","glow"],"soft") as InstantTheme["shadowMode"],
    fontFamily: pick(parsed.fontFamily,["arial","modern","monospace","serif"],"modern") as InstantTheme["fontFamily"],
    cornerStyle: pick(parsed.cornerStyle,["sharp","soft","round"],"soft") as InstantTheme["cornerStyle"],
    summary: typeof parsed.summary === "string" ? parsed.summary.slice(0,160) : "Updated the interface design."
  };
}
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    // This engine is deliberately restricted to the isolated Vercel Preview deployment
    // built from the dedicated testing branch. Never allow it to write from Production.
    if (process.env.VERCEL_ENV !== "preview" || process.env.VERCEL_GIT_COMMIT_REF !== MODIFICATION_BASE_BRANCH) {
      return NextResponse.json({ error: "The Modification Engine is available only on the MUTAM testing preview." }, { status: 403 });
    }
    if (process.env.MUTAM_MODIFICATIONS_ENABLED !== "true") {
      return NextResponse.json({ error: "The Modification Engine is switched off until its settings are configured." }, { status: 503 });
    }
    const githubToken = await getGitHubToken();
    if (body?.action === "instant") {
      const requestText = typeof body.request === "string" ? body.request.trim() : "";
      if (!requestText || requestText.length > 2_000) return NextResponse.json({ error: "Describe the visual change in up to 2,000 characters." }, { status: 400 });
      const policy = checkRequestPolicy(requestText);
      if (!policy.allowed) return NextResponse.json({ error: policy.reason, blocked: true, category: policy.category }, { status: 403 });
      if (isRestoreDefaultRequest(requestText)) return NextResponse.json({ instant: true, reset: true, message: "Restored the original default appearance instantly." });
      const theme = await createInstantTheme(requestText);
      return NextResponse.json({ instant: true, theme, message: theme.summary });
    }
    if (body?.action === "change") {
      const requestText = typeof body.request === "string" ? body.request.trim() : "";
      if (!requestText || requestText.length > 2_000) return NextResponse.json({ error: "Describe the change in up to 2,000 characters." }, { status: 400 });
      const intent = detectIntent(requestText);
      if (intent !== "modification") return NextResponse.json({ changed: false, intent });
      const policy = checkRequestPolicy(requestText);
      if (!policy.allowed) return NextResponse.json({ error: policy.reason, blocked: true, category: policy.category }, { status: 403 });
      // Restore the exact original ivory-and-sage stylesheet deterministically.
      // This does not depend on the model interpreting "original" or remembering past edits.
      if (isRestoreDefaultRequest(requestText)) {
        const path = "app/globals.css";
        const current = await readFile(path, githubToken);
        if (current.content === ORIGINAL_DEFAULT_CSS) {
          return NextResponse.json({ changed: false, message: "MUTAM is already using its original default appearance." });
        }
        await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/contents/${path}`, githubToken, {
          method: "PUT",
          body: JSON.stringify({ message: "MUTAM: restore original ivory and sage default", content: Buffer.from(ORIGINAL_DEFAULT_CSS, "utf8").toString("base64"), sha: current.sha, branch: MODIFICATION_BASE_BRANCH })
        });
        return NextResponse.json({ changed: true, path, message: "Restored MUTAM's original ivory-and-sage default appearance. The testing preview is building now." });
      }
      const proposal = await propose(requestText, githubToken);
      const current = await readFile(proposal.path, githubToken);
      if (current.sha !== proposal.baseSha) return NextResponse.json({ error: "The interface changed while MUTAM was preparing the update. Please send the request again." }, { status: 409 });
      const encodedPath = proposal.path.split("/").map(encodeURIComponent).join("/");
      await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/contents/${encodedPath}`, githubToken, {
        method: "PUT",
        body: JSON.stringify({ message: `MUTAM: ${requestText.slice(0, 60)}`, content: Buffer.from(proposal.content, "utf8").toString("base64"), sha: current.sha, branch: MODIFICATION_BASE_BRANCH })
      });
      return NextResponse.json({ changed: true, path: proposal.path, message: proposal.summary ? `Committed to the testing branch. ${proposal.summary} The preview is building now.` : "Committed to the testing branch. The preview is building now." });
    }
    return NextResponse.json({ error: "Unknown modification action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Modification Engine encountered an error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
