import { geminiProvider } from "./providers/gemini";
import type { ChatMessage, ModelReply } from "./types";
// HARNESS coordinates provider adapters. Gemini is the first configured provider.
const providers = [geminiProvider];
export function getHarnessStatus() { return providers.map((provider) => ({ id: provider.id, configured: provider.isConfigured() })); }
export async function runHarness(messages: ChatMessage[], systemPrompt: string): Promise<ModelReply> {
  const provider = providers.find((candidate) => candidate.isConfigured());
  if (!provider) throw new Error("No AI provider is configured. Add GEMINI_API_KEY in Vercel environment variables.");
  return provider.generate(messages, systemPrompt);
}