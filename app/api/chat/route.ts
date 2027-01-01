import { NextRequest, NextResponse } from "next/server";
import { MUTAM_SYSTEM_PROMPT } from "@/lib/core/system-prompt";
import { detectIntent } from "@/lib/core/request-routing";
import { checkRequestPolicy } from "@/lib/core/policy";
import { getHarnessStatus, runHarness } from "@/lib/harness";
import type { ChatMessage } from "@/lib/harness/types";

export const runtime = "nodejs";

function isImageRequest(text: string) {
  return /\b(generate|create|make|draw|paint|produce)\b.{0,50}\b(image|picture|illustration|artwork|photo|portrait|wallpaper)\b|\b(image|picture|illustration|artwork|wallpaper)\b.{0,40}\b(of|showing|depicting)\b/i.test(text);
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "MUTAM Core",
    providers: getHarnessStatus(),
    capabilities: {
      intentRouting: true,
      requestPolicy: true,
      githubReadAccess: Boolean(process.env.GITHUB_TOKEN),
      imageGenerationModelOverride: Boolean(process.env.GEMINI_IMAGE_MODEL),
      modificationEngine: process.env.MUTAM_MODIFICATIONS_ENABLED === "true" && Boolean(process.env.GEMINI_API_KEY && ((process.env.MUTAM_GITHUB_APP_ID && process.env.MUTAM_GITHUB_INSTALLATION_ID && process.env.MUTAM_GITHUB_PRIVATE_KEY) || process.env.GITHUB_TOKEN))
    }
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!Array.isArray(body?.messages) || body.messages.length < 1 || body.messages.length > 40) {
      return NextResponse.json({ error: "Send between 1 and 40 messages." }, { status: 400 });
    }

    const messages: ChatMessage[] = body.messages.map((item: unknown) => {
      const m = item as { role?: unknown; content?: unknown };
      if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string" || m.content.length > 12000) {
        throw new Error("A message has an invalid format or is too long.");
      }
      return { role: m.role, content: m.content.trim() };
    }).filter((m: ChatMessage) => m.content.length > 0);

    const latest = messages[messages.length - 1];
    if (!latest || latest.role !== "user") {
      return NextResponse.json({ error: "The last message must be from the user." }, { status: 400 });
    }

    const intent = detectIntent(latest.content, messages.slice(0, -1));
    const requestPolicy = checkRequestPolicy(latest.content);
    if (!requestPolicy.allowed) {
      return NextResponse.json({
        message: requestPolicy.reason,
        intent,
        blocked: true,
        policyCategory: requestPolicy.category
      });
    }

    // Image requests use a dedicated Gemini image model, while ordinary chat keeps using the text model.
    if (isImageRequest(latest.content)) {
      const key = process.env.GEMINI_API_KEY;
      if (!key) return NextResponse.json({ error: "Image generation is not configured. Add GEMINI_API_KEY in Vercel." }, { status: 503 });

      const model = process.env.GEMINI_IMAGE_MODEL || "gemini-nano-banana-3";
      const imageResponse = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key, "Api-Revision": "2026-05-20" },
        body: JSON.stringify({ model, input: latest.content }),
        cache: "no-store"
      });
      const imageResult = await imageResponse.json().catch(() => null);
      if (!imageResponse.ok) {
        const detail = imageResult?.error?.message || `Gemini image generation failed (${imageResponse.status}).`;
        return NextResponse.json({ error: detail }, { status: imageResponse.status >= 500 ? 502 : imageResponse.status });
      }

      const image = imageResult?.output_image;
      if (!image?.data || typeof image.data !== "string") {
        return NextResponse.json({ error: "Gemini completed the request but did not return an image. Check that the selected image model is available to your API key." }, { status: 502 });
      }
      const mimeType = typeof image.mime_type === "string" && /^image\/(png|jpeg|webp)$/.test(image.mime_type) ? image.mime_type : "image/png";
      return NextResponse.json({
        message: imageResult?.output_text || "Generated image",
        imageData: `data:${mimeType};base64,${image.data}`,
        provider: "Google Gemini",
        model,
        intent: "image-generation",
        blocked: false
      });
    }

    let systemPrompt = MUTAM_SYSTEM_PROMPT;
    if (intent === "modification") {
      systemPrompt += `

The latest user message has been classified as a possible code or interface modification request.
You are currently in planning-only mode. Do not claim that you edited files, accessed GitHub, ran tests, or deployed anything.
Explain the intended change and identify likely files or components only when supported by the conversation.
If details are missing, ask one concise clarifying question.
Do not provide a full replacement code file unless the user explicitly asks for code.
Clearly state that actual repository changes are not yet applied.`;
    } else if (intent === "analysis") {
      systemPrompt += `

The latest user message has been classified as a repository or system analysis request.
Do not claim to have inspected repository files unless repository access was actually used in this request.`;
    }

    const reply = await runHarness(messages, systemPrompt);

    if (intent === "modification") {
      const outputPolicy = checkRequestPolicy(reply.text);
      if (!outputPolicy.allowed) {
        return NextResponse.json({
          message: "MUTAM stopped this proposed modification because its output did not pass the safety checks.",
          intent,
          blocked: true,
          policyCategory: outputPolicy.category
        });
      }
    }

    return NextResponse.json({
      message: reply.text,
      provider: reply.provider,
      model: reply.model,
      intent,
      blocked: false
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "An unexpected server error occurred.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
