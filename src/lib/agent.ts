import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import type {
  CompanyBriefDraft,
  ContactCandidates,
  SourceDocument,
} from "./types";

export const DEFAULT_PITCH_CONTEXT =
  "B2B digital fuel credit & fleet expense management";

const PRIMARY_GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODEL = "gemini-3.5-flash";
const MAX_PROMPT_CHARS_PER_SOURCE = 12_000;

const EMAIL_REGEX = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const PHONE_REGEX =
  /(?:\+\d{1,3}[\s.-]?\d[\d\s().-]{6,14}\d|\b(?:1800|1860)[\s.-]?\d[\d\s.-]{5,11}\d|\(\d{2,5}\)[\s.-]?\d[\d\s.-]{5,11}\d|\b0\d{2,4}[\s.-]?\d[\d\s.-]{5,10}\d\b|\b0\d{9,10}\b)/g;
const SOCIAL_URL_REGEX =
  /https?:\/\/(?:www\.)?(?:linkedin\.com\/(?:company|in)\/[^\s"'<>)]+|(?:x\.com|twitter\.com|instagram\.com|facebook\.com|youtube\.com)\/(?!intent|share|sharer)[^\s"'<>)]+)/gi;

const IGNORED_EMAIL_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?)$/i;
const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "sentry.io",
  "wixpress.com",
  "schema.org",
  "w3.org",
]);

/**
 * Zod schema enforcing the one-page brief structure and item limits.
 */
export const companyBriefDraftSchema = z.object({
  resolvedEntity: z.object({
    name: z.string().describe("Official or resolved name of the target company."),
    domain: z
      .string()
      .describe('Primary official website domain, or "Not publicly listed".'),
    note: z
      .string()
      .describe("Short note clarifying which entity was researched."),
  }),
  overview: z.object({
    text: z
      .string()
      .describe("What the company does in 60 words or fewer."),
    sourceIds: z.array(z.string()),
  }),
  size: z.object({
    text: z
      .string()
      .describe('Employee count, fleet/revenue scale, or "Not publicly listed".'),
    sourceIds: z.array(z.string()),
  }),
  locations: z.object({
    headquarters: z
      .string()
      .describe('Headquarters city/country, or "Not publicly listed".'),
    offices: z
      .array(z.string())
      .max(4)
      .describe("Up to 4 additional office/hub locations."),
    sourceIds: z.array(z.string()),
  }),
  recentNews: z
    .array(
      z.object({
        headline: z.string(),
        date: z.string().describe("Publication date from source metadata if available."),
        summary: z
          .string()
          .describe("One-sentence summary in 25 words or fewer."),
        sourceIds: z.array(z.string()),
      })
    )
    .max(3),
  decisionMakers: z
    .array(
      z.object({
        name: z.string(),
        role: z.string(),
        sourceIds: z.array(z.string()),
      })
    )
    .max(5),
  contacts: z.object({
    website: z.object({
      value: z.string().describe('Official website URL, or "Not publicly listed".'),
      sourceIds: z.array(z.string()),
    }),
    emails: z
      .array(
        z.object({
          value: z
            .string()
            .describe("Exact email string chosen ONLY from the provided regex candidate list."),
          sourceIds: z.array(z.string()),
        })
      )
      .describe("Each email with its own supporting sourceIds."),
    phones: z
      .array(
        z.object({
          value: z
            .string()
            .describe("Exact phone string chosen ONLY from the provided regex candidate list."),
          sourceIds: z.array(z.string()),
        })
      )
      .describe("Each phone number with its own supporting sourceIds."),
    addresses: z
      .array(
        z.object({
          value: z.string(),
          sourceIds: z.array(z.string()),
        })
      )
      .describe("Each physical address with its own supporting sourceIds."),
    socialLinks: z
      .array(
        z.object({
          value: z
            .string()
            .describe("Official social profile URL explicitly present in sources."),
          sourceIds: z.array(z.string()),
        })
      )
      .describe("Each social URL with its own supporting sourceIds."),
  }),
  talkingPoints: z
    .array(
      z.object({
        angle: z.string().describe("Short 3-6 word topic label."),
        pitch: z
          .string()
          .describe("Actionable first-meeting talking point in 35 words or fewer."),
        groundedInFact: z
          .string()
          .describe("The verified company fact from the sources behind this point."),
        sourceIds: z.array(z.string()),
      })
    )
    .length(3),
});

