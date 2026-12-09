import { lookup } from "node:dns/promises";
import net from "node:net";
import * as cheerio from "cheerio";
import { parseDomainHint, type TavilySearchHit } from "./search";
import type {
  QueryCategory,
  RawSearchResult,
  RetrievalOutput,
  RetrievalStats,
  SourceDocument,
  SourceTier,
} from "./types";

const TAVILY_EXTRACT_URL = "https://api.tavily.com/extract";
const TAVILY_EXTRACT_TIMEOUT_MS = 12_000;
const CHEERIO_FETCH_TIMEOUT_MS = 4_000;
const MAX_REDIRECTS = 2;
const MAX_SOURCES_TO_KEEP = 15;

// Business directories, data brokers, and profile aggregators ranked last
// and excluded as primary sources for official company contact details.
const AGGREGATOR_DOMAINS = new Set([
  "zaubacorp.com",
  "tofler.in",
  "tracxn.com",
  "crunchbase.com",
  "ambitionbox.com",
  "glassdoor.com",
  "glassdoor.co.in",
  "indiamart.com",
  "justdial.com",
  "tradeindia.com",
  "zoominfo.com",
  "rocketreach.co",
  "apollo.io",
  "owler.com",
  "dnb.com",
  "pitchbook.com",
  "craft.co",
  "signalhire.com",
  "lusha.com",
  "instafinancials.com",
  "thecompanycheck.com",
  "easyleadz.com",
  "sulekha.com",
  "pissedconsumer.com",
  "complaintsboard.com",
  "prospeo.io",
  "crustdata.com",
  "bizkonnect.ai",
  "graphiq.ai",
  "askcyborg.com",
  "tavily.com",
  "trackingi.com",
  "linkedin.com",
  "facebook.com",
  "instagram.com",
  "x.com",
  "twitter.com",
]);

// Common media/reference domains that should not be mistaken for the target company's official site.
const NON_OFFICIAL_MEDIA_DOMAINS = new Set([
  "wikipedia.org",
  "en.wikipedia.org",
  "economictimes.indiatimes.com",
  "indiatimes.com",
  "livemint.com",
  "moneycontrol.com",
  "business-standard.com",
  "reuters.com",
  "bloomberg.com",
  "forbes.com",
  "techcrunch.com",
  "yourstory.com",
  "inc42.com",
  "entrackr.com",
  "vccircle.com",
  "thehindubusinessline.com",
  "financialexpress.com",
  "ndtv.com",
  "cnbctv18.com",
  "youtube.com",
]);

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "ref_src",
  "source",
]);

/**
 * Extracts a clean hostname without leading "www.".
 */
export function getCleanDomain(urlString: string): string {
  try {
    return new URL(urlString).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Checks whether a domain matches a set of known root domains (exact or subdomain).
 */
function matchesDomainSet(domain: string, domainSet: Set<string>): boolean {
  if (!domain) return false;
  if (domainSet.has(domain)) return true;
  for (const candidate of domainSet) {
    if (domain.endsWith(`.${candidate}`)) return true;
  }
  return false;
}

/**
 * Normalizes a URL for deduplication:
 * - lowercases protocol & host
 * - strips hash fragments and common tracking query parameters
 * - strips trailing slash on non-root paths
 */
export function normalizeUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    parsed.hash = "";
    parsed.hostname = parsed.hostname.toLowerCase();

    for (const key of Array.from(parsed.searchParams.keys())) {
      if (key.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
      }
    }

    if (parsed.pathname.length > 1 && parsed.pathname.endsWith("/")) {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Checks whether an IPv4 or IPv6 literal falls inside a private, loopback,
 * link-local, CGNAT, or otherwise reserved non-public range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8 "this network"
    if (a === 10) return true; // 10.0.0.0/8 RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }

  if (version === 6) {
    const lower = ip.toLowerCase();
    // Handle IPv4-mapped IPv6 addresses like ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (lower.startsWith("::ffff:")) {
      const embedded = lower.slice("::ffff:".length);
      if (net.isIP(embedded) === 4) {
        return isPrivateOrReservedIp(embedded);
      }
      const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(embedded);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isPrivateOrReservedIp(ipv4);
      }
    }

    if (lower === "::" || lower === "::1") return true; // unspecified / loopback
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // fc00::/7 ULA
    if (
      lower.startsWith("fe8") ||
      lower.startsWith("fe9") ||
      lower.startsWith("fea") ||
      lower.startsWith("feb")
    ) {
      return true; // fe80::/10 link-local
    }
    if (lower.startsWith("ff")) return true; // multicast
    return false;
  }

  return true;
}

