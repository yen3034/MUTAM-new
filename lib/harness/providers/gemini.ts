import type { ChatMessage, ModelProvider, ModelReply } from "../types";
export const geminiProvider: ModelProvider = {
  id: "google-gemini",
  isConfigured() { return Boolean(process.env.GEMINI_API_KEY); },
  async generate(messages: ChatMessage[], systemPrompt: string): Promise<ModelReply> {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("Gemini is not configured. Add GEMINI_API_KEY in Vercel environment variables.");
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const contents = messages.slice(-24).map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] }, contents, generationConfig: { temperature: 0.65, maxOutputTokens: 1800 } }),
      cache: "no-store",
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error?.message || `Provider request failed (${response.status}).`);
    const text = data?.candidates?.[0]?.content?.parts?.map((part: { text?: string }) => part.text || "").join("").trim();
    if (!text) throw new Error("The model returned an empty response.");
    return { text, provider: "Google Gemini", model };
  },
};