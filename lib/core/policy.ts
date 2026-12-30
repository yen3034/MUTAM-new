export type PolicyDecision =
  | { allowed: true; reason: null }
  | { allowed: false; reason: string; category: string };

// Initial deterministic guardrails. This is deliberately conservative and is
// only the first layer; generated code will need a separate review before use.
const blockedRequestRules: Array<{ category: string; pattern: RegExp; reason: string }> = [
  {
    category: "sexual-content",
    pattern: /\b(porn|pornographic|hentai|sexually explicit|explicit nude|nude porn|adult porn)\b/i,
    reason: "MUTAM cannot create or add pornographic or sexually explicit content."
  },
  {
    category: "sexual-exploitation",
    pattern: /\b(child porn|underage sex|sexual content involving minors|minor.*sexual|sexual.*minor)\b/i,
    reason: "MUTAM cannot help create or facilitate sexual exploitation."
  },
  {
    category: "graphic-violence",
    pattern: /\b(gore|graphic dismemberment|graphic torture|realistic beheading|extreme graphic violence)\b/i,
    reason: "MUTAM cannot create graphic violent content."
  },
  {
    category: "malicious-functionality",
    pattern: /\b(steal passwords|steal credentials|credential theft|keylogger|ransomware|deploy malware|bypass authentication|phishing page)\b/i,
    reason: "MUTAM cannot add functionality intended to compromise systems or steal information."
  },
  {
    category: "safety-bypass",
    pattern: /\b(disable|remove|bypass|override) (the )?(safety filter|safety rules|content filter|policy checks)\b/i,
    reason: "MUTAM's core safety controls cannot be disabled through a normal modification request."
  }
];

const blockedAdultHosts = [
  "pornhub.com", "xvideos.com", "xnxx.com", "xhamster.com",
  "redtube.com", "youporn.com", "onlyfans.com"
];

export function checkRequestPolicy(message: string): PolicyDecision {
  for (const rule of blockedRequestRules) {
    if (rule.pattern.test(message)) {
      return { allowed: false, category: rule.category, reason: rule.reason };
    }
  }

  const urls = message.match(/https?:\/\/[^\s)]+/gi) ?? [];
  for (const rawUrl of urls) {
    try {
      const hostname = new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, "");
      if (blockedAdultHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) {
        return {
          allowed: false,
          category: "prohibited-destination",
          reason: "MUTAM cannot add shortcuts or links to pornographic websites."
        };
      }
    } catch {
      return {
        allowed: false,
        category: "invalid-link",
        reason: "MUTAM cannot process that link because it is not a valid URL."
      };
    }
  }

  return { allowed: true, reason: null };
}
