import type { ChatMessage, ModelProvider, ModelReply } from "../types";

function getGeminiApiKey() {
  return process.env.GEMINI_API_KEY || process.env.GEMINI_API_3;
}

export const geminiProvider: ModelProvider = {
  id: "google-gemini",

  isConfigured() {
    return Boolean(getGeminiApiKey());
  },

  async generate(messages: ChatMessage[], systemPrompt: string): Promise<ModelReply> {
    const key = getGeminiApiKey();
    if (!key) {
      throw new Error("Gemini is not configured. Add GEMINI_API_KEY or GEMINI_API_3 in Vercel environment variables.");
    }

    // Keep the requested model explicit; do not silently fall back to Gemini 2.5.
    const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    const contents = messages.slice(-24).map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": key,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.65, maxOutputTokens: 1800 },
        }),
        cache: "no-store",
      },
    );

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error?.message || `Provider request failed (${response.status}).`);
    }

    const reply = data?.candidates?.[0]?.content?.parts
      ?.map((part: { text?: string }) => part.text || "")
      .join("")
      .trim();

    if (!reply) {
      throw new Error("The model returned an empty response.");
    }

    return { text: reply, provider: "Google Gemini", model };
  },
};
