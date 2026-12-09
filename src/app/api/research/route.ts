import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { DEFAULT_PITCH_CONTEXT, synthesizeBrief } from "@/lib/agent";
import { executeRetrievalStage } from "@/lib/retrieve";
import { executeSearchStage } from "@/lib/search";
import { verifyBrief } from "@/lib/verify";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.object({
  companyName: z
    .string()
    .trim()
    .min(1, "Please enter a company name.")
    .max(80, "Company name must be 80 characters or fewer."),
  hint: z
    .string()
    .trim()
    .max(100, "Website or city hint must be 100 characters or fewer.")
    .optional(),
  pitchContext: z
    .string()
    .trim()
    .max(200, "Pitch context must be 200 characters or fewer.")
    .optional(),
});

// Simple in-memory per-IP sliding window rate limiter (8 requests / 60 seconds).
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 8;
const ipRequestsMap = new Map<string, number[]>();

function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim() || "unknown";
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  // Prune stale entries occasionally to keep the map bounded.
  if (ipRequestsMap.size > 500) {
    for (const [key, timestamps] of ipRequestsMap.entries()) {
      const recent = timestamps.filter((t) => t > windowStart);
      if (recent.length === 0) {
        ipRequestsMap.delete(key);
      } else {
        ipRequestsMap.set(key, recent);
      }
    }
  }

  const timestamps = (ipRequestsMap.get(ip) ?? []).filter((t) => t > windowStart);
  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    ipRequestsMap.set(ip, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  ipRequestsMap.set(ip, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}

function toFriendlyErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  const lower = raw.toLowerCase();

  if (
    lower.includes("429") ||
    lower.includes("quota") ||
    lower.includes("resource_exhausted") ||
    lower.includes("rate limit")
  ) {
    return "API rate limit or quota reached. Please wait a moment and try again.";
  }
  if (lower.includes("503") || lower.includes("unavailable") || lower.includes("high demand")) {
    return "The AI service is temporarily busy. Please try again in a few seconds.";
  }
  if (
    lower.includes("timeout") ||
    lower.includes("timed out") ||
    lower.includes("aborterror") ||
    lower.includes("timeouterror")
  ) {
    return "The research request timed out while fetching live sources. Please try again.";
  }
  if (lower.includes("not configured")) {
    return "Server API keys are not configured. Please check environment settings.";
  }
  if (lower.includes("no verified sources")) {
    return "No public web sources were found for that company name. Try adding a website or city.";
  }

  return "Unable to complete company research right now. Please try again.";
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rate = checkRateLimit(ip);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Too many requests. Please wait ${rate.retryAfterSec}s before trying again.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSec) },
      }
    );
  }

  if (!process.env.TAVILY_API_KEY || !process.env.GEMINI_API_KEY) {
    return NextResponse.json(
      {
        error:
          "Server API keys are not configured. Please add TAVILY_API_KEY and GEMINI_API_KEY.",
      },
      { status: 500 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body." },
      { status: 400 }
    );
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message || "Invalid input.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const companyName = parsed.data.companyName;
  const hint = parsed.data.hint || undefined;
  const pitchContext = parsed.data.pitchContext || DEFAULT_PITCH_CONTEXT;

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (event: string, data: unknown) => {
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          // Ignore write errors if client closed the stream early.
        }
      };

      try {
        sendEvent("progress", {
          step: "searching",
          label: "Searching web",
        });
        const searchResult = await executeSearchStage({
          companyName,
          hint,
          pitchContext,
        });

        sendEvent("progress", {
          step: "extracting",
          label: "Extracting contacts",
        });
        const retrieval = await executeRetrievalStage(
          companyName,
          searchResult.hits,
          searchResult.plannedQueries,
          searchResult.queriesSucceeded,
          searchResult.warnings,
          hint
        );

        sendEvent("progress", {
          step: "synthesizing",
          label: "Synthesizing",
        });
        const { draft } = await synthesizeBrief({
          companyName,
          hint,
          pitchContext,
          officialDomain: retrieval.officialDomain,
          sources: retrieval.sources,
        });

        sendEvent("progress", {
          step: "verifying",
          label: "Verifying citations",
        });
        const brief = verifyBrief({
          companyName,
          officialDomain: retrieval.officialDomain,
          draft,
          sources: retrieval.sources,
        });

        sendEvent("result", {
          brief,
          stats: retrieval.stats,
          officialDomain: retrieval.officialDomain,
          pitchContext,
        });
      } catch (error) {
        sendEvent("error", {
          message: toFriendlyErrorMessage(error),
        });
      } finally {
        try {
          controller.close();
        } catch {
          // Stream already closed.
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