/**
 * Validates URL syntax, protocol, and hostname against SSRF rules.
 * Does not perform DNS lookup (see `assertSafePublicUrlWithDns` for direct fetches).
 */
export function isSafePublicHttpUrl(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }

    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (!host) return false;

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "metadata.google.internal"
    ) {
      return false;
    }

    if (net.isIP(host) !== 0) {
      return !isPrivateOrReservedIp(host);
    }

    // Require a public-looking hostname with a dot.
    return host.includes(".");
  } catch {
    return false;
  }
}

/**
 * Full SSRF validation including DNS resolution for direct HTTP fetches (cheerio fallback).
 */
async function assertSafePublicUrlWithDns(urlString: string): Promise<URL> {
  if (!isSafePublicHttpUrl(urlString)) {
    throw new Error(`Blocked unsafe URL: ${urlString}`);
  }

  const parsed = new URL(urlString);
  const host = parsed.hostname.replace(/^\[|\]$/g, "");

  if (net.isIP(host) !== 0) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error(`Blocked private IP URL: ${urlString}`);
    }
    return parsed;
  }

  const records = await lookup(host, { all: true });
  if (records.length === 0) {
    throw new Error(`DNS lookup returned no addresses for ${host}`);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new Error(`Blocked DNS resolution to private IP for ${host}`);
    }
  }

  return parsed;
}

/**
 * Deduplicates Tavily search hits by normalized URL, merging matched categories
 * and retaining the fullest available content.
 */
export function deduplicateSearchHits(hits: TavilySearchHit[]): {
  results: RawSearchResult[];
  ssrfBlockedCount: number;
} {
  const byNormalizedUrl = new Map<string, RawSearchResult>();
  let ssrfBlockedCount = 0;

  for (const hit of hits) {
    if (!isSafePublicHttpUrl(hit.url)) {
      ssrfBlockedCount += 1;
      continue;
    }

    const normalizedUrl = normalizeUrl(hit.url);
    if (!normalizedUrl) {
      ssrfBlockedCount += 1;
      continue;
    }

    const existing = byNormalizedUrl.get(normalizedUrl);
    if (!existing) {
      byNormalizedUrl.set(normalizedUrl, {
        title: hit.title,
        url: hit.url,
        normalizedUrl,
        domain: getCleanDomain(hit.url),
        snippet: hit.content,
        rawContent: hit.rawContent,
        publishedDate: hit.publishedDate,
        score: hit.score,
        matchedCategories: [hit.category],
      });
      continue;
    }

    if (!existing.matchedCategories.includes(hit.category)) {
      existing.matchedCategories.push(hit.category);
    }
    if ((hit.rawContent?.length ?? 0) > (existing.rawContent?.length ?? 0)) {
      existing.rawContent = hit.rawContent;
    }
    if (hit.content.length > existing.snippet.length) {
      existing.snippet = hit.content;
    }
    if (!existing.publishedDate && hit.publishedDate) {
      existing.publishedDate = hit.publishedDate;
    }
    if (hit.score > existing.score) {
      existing.score = hit.score;
    }
  }

  return {
    results: Array.from(byNormalizedUrl.values()),
    ssrfBlockedCount,
  };
}

/**
 * Identifies the most likely official domain for the target company.
 */
