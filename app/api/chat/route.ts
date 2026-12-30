import { NextRequest, NextResponse } from "next/server";
import { MUTAM_SYSTEM_PROMPT } from "@/lib/core/system-prompt";
import { getHarnessStatus, runHarness } from "@/lib/harness";
import type { ChatMessage } from "@/lib/harness/types";
export const runtime = "nodejs";
export async function GET() { return NextResponse.json({ ok: true, service: "MUTAM Core", providers: getHarnessStatus() }); }
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!Array.isArray(body?.messages) || body.messages.length < 1 || body.messages.length > 40) return NextResponse.json({ error: "Send between 1 and 40 messages." }, { status: 400 });
    const messages: ChatMessage[] = body.messages.map((item: unknown) => {
      const m = item as { role?: unknown; content?: unknown };
      if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string" || m.content.length > 12000) throw new Error("A message has an invalid format or is too long.");
      return { role: m.role, content: m.content.trim() };
    }).filter((m: ChatMessage) => m.content.length > 0);
    if (!messages.length || messages[messages.length - 1].role !== "user") return NextResponse.json({ error: "The last message must be from the user." }, { status: 400 });
    const reply = await runHarness(messages, MUTAM_SYSTEM_PROMPT);
    return NextResponse.json({ message: reply.text, provider: reply.provider, model: reply.model });
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected server error occurred.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}