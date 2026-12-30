export type ChatMessage = { role: "user" | "assistant"; content: string };
export type ModelReply = { text: string; provider: string; model: string };
export interface ModelProvider { id: string; isConfigured(): boolean; generate(messages: ChatMessage[], systemPrompt: string): Promise<ModelReply>; }