export type RequestIntent = "conversation" | "modification" | "analysis" | "unclear";

const modificationActionPattern = /\b(change|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|make|turn|set|put|restore|reset|revert)\b/i;
const modificationTargetPattern = /\b(background|button|microphone|mic|logo|font|colour|color|layout|page|website|interface|component|css|html|code|header|footer|composer|chat|default|original|appearance|theme)\b/i;
const analysisPattern = /\b(inspect|investigate|analyse|analyze|review|audit|explain how .* works|find .* file|where .* defined|what .* code)\b/i;

export function detectIntent(message: string): RequestIntent {
  const text = message.trim();
  if (!text) return "unclear";
  if (analysisPattern.test(text) && !modificationActionPattern.test(text)) return "analysis";
  if (modificationActionPattern.test(text) && modificationTargetPattern.test(text)) return "modification";
  return "conversation";
}
