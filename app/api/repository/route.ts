import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const REPOSITORY = "yen3034/MUTAM-new";
const ALLOWED_PREFIXES = ["app/", "lib/", "public/", ".github/workflows/"];
const ALLOWED_ROOT_FILES = ["package.json", "tsconfig.json", "next.config.ts"];

function isAllowedPath(path: string) {
  if (!path || path.startsWith("/") || path.includes("..") || path.includes("\\") || path.startsWith(".")) {
    return false;
  }
  if (ALLOWED_ROOT_FILES.includes(path)) return true;
  return ALLOWED_PREFIXES.some((prefix) => path.startsWith(prefix) && !path.split("/").some((part) => part.startsWith(".")));
}

export async function GET(request: NextRequest) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    return NextResponse.json({ configured: false, error: "GitHub access is not configured. Add GITHUB_TOKEN in Vercel environment variables." }, { status: 503 });
  }

  const path = request.nextUrl.searchParams.get("path") ?? "";
  if (!isAllowedPath(path)) {
    return NextResponse.json({ error: "That repository path is not permitted." }, { status: 400 });
  }

  try {
    const response = await fetch(
      `https://api.github.com/repos/${REPOSITORY}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=main`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28"
        },
        cache: "no-store"
      }
    );

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      return NextResponse.json(
        { error: response.status === 404 ? "File not found." : "GitHub could not provide that file." },
        { status: response.status === 404 ? 404 : 502 }
      );
    }
    if (!data || data.type !== "file" || typeof data.content !== "string") {
      return NextResponse.json({ error: "The requested path is not a readable file." }, { status: 400 });
    }

    const content = Buffer.from(data.content.replace(/\n/g, ""), "base64").toString("utf8");
    return NextResponse.json({ repository: REPOSITORY, path, sha: data.sha, content });
  } catch {
    return NextResponse.json({ error: "GitHub repository access failed." }, { status: 502 });
  }
}
