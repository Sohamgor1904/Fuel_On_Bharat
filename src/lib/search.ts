import type { PlannedQuery, QueryCategory, ResearchInput } from "./types";

const TAVILY_SEARCH_URL = "https://api.tavily.com/search";
const SEARCH_TIMEOUT_MS = 12_000;
const MAX_RESULTS_PER_QUERY = 4;

export interface TavilySearchHit {
  category: QueryCategory;
  title: string;
  url: string;
  content: string;
  rawContent: string | null;
  publishedDate: string | null;
  score: number;
}

export interface SearchStageResult {
  plannedQueries: PlannedQuery[];
  hits: TavilySearchHit[];
  queriesSucceeded: number;
  warnings: string[];
}

interface TavilyApiSearchResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
    raw_content?: string | null;
    published_date?: string | null;
    score?: number;
  }>;
}

/**
 * Extracts a clean hostname if the user's optional hint looks like a domain or URL.
 * Returns null if the hint is likely a city/region name (e.g. "Ahmedabad").
 */
export function parseDomainHint(hint?: string): string | null {
  if (!hint) return null;
  const trimmed = hint.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;

  try {
    const withProtocol = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (!parsed.hostname.includes(".")) return null;
    return parsed.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Stage 1: Builds 4 targeted search queries for a company without hardcoding years.
 * Uses optional website/city hint for disambiguation.
 */
export function planQueries(companyName: string, hint?: string): PlannedQuery[] {
  const cleanCompany = companyName.trim();
  const cleanHint = hint?.trim();
  const domainHint = parseDomainHint(cleanHint);

  // If the hint is a domain, include the domain name; if a city, include the city string.
  const disambiguator = domainHint ?? cleanHint ?? "";
  const prefix = disambiguator
    ? `"${cleanCompany}" ${disambiguator}`
    : `"${cleanCompany}"`;

  return [
    {
      category: "profile",
      query: `${prefix} company overview headquarters employees size`,
      topic: "general",
    },
    {
      category: "contacts",
      query: `${prefix} official website about contact us email phone address`,
      topic: "general",
    },
    {
      category: "leadership",
      query: `${prefix} CEO founder managing director leadership team`,
      topic: "general",
    },
    {
      category: "news",
      query: `${prefix}`,
      topic: "news",
      timeRange: "year",
    },
  ];
}

async function runSingleTavilySearch(
  planned: PlannedQuery,
  apiKey: string
): Promise<TavilySearchHit[]> {
  const payload: Record<string, unknown> = {
    query: planned.query,
    topic: planned.topic,
    max_results: MAX_RESULTS_PER_QUERY,
    include_raw_content: true,
  };

  if (planned.timeRange) {
    payload.time_range = planned.timeRange;
  }

  const response = await fetch(TAVILY_SEARCH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Tavily search failed (${planned.category}): HTTP ${response.status}`);
  }

  const data = (await response.json()) as TavilyApiSearchResponse;
  const results = Array.isArray(data.results) ? data.results : [];

  return results
    .filter((item): item is Required<Pick<typeof item, "url">> & typeof item =>
      Boolean(item.url)
    )
    .map((item) => ({
      category: planned.category,
      title: item.title?.trim() || item.url,
      url: item.url,
      content: item.content?.trim() || "",
      rawContent: item.raw_content?.trim() || null,
      publishedDate: item.published_date?.trim() || null,
      score: typeof item.score === "number" ? item.score : 0,
    }));
}

/**
 * Executes all 4 planned Tavily searches concurrently.
 * Tolerates partial query failures as long as at least one query succeeds.
 */
export async function executeSearchStage(
  input: ResearchInput,
  apiKey = process.env.TAVILY_API_KEY
): Promise<SearchStageResult> {
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY is not configured.");
  }

  const plannedQueries = planQueries(input.companyName, input.hint);
  const settled = await Promise.allSettled(
    plannedQueries.map((query) => runSingleTavilySearch(query, apiKey))
  );

  const hits: TavilySearchHit[] = [];
  const warnings: string[] = [];
  let queriesSucceeded = 0;

  settled.forEach((result, idx) => {
    const query = plannedQueries[idx];
    if (result.status === "fulfilled") {
      queriesSucceeded += 1;
      hits.push(...result.value);
    } else {
      const reason =
        result.reason instanceof Error
          ? result.reason.message
          : "Unknown search error";
      warnings.push(`Query "${query.category}" failed: ${reason}`);
    }
  });

  if (queriesSucceeded === 0) {
    throw new Error(warnings[0] || "All Tavily search queries failed.");
  }

  return {
    plannedQueries,
    hits,
    queriesSucceeded,
    warnings,
  };
}
