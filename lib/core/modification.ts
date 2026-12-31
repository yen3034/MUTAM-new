
export const MODIFICATION_BASE_BRANCH = "main";
export const MODIFICATION_ALLOWED_FILES = ["app/page.tsx", "app/globals.css"] as const;

export function isModificationPath(path: string): path is ModificationProposal["path"] {
  return (MODIFICATION_ALLOWED_FILES as readonly string[]).includes(path);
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
    return source.match(new RegExp(pattern.source, flags + "g"))?.length ?? 0;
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

