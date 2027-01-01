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
    if (body?.action === "change") {
      const requestText = typeof body.request === "string" ? body.request.trim() : "";
      if (!requestText || requestText.length > 2_000) return NextResponse.json({ error: "Describe the change in up to 2,000 characters." }, { status: 400 });
      const intent = detectIntent(requestText);
      if (intent !== "modification") return NextResponse.json({ changed: false, intent });
      const policy = checkRequestPolicy(requestText);
      if (!policy.allowed) return NextResponse.json({ error: policy.reason, blocked: true, category: policy.category }, { status: 403 });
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
