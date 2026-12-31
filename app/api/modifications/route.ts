import { NextRequest, NextResponse } from "next/server";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { detectIntent } from "@/lib/core/request-routing";
import { checkRequestPolicy } from "@/lib/core/policy";
import {
  MODIFICATION_BASE_BRANCH,
  checkGeneratedCode,
  isModificationPath,
  signModificationProposal,
  verifyModificationProposal,
  createOwnerSession,
  verifyOwnerSession
} from "@/lib/core/modification";

export const runtime = "nodejs";

const GITHUB_API = "https://api.github.com";
const REPOSITORY = "yen3034/MUTAM-new";
const failedUnlocks = new Map<string, { count: number; resetAt: number }>();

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
For button requests, add the button to the existing chat interface in app/page.tsx, style it in app/globals.css, and make its purpose clear. If the user asks for a microphone button, add a visible microphone control but do not claim speech recognition works unless it is actually implemented.
Preserve the existing logo, layout and behaviour unless the user explicitly asks to change them.
Do not add external network requests, new storage access, analytics, tracking, authentication changes, API routes, secrets, or dependencies. A normal link to https://chatgpt.com is allowed only when the user explicitly asks for it. Do not add other external links.
Return JSON only with exactly these fields: {"path":"app/page.tsx or app/globals.css","content":"the complete replacement file as a JSON string","summary":"one short sentence describing the change"}.
The content field must contain the ENTIRE replacement file, not a diff. Do not use markdown fences.

CURRENT app/page.tsx:
${page.content}

CURRENT app/globals.css:
${styles.content}`;

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("Gemini is not configured. Add GEMINI_API_KEY in Vercel.");
  const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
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

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (body?.action === "unlock") {
      const password = typeof body.password === "string" ? body.password : "";
      const expected = process.env.MUTAM_OWNER_PASSWORD || "";
      if ((process.env.MUTAM_MODIFICATION_SECRET || "").length < 32) return NextResponse.json({ error: "Set MUTAM_MODIFICATION_SECRET to a random value of at least 32 characters." }, { status: 503 });
      if (expected.length < 16) return NextResponse.json({ error: "MUTAM_OWNER_PASSWORD must be at least 16 characters long." }, { status: 503 });
      const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
      const attempt = failedUnlocks.get(address);
      if (attempt && attempt.resetAt > Date.now() && attempt.count >= 5) {
        return NextResponse.json({ error: "Too many attempts. Wait 15 minutes before trying again." }, { status: 429 });
      }
      const suppliedBytes = Buffer.from(password);
      const expectedBytes = Buffer.from(expected);
      const valid = Boolean(expected) && suppliedBytes.length === expectedBytes.length && timingSafeEqual(suppliedBytes, expectedBytes);
      if (!valid) {
        const next = attempt && attempt.resetAt > Date.now() ? { count: attempt.count + 1, resetAt: attempt.resetAt } : { count: 1, resetAt: Date.now() + 15 * 60 * 1000 };
        failedUnlocks.set(address, next);
        return NextResponse.json({ error: "That access code is not correct." }, { status: 401 });
      }
      failedUnlocks.delete(address);
      const response = NextResponse.json({ unlocked: true });
      response.cookies.set("mutam_owner_session", createOwnerSession(), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 12 * 60 * 60 });
      return response;
    }
    if (!verifyOwnerSession(request.cookies.get("mutam_owner_session")?.value)) {
      return NextResponse.json({ error: "Enter the owner access code before using the Modification Engine.", needsUnlock: true }, { status: 401 });
    }
    if (process.env.MUTAM_MODIFICATIONS_ENABLED !== "true") {
      return NextResponse.json({ error: "The Modification Engine is switched off until its settings are configured." }, { status: 503 });
    }
    const githubToken = process.env.GITHUB_TOKEN;
    if (!githubToken) return NextResponse.json({ error: "GitHub access is not configured. Add a repository-scoped GITHUB_TOKEN in Vercel." }, { status: 503 });
    if (body?.action === "propose") {
      const requestText = typeof body.request === "string" ? body.request.trim() : "";
      if (!requestText || requestText.length > 2_000) return NextResponse.json({ error: "Enter a request of up to 2,000 characters." }, { status: 400 });
      const intent = detectIntent(requestText);
      if (intent !== "modification") return NextResponse.json({ isModification: false, intent });
      const policy = checkRequestPolicy(requestText);
      if (!policy.allowed) return NextResponse.json({ error: policy.reason, blocked: true, category: policy.category }, { status: 403 });

      const proposal = await propose(requestText, githubToken);
      const token = signModificationProposal({
        ...proposal,
        request: requestText,
        expiresAt: Date.now() + 15 * 60 * 1000
      });
      return NextResponse.json({
        isModification: true,
        summary: proposal.summary,
        path: proposal.path,
        oldFileSha: proposal.baseSha,
        oldContent: proposal.baseContent,
        newContent: proposal.content,
        approvalToken: token,
        expiresInSeconds: 900
      });
    }

    if (body?.action === "apply") {
      const proposal = verifyModificationProposal(body.approvalToken);
      if (!proposal) return NextResponse.json({ error: "This approval has expired or is invalid. Ask MUTAM to prepare the change again." }, { status: 400 });
      const policy = checkRequestPolicy(proposal.request);
      if (!policy.allowed) return NextResponse.json({ error: policy.reason, blocked: true }, { status: 403 });
      const codeIssue = checkGeneratedCode(proposal.content, proposal.baseContent);
      if (codeIssue) return NextResponse.json({ error: codeIssue, blocked: true }, { status: 403 });
      const current = await readFile(proposal.path, githubToken);
      if (current.sha !== proposal.baseSha) {
        return NextResponse.json({ error: "That file has changed since the preview was created. Prepare a fresh proposal before applying it." }, { status: 409 });
      }

      const ref = await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/git/ref/heads/${MODIFICATION_BASE_BRANCH.split("/").map(encodeURIComponent).join("/")}`, githubToken);
      const branchName = `feature/mutam-change-${randomUUID().slice(0, 8)}`;
      await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/git/refs`, githubToken, {
        method: "POST",
        body: JSON.stringify({ ref: `refs/heads/${branchName}`, sha: ref.object.sha })
      });
      const encodedPath = proposal.path.split("/").map(encodeURIComponent).join("/");
      await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/contents/${encodedPath}`, githubToken, {
        method: "PUT",
        body: JSON.stringify({
          message: `MUTAM: ${proposal.request.slice(0, 60)}`,
          content: Buffer.from(proposal.content, "utf8").toString("base64"),
          sha: current.sha,
          branch: branchName
        })
      });
      const pullRequest = await githubJson(`${GITHUB_API}/repos/${REPOSITORY}/pulls`, githubToken, {
        method: "POST",
        body: JSON.stringify({
          title: `MUTAM change: ${proposal.request.slice(0, 60)}`,
          body: `## Proposed by MUTAM\n\n${proposal.request}\n\nThis change was approved in the MUTAM interface. It targets the development branch only; it has not been deployed.\n\nPlease review the diff and automated checks before merging.`,
          head: branchName,
          base: MODIFICATION_BASE_BRANCH,
          draft: true
        })
      });
      return NextResponse.json({ applied: true, branch: branchName, pullRequestUrl: pullRequest.html_url });
    }

    return NextResponse.json({ error: "Unknown modification action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The Modification Engine encountered an error.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
