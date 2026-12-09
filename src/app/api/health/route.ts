import { NextResponse } from "next/server";

// Force dynamic evaluation so environment variable status reflects runtime Vercel settings.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    phase: 0,
    envConfigured: {
      tavily: Boolean(process.env.TAVILY_API_KEY),
      gemini: Boolean(process.env.GEMINI_API_KEY),
    },
    timestamp: new Date().toISOString(),
  });
}