export function identifyOfficialDomain(
  companyName: string,
  results: RawSearchResult[],
  hint?: string
): string | null {
  const hintDomain = parseDomainHint(hint);
  if (hintDomain) {
    const exactOrSub = results.find(
      (r) => r.domain === hintDomain || r.domain.endsWith(`.${hintDomain}`)
    );
    if (exactOrSub) return exactOrSub.domain;
    return hintDomain;
  }

  // Build normalized company tokens (skip generic legal suffixes).
  const stopWords = new Set([
    "pvt",
    "ltd",
    "limited",
    "private",
    "inc",
    "corp",
    "llc",
    "llp",
    "india",
    "technologies",
    "technology",
    "solutions",
    "services",
    "group",
    "the",
  ]);
  const tokens = companyName
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));
  const joinedName = tokens.join("");

  const domainScores = new Map<string, number>();

  for (const r of results) {
    if (
      !r.domain ||
      matchesDomainSet(r.domain, AGGREGATOR_DOMAINS) ||
      matchesDomainSet(r.domain, NON_OFFICIAL_MEDIA_DOMAINS)
    ) {
      continue;
    }

    const domainRoot = r.domain.split(".")[0].replace(/[^a-z0-9]/g, "");
    let score = domainScores.get(r.domain) ?? 0;

    if (joinedName && domainRoot === joinedName) {
      score += 10;
    } else if (joinedName && domainRoot.includes(joinedName)) {
      score += 6;
    } else {
      for (const token of tokens) {
        if (domainRoot.includes(token)) {
          score += 3;
        }
      }
    }

    if (r.matchedCategories.includes("contacts")) score += 2;
    if (r.matchedCategories.includes("profile")) score += 1;

    try {
      const path = new URL(r.url).pathname.toLowerCase();
      if (path === "/" || path === "") score += 2;
      if (/\/(about|contact|team|leadership|company)/.test(path)) score += 2;
    } catch {
      // ignore invalid path
    }

    domainScores.set(r.domain, score);
  }

  let bestDomain: string | null = null;
  let bestScore = 0;
  for (const [domain, score] of domainScores.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestDomain = domain;
    }
  }

  return bestScore >= 3 ? bestDomain : null;
}

function isKeyCompanyPage(urlString: string): boolean {
  try {
    const path = new URL(urlString).pathname.toLowerCase();
    return (
      path === "/" ||
      path === "" ||
      /\/(about|about-us|company|team|leadership|management|contact|contact-us)/.test(
        path
      )
    );
  } catch {
    return false;
  }
}

interface TavilyExtractResponse {
  results?: Array<{
    url?: string;
    raw_content?: string;
  }>;
  failed_results?: Array<{
    url?: string;
    error?: string;
  }>;
}

async function runTavilyExtract(
  urls: string[],
  apiKey: string
): Promise<Map<string, string>> {
  const extracted = new Map<string, string>();
  if (urls.length === 0) return extracted;

  try {
    const response = await fetch(TAVILY_EXTRACT_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        urls: urls.slice(0, 20),
        extract_depth: "basic",
        include_images: false,
      }),
      signal: AbortSignal.timeout(TAVILY_EXTRACT_TIMEOUT_MS),
    });

    if (!response.ok) return extracted;
    const data = (await response.json()) as TavilyExtractResponse;

    for (const item of data.results ?? []) {
      if (item.url && item.raw_content?.trim()) {
        const norm = normalizeUrl(item.url);
        if (norm) {
          extracted.set(norm, item.raw_content.trim());
        }
      }
    }
  } catch {
    // Allow cheerio fallback to handle extraction if Tavily Extract times out.
  }

  return extracted;
}

/**
 * Fetches HTML with SSRF DNS validation and manual redirect checking (4s timeout),
 * then extracts clean readable text plus mailto:/tel: contact links via cheerio.
 */