function addCandidate(
  map: Map<string, Set<string>>,
  value: string,
  sourceId: string
): void {
  const existing = map.get(value);
  if (existing) {
    existing.add(sourceId);
  } else {
    map.set(value, new Set([sourceId]));
  }
}

/**
 * Extracts email, phone, and social URL candidates deterministically with regex.
 * Skips aggregator/directory and LinkedIn sources for email and phone extraction.
 */
export function extractContactCandidates(
  sources: SourceDocument[]
): ContactCandidates {
  const emailMap = new Map<string, Set<string>>();
  const phoneMap = new Map<string, Set<string>>();
  const socialMap = new Map<string, Set<string>>();

  for (const src of sources) {
    // Social links can come from official/credible pages or a LinkedIn company page URL itself.
    if (src.isLinkedIn && /linkedin\.com\/company\//i.test(src.url)) {
      addCandidate(socialMap, src.url, src.id);
    }

    // Never pull social links from third-party directory aggregators (except LinkedIn itself).
    if (!src.isAggregator || src.isLinkedIn) {
      const socialMatches = src.text.match(SOCIAL_URL_REGEX) ?? [];
      for (const rawLink of socialMatches) {
        const cleaned = rawLink.replace(/[.,;)]+$/, "");
        addCandidate(socialMap, cleaned, src.id);
      }
    }

    // Never pull contact emails or phones from aggregators or LinkedIn.
    if (src.isAggregator || src.isLinkedIn) {
      continue;
    }

    const emailMatches = src.text.match(EMAIL_REGEX) ?? [];
    for (const email of emailMatches) {
      const domain = email.split("@")[1]?.toLowerCase() ?? "";
      if (
        IGNORED_EMAIL_EXTENSIONS.test(email) ||
        IGNORED_EMAIL_DOMAINS.has(domain)
      ) {
        continue;
      }
      addCandidate(emailMap, email, src.id);
    }

    const phoneMatches = src.text.match(PHONE_REGEX) ?? [];
    for (const rawPhone of phoneMatches) {
      const cleaned = rawPhone.replace(/\s+/g, " ").trim();
      const digitsOnly = cleaned.replace(/\D/g, "");
      // Require realistic phone digit count and skip date-like patterns.
      if (digitsOnly.length < 8 || digitsOnly.length > 15) continue;
      if (/^\d{4}[-/.]\d{2}[-/.]\d{2}$/.test(cleaned)) continue;
      addCandidate(phoneMap, cleaned, src.id);
    }
  }

  const toList = (map: Map<string, Set<string>>) =>
    Array.from(map.entries())
      .slice(0, 25)
      .map(([value, ids]) => ({ value, sourceIds: Array.from(ids) }));

  return {
    emails: toList(emailMap),
    phones: toList(phoneMap),
    socialLinks: toList(socialMap),
  };
}

function clampWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text.trim();
  return `${words.slice(0, maxWords).join(" ")}...`;
}

function enforceWordLimits(draft: CompanyBriefDraft): CompanyBriefDraft {
  return {
    ...draft,
    overview: {
      ...draft.overview,
      text: clampWords(draft.overview.text, 60),
    },
    recentNews: draft.recentNews.slice(0, 3).map((item) => ({
      ...item,
      summary: clampWords(item.summary, 25),
    })),
    decisionMakers: draft.decisionMakers.slice(0, 5),
    locations: {
      ...draft.locations,
      offices: draft.locations.offices.slice(0, 4),
    },
    talkingPoints: draft.talkingPoints.slice(0, 3).map((tp) => ({
      ...tp,
      pitch: clampWords(tp.pitch, 35),
    })),
  };
}

function formatSourcesForPrompt(sources: SourceDocument[]): string {
  return sources
    .map((src) => {
      const policyNote = src.isLinkedIn
        ? "LINKEDIN_ONLY (allowed ONLY for size and socialLinks; NEVER for contacts or decisionMakers)"
        : src.isAggregator
          ? "AGGREGATOR (NEVER cite for contacts)"
          : src.tier.toUpperCase();

      const body =
        src.llmText.length > MAX_PROMPT_CHARS_PER_SOURCE
          ? `${src.llmText.slice(0, MAX_PROMPT_CHARS_PER_SOURCE)}\n[...truncated for prompt budget...]`
          : src.llmText;

      return [
        `=== SOURCE ${src.id} ===`,
        `Title: ${src.title}`,
        `URL: ${src.url}`,
        `Domain: ${src.domain}`,
        `Tier/Policy: ${policyNote}`,
        `PublishedDate: ${src.publishedDate ?? "Unknown"}`,
        `Content:\n${body}`,
      ].join("\n");
    })
    .join("\n\n");
}

