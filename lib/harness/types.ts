export type ChatAttachment = { name: string; type: string; size: number; content: string };
export type ChatMessage = { role: "user" | "assistant"; content: string; attachments?: ChatAttachment[] };
export type ModelReply = { text: string; provider: string; model: string };
export interface ModelProvider { id: string; isConfigured(): boolean; generate(messages: ChatMessage[], systemPrompt: string): Promise<ModelReply>; }