async function fetchWithCheerioFallback(urlString: string): Promise<string | null> {
  let currentUrl = urlString;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const safeUrl = await assertSafePublicUrlWithDns(currentUrl);

    const response = await fetch(safeUrl.toString(), {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": "CompanyResearchAgent/1.0 (+https://vercel.com)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(CHEERIO_FETCH_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return null;
      currentUrl = new URL(location, safeUrl).toString();
      continue;
    }

    if (!response.ok) return null;

    const contentType = response.headers.get("content-type") || "";
    if (!contentType.includes("text/html") && !contentType.includes("application/xhtml")) {
      return null;
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    // Capture mailto:/tel: links before stripping boilerplate tags.
    const contactLinks: string[] = [];
    $("a[href^='mailto:'], a[href^='tel:']").each((_, el) => {
      const href = $(el).attr("href")?.trim();
      if (href) {
        contactLinks.push(href.replace(/^(mailto:|tel:)/i, "").split("?")[0]);
      }
    });

    $("script, style, noscript, svg, iframe").remove();
    const bodyText = $("body")
      .text()
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    if (!bodyText && contactLinks.length === 0) return null;

    const uniqueContacts = Array.from(new Set(contactLinks)).filter(Boolean);
    return uniqueContacts.length > 0
      ? `${bodyText}\n\nPublic Contact Links: ${uniqueContacts.join(", ")}`
      : bodyText;
  }

  return null;
}

function classifySourceTier(
  domain: string,
  officialDomain: string | null
): SourceTier {
  if (
    officialDomain &&
    (domain === officialDomain || domain.endsWith(`.${officialDomain}`))
  ) {
    return "official";
  }
  if (matchesDomainSet(domain, AGGREGATOR_DOMAINS)) {
    return "aggregator";
  }
  return "credible";
}

function computeRankScore(
  item: RawSearchResult,
  tier: SourceTier
): number {
  const tierWeight = tier === "official" ? 100 : tier === "credible" ? 50 : 10;
  const pageBonus = tier === "official" && isKeyCompanyPage(item.url) ? 20 : 0;
  const categoryBonus = item.matchedCategories.length * 5;
  const newsBonus = item.matchedCategories.includes("news") && tier === "credible" ? 10 : 0;
  return tierWeight + pageBonus + categoryBonus + newsBonus + item.score;
}

/**
 * Strips repeated navigation/menu/footer lines from official pages before passing text to the LLM.
 * Keeps the raw `text` field intact for the Stage 4 verifier.
 */
function buildCleanedLlmText(sources: SourceDocument[]): void {
  const officialSources = sources.filter((s) => s.tier === "official");

  // Count lines appearing across 2+ official pages (shared header/nav/footer items).
  const linePageCounts = new Map<string, number>();
  for (const src of officialSources) {
    const seenInPage = new Set<string>();
    for (const rawLine of src.text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.length >= 2 && line.length <= 140) {
        seenInPage.add(line);
      }
    }
    for (const line of seenInPage) {
      linePageCounts.set(line, (linePageCounts.get(line) ?? 0) + 1);
    }
  }

  const sharedNavLines = new Set<string>();
  if (officialSources.length >= 2) {
    for (const [line, count] of linePageCounts.entries()) {
      if (count >= 2) {
        sharedNavLines.add(line);
      }
    }
  }

  for (const src of sources) {
    if (src.tier !== "official") {
      src.llmText = src.text;
      continue;
    }

    const lines = src.text.split(/\r?\n/);
    const perPageCounts = new Map<string, number>();
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (line.length >= 2 && line.length <= 80) {
        perPageCounts.set(line, (perPageCounts.get(line) ?? 0) + 1);
      }
    }

    const kept: string[] = [];
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        if (kept.length > 0 && kept[kept.length - 1] !== "") {
          kept.push("");
        }
        continue;
      }
      if (sharedNavLines.has(line)) continue;
      if ((perPageCounts.get(line) ?? 0) >= 3) continue;
      kept.push(line);
    }

    const cleaned = kept.join("\n").trim();
    // Fall back to original text if stripping was overly aggressive on a minimal page.
    src.llmText = cleaned.length >= 100 ? cleaned : src.text;
  }
}

/**
 * Stage 2: Deduplicates search results, identifies the official domain,
 * enriches key company pages via Tavily Extract (with SSRF-safe cheerio fallback),
 * ranks sources (official -> credible -> aggregator), and assigns S1..Sn IDs.
 */
