export type RequestIntent = "conversation" | "modification" | "analysis" | "unclear";

const modificationPattern = /\b(change|改|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|move|resize|recolour|recolor|background|button|microphone|mic|logo|font|colour|color|layout|page|website|interface|component|css|html|code)\b/i;
const analysisPattern = /\b(inspect|investigate|analyse|analyze|review|audit|explain how .* works|find .* file|where .* defined|what .* code)\b/i;

export function detectIntent(message: string): RequestIntent {
  const text = message.trim();
  if (!text) return "unclear";
  if (analysisPattern.test(text) && !/\b(change|add|remove|replace|modify|edit|update)\b/i.test(text)) return "analysis";
  if (modificationPattern.test(text) && /\b(change|update|edit|modify|add|remove|delete|replace|build|create|redesign|restyle|make|turn|set|put|background|button|microphone|mic|logo|font|colour|color|layout|website|interface|component|css|html|code)\b/i.test(text)) return "modification";
  return "conversation";
}
