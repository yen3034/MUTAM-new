export type RequestIntent = "conversation" | "modification" | "analysis" | "unclear";

export type IntentHistoryMessage = { role: "user" | "assistant"; content: string };

const modificationActionPattern = /\\b(change|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|make|turn|set|put|restore|reset|revert|style|design|apply|give|switch|try|use)\\b/i;
const modificationTargetPattern = /\\b(background|button|microphone|mic|logo|font|typography|colour|color|layout|page|website|interface|component|css|html|code|header|footer|composer|chat|default|original|appearance|theme|look|feel|style|vibe|aesthetic|design|visual|gradient|glass|glow|shadow|panel|surface|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis)\\b/i;
const analysisPattern = /\\b(inspect|investigate|analyse|analyze|review|audit|explain how .* works|find .* file|where .* defined|what .* code)\\b/i;
const conversationalQuestion = /^(what|why|how|when|where|who|can|could|would|should|is|are|do|does|did|will|tell me|explain)\\b/i;
const designContinuation = /^(now\\s+)?(make it|make that|try|use|go|switch to|change to|more|less|a bit more|a bit less|same but|instead|like|something more)?\\s*[a-z][a-z0-9 -]{0,45}[.!?]?$/i;

export function detectIntent(message: string, history: IntentHistoryMessage[] = []): RequestIntent {
  const text = message.trim();
  if (!text) return "unclear";
  if (analysisPattern.test(text) && !modificationActionPattern.test(text)) return "analysis";
  if (modificationActionPattern.test(text) && modificationTargetPattern.test(text)) return "modification";

  // Follow-up requests inherit the active modification context. This lets users say
  // "now retro", "steampunk instead", or simply "make it darker" without repeating
  // "change the background" or another technical target on every turn.
  const recent = history.slice(-8);
  const designContextPattern = /\\b(background|backdrop|theme|appearance|interface|style|vibe|aesthetic|design|visual|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis|synthwave|vaporwave|crt|art deco|bauhaus)\\b/i;
  const hasActiveModification = recent.some((item) =>
    item.role === "user" && modificationActionPattern.test(item.content) &&
      modificationTargetPattern.test(item.content)
  );
  // A bare style name is a valid follow-up when the conversation is already about
  // changing MUTAM's appearance (e.g. "Jarvis" -> "steampunk" -> "retro").
  const hasActiveDesignContext = recent.some((item) => designContextPattern.test(item.content));
  const isShortFollowUp = text.split(/\\s+/).length <= 8 && designContinuation.test(text);
  if ((hasActiveModification || hasActiveDesignContext) && isShortFollowUp && !conversationalQuestion.test(text)) {
    return "modification";
  }
  return "conversation";
}

export function isVisualModificationFollowUp(message: string, history: IntentHistoryMessage[] = []): boolean {
  const text = message.trim();
  if (/\\b(background|backdrop|theme|colour|color|appearance|look|feel|interface|style|vibe|aesthetic|design|visual|font|typography|gradient|glass|glow|shadow|panel|surface|default|original|retro|steampunk|holographic|futuristic|minimal|cyberpunk|vintage|industrial|brutalist|neon|terminal|jarvis)\\b/i.test(text)) return true;
  return detectIntent(message, history) === "modification" &&
    history.slice(-8).some((item) => item.role === "user" && /\\b(background|theme|appearance|interface|style|vibe|aesthetic|design|visual|font|typography)\\b/i.test(item.content));
}