function buildSystemInstruction(pitchContext: string): string {
  return [
    "You are a factual B2B Company Research Agent.",
    "Synthesize a concise one-page brief strictly from the numbered sources (S1..Sn) and regex candidate lists provided.",
    "Rules:",
    "1. NEVER use external memory or invent facts, emails, phone numbers, URLs, or people.",
    '2. If a field is absent from the sources, write "Not publicly listed" (or [] for list fields).',
    "3. Every claim MUST include valid sourceIds from S1..Sn supporting that exact fact.",
    "4. Contacts: pick emails and phones ONLY as exact strings from the regex candidate list. Company-level contacts only; never guess email patterns.",
    "5. Policy limits: NEVER cite AGGREGATOR or LINKEDIN_ONLY sources for contacts. NEVER cite LINKEDIN_ONLY sources for decisionMakers (LinkedIn is allowed ONLY for size and socialLinks).",
    "6. Decision-makers: include ONLY current leaders explicitly tied to the target company in the cited text. Never include former employees or executives of other companies mentioned in an article.",
    "7. Social links: include ONLY URLs explicitly present in the sources or social candidate list.",
    "8. Locations & offices: include ONLY cities explicitly described as offices, branches, hubs, or centers in the sources. NEVER infer office cities from telephone area codes or customer-service phone lists.",
    "9. Contacts per-item citations: attach exact sourceIds separately to website, each email, each phone, each address, and each socialLink.",
    `10. Talking points: produce exactly 3 tailored to the first-meeting pitch context "${pitchContext}", each grounded in a verified fact from the sources.`,
    "11. Length limits: overview <= 60 words; locations.offices <= 4; recentNews <= 3 with summary <= 25 words; decisionMakers <= 5; talkingPoints = 3 with pitch <= 35 words.",
  ].join("\n");
}

/**
 * Stage 3: Extracts regex contact candidates and calls Gemini 2.5 Flash
 * with a Zod-derived JSON schema to synthesize a grounded brief draft.
 * Retries once on transient errors.
 */
export async function synthesizeBrief(params: {
  companyName: string;
  hint?: string;
  pitchContext?: string;
  officialDomain: string | null;
  sources: SourceDocument[];
  apiKey?: string;
}): Promise<{
  draft: CompanyBriefDraft;
  candidates: ContactCandidates;
}> {
  const apiKey = params.apiKey ?? process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured.");
  }

  if (params.sources.length === 0) {
    throw new Error("No verified sources available for synthesis.");
  }

  const pitchContext =
    params.pitchContext?.trim() || DEFAULT_PITCH_CONTEXT;
  const candidates = extractContactCandidates(params.sources);

  const userPrompt = [
    `Target Company: ${params.companyName}`,
    params.hint ? `Disambiguation Hint: ${params.hint}` : null,
    params.officialDomain
      ? `Detected Official Domain: ${params.officialDomain}`
      : null,
    `Pitch Context for Talking Points: ${pitchContext}`,
    "",
    "Regex-Extracted Contact Candidates (select exact strings ONLY from here for emails/phones):",
    JSON.stringify(candidates, null, 2),
    "",
    "Numbered Sources:",
    formatSourcesForPrompt(params.sources),
  ]
    .filter((line): line is string => line !== null)
    .join("\n");

  const ai = new GoogleGenAI({ apiKey });
  const jsonSchema = z.toJSONSchema(companyBriefDraftSchema);
  const modelsToTry = [PRIMARY_GEMINI_MODEL, FALLBACK_GEMINI_MODEL];

  let lastError: unknown;
  for (let attempt = 0; attempt < modelsToTry.length; attempt += 1) {
    const model = modelsToTry[attempt];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction: buildSystemInstruction(pitchContext),
          temperature: 0.1,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema,
        },
      });

      if (!response.text) {
        throw new Error("Gemini returned an empty response.");
      }

      const parsedJson = JSON.parse(response.text);
      const validated = companyBriefDraftSchema.parse(parsedJson);
      return {
        draft: enforceWordLimits(validated),
        candidates,
      };
    } catch (error) {
      lastError = error;
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  const message =
    lastError instanceof Error ? lastError.message : "Unknown synthesis error";
  throw new Error(`Gemini synthesis failed after retry: ${message}`);
}
