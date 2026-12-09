export type QueryCategory = "profile" | "contacts" | "leadership" | "news";

export type SourceTier = "official" | "credible" | "aggregator";

export interface ResearchInput {
  companyName: string;
  /** Optional website domain or city for disambiguation (e.g., "zoho.com" or "Ahmedabad"). */
  hint?: string;
  /** Optional meeting pitch context used later in Stage 3. */
  pitchContext?: string;
}

export interface PlannedQuery {
  category: QueryCategory;
  query: string;
  topic: "general" | "news";
  timeRange?: "day" | "week" | "month" | "year";
}

export interface RawSearchResult {
  title: string;
  url: string;
  normalizedUrl: string;
  domain: string;
  snippet: string;
  rawContent: string | null;
  publishedDate: string | null;
  score: number;
  matchedCategories: QueryCategory[];
}

export interface SourceDocument {
  /** Source reference ID assigned after ranking, e.g. "S1", "S2". */
  id: string;
  title: string;
  url: string;
  domain: string;
  publishedDate: string | null;
  tier: SourceTier;
  /** True when the domain is a business directory/aggregator (never use for contact details). */
  isAggregator: boolean;
  matchedCategories: QueryCategory[];
  /** Full extracted text preserved for Stage 3 synthesis and Stage 4 verification. */
  text: string;
  extractionMethod: "tavily_search" | "tavily_extract" | "cheerio_fallback";
}

export interface RetrievalStats {
  queriesPlanned: number;
  queriesSucceeded: number;
  rawResultsCount: number;
  deduplicatedCount: number;
  tavilyExtractedCount: number;
  cheerioFallbackCount: number;
  ssrfBlockedCount: number;
}

export interface RetrievalOutput {
  plannedQueries: PlannedQuery[];
  officialDomain: string | null;
  sources: SourceDocument[];
  stats: RetrievalStats;
  warnings: string[];
}
