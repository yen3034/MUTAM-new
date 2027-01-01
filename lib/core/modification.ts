export const MODIFICATION_BASE_BRANCH = "mutam-testing";
export const MODIFICATION_ALLOWED_FILES = ["app/page.tsx", "app/globals.css"] as const;

export function isModificationPath(path: string): boolean {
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
  const countMatches = (source: string, pattern: RegExp) => {
    const flags = pattern.flags.replace(/g/g, "");
    return source.match(new RegExp(pattern.source, flags + "g"))?.length ?? 0;
  };
  for (const [pattern, label] of forbidden) {
    if (countMatches(content, pattern) > countMatches(baseline, pattern)) {
      return "The proposed code contains a blocked pattern: " + label + ".";
    }
  }

  // Generated edits must never rewrite, corrupt, or invent module imports.
  // This prevents accidental translated words or malformed paths from reaching a deployment.
  const importSpecifiers = (source: string) => {
    const values: string[] = [];
    const pattern = /^\s*import\s+(?:type\s+)?(?:[\s\S]*?\s+from\s*)?["']([^"'\r\n]+)["']\s*;?\s*$/gm;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) values.push(match[1]);
    return values;
  };
  const originalImports = importSpecifiers(baseline);
  const proposedImports = importSpecifiers(content);
  if (proposedImports.some(value => /[^\x20-\x7E]/.test(value))) {
    return "The proposed code contains an invalid non-English module path. Existing imports must remain unchanged.";
  }
  if (JSON.stringify(proposedImports) !== JSON.stringify(originalImports)) {
    return "The proposed change altered the file's imports. MUTAM blocked it to prevent broken module paths or unsupported dependencies.";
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
