import { createHmac, timingSafeEqual } from "node:crypto";

export const MODIFICATION_BASE_BRANCH = "feature/modification-engine-foundation";
export const MODIFICATION_ALLOWED_FILES = ["app/page.tsx", "app/globals.css"] as const;

export type ModificationProposal = {
  path: (typeof MODIFICATION_ALLOWED_FILES)[number];
  baseSha: string;
  content: string;
  baseContent: string;
  request: string;
  expiresAt: number;
};

function secret() {
  return process.env.MUTAM_MODIFICATION_SECRET || "";
}

export function isModificationPath(path: string): path is ModificationProposal["path"] {
  return (MODIFICATION_ALLOWED_FILES as readonly string[]).includes(path);
}

export function signModificationProposal(proposal: ModificationProposal) {
  const key = secret();
  if (key.length < 32) throw new Error("MUTAM_MODIFICATION_SECRET must contain at least 32 characters.");
  const payload = Buffer.from(JSON.stringify(proposal)).toString("base64url");
  const signature = createHmac("sha256", key).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyModificationProposal(token: string): ModificationProposal | null {
  const key = secret();
  if (!key || typeof token !== "string" || token.length > 200_000) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", key).update(payload).digest();
  let supplied: Buffer;
  try {
    supplied = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const proposal = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as ModificationProposal;
    if (!isModificationPath(proposal.path) || typeof proposal.content !== "string" || typeof proposal.baseContent !== "string" ||
      typeof proposal.baseSha !== "string" || typeof proposal.request !== "string" ||
      typeof proposal.expiresAt !== "number" || proposal.expiresAt < Date.now()) return null;
    if (proposal.content.length > 60_000 || proposal.baseContent.length > 60_000 || proposal.request.length > 2_000) return null;
    return proposal;
  } catch {
    return null;
  }
}

export function checkGeneratedCode(content: string, baseline = ""): string | null {
  const forbidden: Array<[RegExp, string]> = [
    [/<script\b/i, "script tags"],
    [/<iframe\b/i, "embedded external pages"],
    [/dangerouslySetInnerHTML/i, "unsafe HTML injection"],
    [/\beval\s*\(/i, "dynamic code execution"],
    [/\bnew\s+Function\s*\(/i, "dynamic code execution"],
    [/document\.cookie/i, "browser credential access"],
    [/localStorage|sessionStorage/i, "browser storage access"],
    [/process\.env|node:/i, "server secrets or server-only modules in browser code"]
  ];
  // Proposals contain complete replacement files. Compare against the original
  // file so existing, unrelated functionality (such as local chat history) is
  // not mistaken for a newly introduced unsafe capability.
  const countMatches = (source: string, pattern: RegExp) => {
    const flags = pattern.flags.replace(/g/g, "");
    return Array.from(source.matchAll(new RegExp(pattern.source, flags + "g"))).length;
  };
  for (const [pattern, label] of forbidden) {
    if (countMatches(content, pattern) > countMatches(baseline, pattern)) {
      return "The proposed code contains a blocked pattern: " + label + ".";
    }
  }

  const urls = content.match(/https?:\/\/[^\s"'<>]+/gi) ?? [];
  for (const rawUrl of urls) {
    try {
      const hostname = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
      if (hostname !== "chatgpt.com") return "Only a direct link to chatgpt.com is allowed in this first version.";
    } catch {
      return "The proposed code contains an invalid external link.";
    }
  }

  const newNetworkFeatures: Array<[RegExp, string]> = [
    [/\bfetch\s*\(/g, "network requests"],
    [/\bXMLHttpRequest\b/g, "network requests"],
    [/\bWebSocket\b/g, "network connections"],
    [/\bsendBeacon\s*\(/g, "background data sending"],
    [/\bwindow\.open\s*\(/g, "new-window navigation"]
  ];
  for (const [pattern, label] of newNetworkFeatures) {
    const count = (value: string) => value.match(pattern)?.length ?? 0;
    if (count(content) > count(baseline)) return "The proposed change adds a blocked capability: " + label + ".";
  }
  return null;
}


export function createOwnerSession() {
  const key = secret();
  if (key.length < 32) throw new Error("MUTAM_MODIFICATION_SECRET must contain at least 32 characters.");
  const expiresAt = Date.now() + 12 * 60 * 60 * 1000;
  const payload = String(expiresAt);
  const signature = createHmac("sha256", key).update(`owner:${payload}`).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyOwnerSession(token: string | undefined) {
  const key = secret();
  if (key.length < 32 || !token) return false;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra || !/^\d+$/.test(payload) || Number(payload) < Date.now()) return false;
  const expected = createHmac("sha256", key).update(`owner:${payload}`).digest();
  const supplied = Buffer.from(signature, "base64url");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}