export async function executeRetrievalStage(
  companyName: string,
  hits: TavilySearchHit[],
  plannedQueries: RetrievalOutput["plannedQueries"],
  queriesSucceeded: number,
  initialWarnings: string[],
  hint?: string,
  apiKey = process.env.TAVILY_API_KEY
): Promise<RetrievalOutput> {
  if (!apiKey) {
    throw new Error("TAVILY_API_KEY is not configured.");
  }

  const warnings = [...initialWarnings];
  const { results: deduped, ssrfBlockedCount: urlFilterBlocked } =
    deduplicateSearchHits(hits);
  let ssrfBlockedCount = urlFilterBlocked;

  const officialDomain = identifyOfficialDomain(companyName, deduped, hint);

  // Allowed URLs set ensures we ONLY ever extract/fetch URLs returned by Tavily.
  const allowedUrlSet = new Set(deduped.map((r) => r.normalizedUrl));

  // Select up to 4 candidate official /about, /team, /contact, or root pages for full extraction.
  const extractionCandidates = deduped
    .filter((r) => {
      const isOfficial =
        officialDomain &&
        (r.domain === officialDomain || r.domain.endsWith(`.${officialDomain}`));
      const needsRichText = !r.rawContent || r.rawContent.length < 800;
      return isOfficial && isKeyCompanyPage(r.url) && needsRichText;
    })
    .slice(0, 4);

  const candidateUrls = extractionCandidates
    .map((r) => r.url)
    .filter((u) => {
      const norm = normalizeUrl(u);
      return Boolean(norm && allowedUrlSet.has(norm) && isSafePublicHttpUrl(u));
    });

  // 1. Tavily Extract first
  const tavilyExtractedMap = await runTavilyExtract(candidateUrls, apiKey);
  let tavilyExtractedCount = 0;
  let cheerioFallbackCount = 0;

  // Apply Tavily Extract text, and run cheerio fallback (4s timeout) only where extract came back empty/short.
  const fallbackTargets: RawSearchResult[] = [];
  for (const candidate of extractionCandidates) {
    const extractedText = tavilyExtractedMap.get(candidate.normalizedUrl);
    if (extractedText && extractedText.length >= 200) {
      candidate.rawContent = extractedText;
      tavilyExtractedCount += 1;
    } else {
      fallbackTargets.push(candidate);
    }
  }

  const fallbackResults = await Promise.allSettled(
    fallbackTargets.map(async (target) => {
      if (!allowedUrlSet.has(target.normalizedUrl)) {
        throw new Error(`Blocked URL not from Tavily results: ${target.url}`);
      }
      const text = await fetchWithCheerioFallback(target.url);
      return { target, text };
    })
  );

  for (const res of fallbackResults) {
    if (res.status === "fulfilled" && res.value.text) {
      const { target, text } = res.value;
      if (text.length > (target.rawContent?.length ?? 0)) {
        target.rawContent = text;
        cheerioFallbackCount += 1;
      }
    } else if (res.status === "rejected") {
      const msg = res.reason instanceof Error ? res.reason.message : "";
      if (msg.startsWith("Blocked ")) {
        ssrfBlockedCount += 1;
        warnings.push(msg);
      }
    }
  }

  // Classify, rank, and assign S1..Sn IDs while preserving full text.
  const ranked = deduped
    .map((item) => {
      const tier = classifySourceTier(item.domain, officialDomain);
      return {
        item,
        tier,
        rankScore: computeRankScore(item, tier),
      };
    })
    .sort((a, b) => b.rankScore - a.rankScore)
    .slice(0, MAX_SOURCES_TO_KEEP);

  const sources: SourceDocument[] = ranked.map(({ item, tier }, index) => {
    const usedTavilyExtract = tavilyExtractedMap.has(item.normalizedUrl);
    const usedCheerio =
      !usedTavilyExtract &&
      fallbackTargets.some((t) => t.normalizedUrl === item.normalizedUrl) &&
      Boolean(item.rawContent);

    const fullText = (item.rawContent || item.snippet || "").trim();

    return {
      id: `S${index + 1}`,
      title: item.title,
      url: item.url,
      domain: item.domain,
      publishedDate: item.publishedDate,
      tier,
      isAggregator: tier === "aggregator",
      isLinkedIn:
        item.domain === "linkedin.com" || item.domain.endsWith(".linkedin.com"),
      matchedCategories: item.matchedCategories as QueryCategory[],
      text: fullText,
      llmText: fullText,
      extractionMethod: usedTavilyExtract
        ? "tavily_extract"
        : usedCheerio
          ? "cheerio_fallback"
          : "tavily_search",
    };
  });

  buildCleanedLlmText(sources);

  const stats: RetrievalStats = {
    queriesPlanned: plannedQueries.length,
    queriesSucceeded,
    rawResultsCount: hits.length,
    deduplicatedCount: deduped.length,
    tavilyExtractedCount,
    cheerioFallbackCount,
    ssrfBlockedCount,
  };

  return {
    plannedQueries,
    officialDomain,
    sources,
    stats,
    warnings,
  };
}
