export type RequestIntent = "conversation" | "modification" | "analysis" | "unclear";

export type IntentHistoryMessage = { role: "user" | "assistant"; content: string };

const modificationActionPattern = /\b(change|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|make|turn|set|put|restore|reset|revert|style|design|apply|give|switch|try|use|implement|enable|attach|upload|support)\b/i;
const modificationTargetPattern = /\b(background|button|microphone|mic|logo|font|typography|colour|color|layout|page|website|interface|component|css|html|code|header|footer|composer|chat|default|original|appearance|theme|look|feel|style|vibe|aesthetic|design|visual|gradient|glass|glow|shadow|panel|surface|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis|file|files|attachment|attachments|document|documents|pdf|image|images|search|settings|voice|speech|history|login|account|export|import)\b/i;
const analysisPattern = /\b(inspect|investigate|analyse|analyze|review|audit|explain how .* works|find .* file|where .* defined|what .* code)\b/i;
const conversationalQuestion = /^(what|why|how|when|where|who|can|could|would|should|is|are|do|does|did|will|tell me|explain)\b/i;

// Only genuine design-style continuations inherit a visual modification. Generic
// short replies such as "What you said" must never be routed to the theme generator.
const designContinuation = /^(?:now\s+)?(?:make it\s+(?:more\s+|less\s+)?[a-z][a-z0-9 -]{0,35}|(?:try|use|switch to|change to|go|make it)\s+(?:a\s+)?(?:retro|steampunk|jarvis|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|synthwave|vaporwave|crt|art deco|bauhaus)|(?:retro|steampunk|jarvis|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|synthwave|vaporwave|crt|art deco|bauhaus)(?:\s+(?:instead|style|theme))?)[.!?]?$/i;

export function detectIntent(message: string, history: IntentHistoryMessage[] = []): RequestIntent {
  const text = message.trim();
  if (!text) return "unclear";
  if (analysisPattern.test(text) && !modificationActionPattern.test(text)) return "analysis";
  if (modificationActionPattern.test(text) && modificationTargetPattern.test(text)) return "modification";

  const recent = history.slice(-8);
  const hasActiveModification = recent.some(item =>
    item.role === "user" && modificationActionPattern.test(item.content) &&
    modificationTargetPattern.test(item.content)
  );
  const hasActiveDesignContext = recent.some(item =>
    item.role === "user" && /\b(background|backdrop|theme|appearance|interface|style|vibe|aesthetic|design|visual|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis|synthwave|vaporwave|crt|art deco|bauhaus)\b/i.test(item.content)
  );
  if (designContinuation.test(text) && (hasActiveModification || hasActiveDesignContext)) return "modification";
  return "conversation";
}

export function isVisualModificationFollowUp(message: string, history: IntentHistoryMessage[] = []): boolean {
  const text = message.trim();
  if (/\b(background|backdrop|theme|colour|color|appearance|look|feel|interface|style|vibe|aesthetic|design|visual|font|typography|gradient|glass|glow|shadow|panel|surface|default|original|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis|synthwave|vaporwave|crt|art deco|bauhaus)\b/i.test(text)) return true;
  return designContinuation.test(text) && detectIntent(message, history) === "modification";
}
