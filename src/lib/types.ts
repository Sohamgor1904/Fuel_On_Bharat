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
  /** True for LinkedIn URLs (allowed only for company size and socialLinks, never contacts or decisionMakers). */
  isLinkedIn: boolean;
  matchedCategories: QueryCategory[];
  /** Full extracted text preserved for Stage 4 deterministic verification. */
  text: string;
  /** Cleaned text (repeated official nav/menu lines stripped) passed to Stage 3 LLM synthesis. */
  llmText: string;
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

export interface ContactCandidates {
  emails: Array<{ value: string; sourceIds: string[] }>;
  phones: Array<{ value: string; sourceIds: string[] }>;
  socialLinks: Array<{ value: string; sourceIds: string[] }>;
}

export interface BriefTextField {
  text: string;
  sourceIds: string[];
}

export interface BriefLocations {
  headquarters: string;
  offices: string[];
  sourceIds: string[];
}

export interface BriefNewsItem {
  headline: string;
  date: string;
  summary: string;
  sourceIds: string[];
}

export interface BriefDecisionMaker {
  name: string;
  role: string;
  sourceIds: string[];
}

export interface CitedClaimItem {
  value: string;
  sourceIds: string[];
}

export interface BriefContacts {
  website: CitedClaimItem;
  emails: CitedClaimItem[];
  phones: CitedClaimItem[];
  addresses: CitedClaimItem[];
  socialLinks: CitedClaimItem[];
}

export interface BriefTalkingPoint {
  angle: string;
  pitch: string;
  groundedInFact: string;
  sourceIds: string[];
}

export interface CompanyBriefDraft {
  resolvedEntity: {
    name: string;
    domain: string;
    note: string;
  };
  overview: BriefTextField;
  size: BriefTextField;
  locations: BriefLocations;
  recentNews: BriefNewsItem[];
  decisionMakers: BriefDecisionMaker[];
  contacts: BriefContacts;
  talkingPoints: BriefTalkingPoint[];
}

export interface DroppedItem {
  field: string;
  value: string;
  reason: string;
}

export interface CitedSource {
  /** Display citation number [1], [2], ... assigned only to sources actually cited. */
  number: number;
  /** Original Stage 2 source ID (e.g. "S1"). */
  id: string;
  title: string;
  url: string;
  domain: string;
  tier: SourceTier;
  publishedDate: string | null;
}

export interface VerifiedTextField {
  text: string;
  citations: number[];
}

export interface VerifiedClaimItem {
  value: string;
  citations: number[];
}

export interface VerifiedBrief {
  resolvedEntity: {
    name: string;
    domain: string;
    note: string;
  };
  overview: VerifiedTextField;
  size: VerifiedTextField;
  locations: {
    headquarters: string;
    offices: string[];
    citations: number[];
  };
  recentNews: Array<{
    headline: string;
    date: string;
    summary: string;
    citations: number[];
  }>;
  decisionMakers: Array<{
    name: string;
    role: string;
    citations: number[];
  }>;
  contacts: {
    website: VerifiedClaimItem;
    emails: VerifiedClaimItem[];
    phones: VerifiedClaimItem[];
    addresses: VerifiedClaimItem[];
    socialLinks: VerifiedClaimItem[];
  };
  talkingPoints: Array<{
    angle: string;
    pitch: string;
    groundedInFact: string;
    citations: number[];
  }>;
  citedSources: CitedSource[];
  dropped: DroppedItem[];
}

