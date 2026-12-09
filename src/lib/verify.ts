import type {
  CitedSource,
  CompanyBriefDraft,
  DroppedItem,
  SourceDocument,
  VerifiedBrief,
  VerifiedClaimItem,
} from "./types";

const ROLE_KEYWORDS = new Set([
  "ceo",
  "cfo",
  "cto",
  "coo",
  "cco",
  "cmo",
  "cio",
  "chro",
  "founder",
  "cofounder",
  "co-founder",
  "managing",
  "director",
  "chairman",
  "chairperson",
  "president",
  "vice",
  "vp",
  "head",
  "chief",
  "officer",
  "secretary",
  "executive",
  "partner",
  "leader",
  "gm",
]);

const OFFICE_CONTEXT_REGEX =
  /\b(office|offices|branch|branches|hub|hubs|center|centers|centre|centres|facility|facilities|warehouse|warehouses|regional|headquarters|hq|operations|depot|depots|station|stations|located)\b/i;

const FORMER_AFFILIATION_REGEX =
  /\b(former|formerly|ex-|veteran|previous|previously|erstwhile)\b/i;

const NEWS_STOPWORDS = new Set([
  "that",
  "this",
  "with",
  "from",
  "into",
  "over",
  "amid",
  "after",
  "before",
  "about",
  "under",
  "their",
  "there",
  "these",
  "those",
  "will",
  "have",
  "been",
  "being",
  "year",
  "years",
  "india",
  "company",
  "limited",
  "report",
  "reports",
  "announces",
  "launches",
  "market",
]);

const COMPANY_STOPWORDS = new Set([
  "pvt",
  "ltd",
  "limited",
  "private",
  "inc",
  "corp",
  "llc",
  "llp",
  "company",
  "group",
  "india",
  "the",
  "and",
  "express",
  "services",
  "solutions",
  "technologies",
]);

const ADDRESS_STOPWORDS = new Set([
  "and",
  "the",
  "for",
  "near",
  "opp",
  "opposite",
  "floor",
  "plot",
  "india",
]);

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isNotListed(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return !lower || lower === "not publicly listed" || lower === "n/a" || lower === "none";
}

/**
 * Filters raw sourceIds against the S1..Sn map and enforces the policy that
 * LinkedIn and aggregator domains are valid ONLY for `size` and `socialLinks`.
 */
function filterValidSources(
  rawIds: string[],
  sourceMap: Map<string, SourceDocument>,
  options: {
    allowAggregatorAndLinkedIn: boolean;
    field: string;
    value: string;
    dropped: DroppedItem[];
  }
): SourceDocument[] {
  const valid: SourceDocument[] = [];
  const seen = new Set<string>();

  for (const rawId of rawIds) {
    const id = rawId.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const src = sourceMap.get(id);
    if (!src) {
      options.dropped.push({
        field: options.field,
        value: `${options.value} [${id}]`,
        reason: `Fake or unknown sourceId "${id}" not in S1..Sn map`,
      });
      continue;
    }

    if (!options.allowAggregatorAndLinkedIn && (src.isAggregator || src.isLinkedIn)) {
      const kind = src.isLinkedIn ? "LinkedIn" : "aggregator";
      options.dropped.push({
        field: options.field,
        value: `${options.value} [${id}]`,
        reason: `${kind} source (${src.domain}) is allowed only for size and socialLinks`,
      });
      continue;
    }

    valid.push(src);
  }

  return valid;
}

/**
 * Extracts numeric tokens (like 6,141, 1,438,000, 7%) normalized without commas.
 */
function extractNormalizedNumbers(text: string): string[] {
  const matches = text.match(/\d+(?:[.,]\d+)*/g) ?? [];
  return Array.from(
    new Set(
      matches.map((m) => m.replace(/,(?=\d)/g, "")).filter(Boolean)
    )
  );
}

/**
 * Verifies every numeric figure in `text` appears in at least one cited source's raw text.
 * Returns any numbers that were NOT found.
 */
function findMissingNumbers(
  text: string,
  citedSources: SourceDocument[]
): string[] {
  const numbers = extractNormalizedNumbers(text);
  if (numbers.length === 0) return [];

  const normalizedHaystacks = citedSources.map((src) =>
    `${src.title} ${src.text}`.replace(/,(?=\d)/g, "")
  );

  const missing: string[] = [];
  for (const num of numbers) {
    const pattern = new RegExp(`(?<!\\d)${escapeRegex(num)}(?![\\d.])`);
    const found = normalizedHaystacks.some((haystack) => pattern.test(haystack));
    if (!found) {
      missing.push(num);
    }
  }
  return missing;
}

/**
 * Builds searchable company name aliases (e.g. "Blue Dart Express Limited" -> ["blue dart", "bluedart"]).
 */
function buildCompanyAliases(companyName: string, resolvedName: string): string[] {
  const aliases = new Set<string>();

  for (const raw of [companyName, resolvedName]) {
    const cleaned = raw
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2 && !COMPANY_STOPWORDS.has(t));

    if (cleaned.length >= 1) {
      aliases.add(cleaned.join(" "));
      aliases.add(cleaned.join(""));
    }
    if (cleaned.length === 1) {
      aliases.add(cleaned[0]);
    }
  }

  return Array.from(aliases).filter((a) => a.length >= 3);
}

/**
 * Checks whether a cited non-aggregator source ties the decision-maker's name
 * to the target company and/or a leadership role without cross-company misattribution.
 */
function sourceConfirmsDecisionMaker(
  name: string,
  role: string,
  src: SourceDocument,
  companyAliases: string[]
): { ok: boolean; reason?: string } {
  const normName = normalizeWhitespace(name).toLowerCase();
  if (!normName || normName.length < 3) {
    return { ok: false, reason: "Empty or invalid person name" };
  }

  const normText = normalizeWhitespace(src.text).toLowerCase();
  const normTitle = normalizeWhitespace(src.title).toLowerCase();

  // Locate all occurrences of the person's full name in the source text.
  const occurrences: number[] = [];
  let searchFrom = 0;
  while (searchFrom < normText.length) {
    const idx = normText.indexOf(normName, searchFrom);
    if (idx === -1) break;
    occurrences.push(idx);
    searchFrom = idx + normName.length;
  }

  if (occurrences.length === 0) {
    return { ok: false, reason: `Name "${name}" not found in ${src.id} raw text` };
  }

  const roleTokens = role
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !["and", "of", "the", "for"].includes(t));

  let sawFormerOrCrossCompany = false;

  for (const idx of occurrences) {
    const windowStart = Math.max(0, idx - 260);
    const windowEnd = Math.min(normText.length, idx + normName.length + 260);
    const window = normText.slice(windowStart, windowEnd);

    const tightStart = Math.max(0, idx - 120);
    const tightEnd = Math.min(normText.length, idx + normName.length + 120);
    const tight = normText.slice(tightStart, tightEnd);

    const hasRoleInWindow =
      roleTokens.some((tok) =>
        new RegExp(`\\b${escapeRegex(tok)}\\b`, "i").test(window)
      ) ||
      Array.from(ROLE_KEYWORDS).some((kw) =>
        new RegExp(`\\b${escapeRegex(kw)}\\b`, "i").test(window)
      );

    const hasCompanyInWindow =
      src.tier === "official" ||
      companyAliases.some((alias) => window.includes(alias));

    if (!hasRoleInWindow && !hasCompanyInWindow) {
      continue;
    }

    // Reject former/veteran references near the target company or person (e.g. "Blue Dart veteran Anil Khanna").
    const hasFormerNearPerson = FORMER_AFFILIATION_REGEX.test(tight);
    const hasCrossCompanyAppoints =
      src.tier !== "official" &&
      /(?:appoints|names|hires|ropes in|elevates)\s+[^.]{0,80}$/i.test(
        normText.slice(Math.max(0, idx - 100), idx + normName.length)
      ) &&
      !companyAliases.some((alias) =>
        normTitle.startsWith(alias) ||
        new RegExp(`\\b${escapeRegex(alias)}\\s+(?:appoints|names|hires|elevates)\\b`, "i").test(
          `${normTitle} ${tight}`
        )
      );

    if (hasFormerNearPerson || hasCrossCompanyAppoints) {
      sawFormerOrCrossCompany = true;
      continue;
    }

    // On third-party pages, require the target company alias to actually appear near the person
    // AND a role/company tie so unrelated articles don't slip through.
    if (src.tier !== "official" && !companyAliases.some((alias) => window.includes(alias))) {
      continue;
    }

    if (hasRoleInWindow && hasCompanyInWindow) {
      return { ok: true };
    }
  }

  return {
    ok: false,
    reason: sawFormerOrCrossCompany
      ? `Rejected cross-company or former-role reference for "${name}" in ${src.id}`
      : `Name "${name}" in ${src.id} lacked nearby target-company and role context`,
  };
}

function formatTavilyDate(rawDate: string | null): string | null {
  if (!rawDate) return null;
  const parsed = new Date(rawDate);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return rawDate.trim() || null;
}

function getHeadlineKeywords(headline: string): string[] {
  return Array.from(
    new Set(
      headline
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !NEWS_STOPWORDS.has(w))
    )
  );
}

function sourceMatchesHeadline(headline: string, src: SourceDocument): boolean {
  const keywords = getHeadlineKeywords(headline);
  if (keywords.length === 0) return false;

  const haystack = `${src.title} ${src.text}`.toLowerCase();
  const hits = keywords.filter((kw) => haystack.includes(kw)).length;
  const required = Math.min(keywords.length, Math.max(2, Math.ceil(keywords.length * 0.4)));
  return hits >= required;
}

function cityHasOfficeContext(city: string, src: SourceDocument): boolean {
  const cleanCity = city.split(",")[0].trim().toLowerCase();
  if (cleanCity.length < 2) return false;

  // Scope checks per line/sentence so an "Office:" heading on an earlier line
  // does not bleed into a subsequent customer-care phone directory line.
  const segments = src.text
    .split(/\r?\n|(?<=[.!?])\s+/)
    .map((s) => normalizeWhitespace(s).toLowerCase())
    .filter(Boolean);

  const cityRegex = new RegExp(`\\b${escapeRegex(cleanCity)}\\b`, "i");

  for (const segment of segments) {
    let match: RegExpExecArray | null;
    const localRegex = new RegExp(cityRegex.source, "gi");
    while ((match = localRegex.exec(segment)) !== null) {
      const start = Math.max(0, match.index - 90);
      const end = Math.min(segment.length, match.index + cleanCity.length + 90);
      const window = segment.slice(start, end);
      if (OFFICE_CONTEXT_REGEX.test(window)) {
        return true;
      }
    }
  }

  return false;
}

function sourceMatchesAddress(address: string, src: SourceDocument): boolean {
  const haystack = normalizeWhitespace(src.text).toLowerCase();
  const tokens = address
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !ADDRESS_STOPWORDS.has(t));

  if (tokens.length === 0) return false;

  // Any 5-6 digit postal/PIN code in the address must match if present.
  const pinCodes = tokens.filter((t) => /^\d{5,6}$/.test(t));
  if (pinCodes.some((pin) => !haystack.includes(pin))) {
    return false;
  }

  const hits = tokens.filter((t) => haystack.includes(t)).length;
  return hits >= Math.max(2, Math.ceil(tokens.length * 0.6));
}

function getDomainFromUrl(rawUrl: string): string {
  try {
    const withProto = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    return new URL(withProto).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function sourceMatchesSocialLink(socialUrl: string, src: SourceDocument): boolean {
  try {
    const parsed = new URL(socialUrl);
    const needle = `${parsed.hostname.replace(/^www\./i, "")}${parsed.pathname}`
      .replace(/\/+$/, "")
      .toLowerCase();
    return (
      src.url.toLowerCase().includes(needle) ||
      src.text.toLowerCase().includes(needle)
    );
  } catch {
    return false;
  }
}

/**
 * Stage 4: Pure TypeScript deterministic verifier (zero LLM calls).
 * Validates every claim, citation, figure, contact, decision-maker, office, and news item
 * against the raw extracted text of S1..Sn, removes or downgrades unverified items,
 * logs every drop with its reason, and numbers only the sources actually cited ([1], [2]...).
 */
export function verifyBrief(params: {
  companyName: string;
  officialDomain: string | null;
  draft: CompanyBriefDraft;
  sources: SourceDocument[];
}): VerifiedBrief {
  const { companyName, officialDomain, draft, sources } = params;
  const sourceMap = new Map(sources.map((s) => [s.id, s]));
  const dropped: DroppedItem[] = [];
  const companyAliases = buildCompanyAliases(companyName, draft.resolvedEntity.name);

  // 1. Overview (no aggregator/LinkedIn, verify numbers; drop unverified sentences if needed)
  let overviewText = draft.overview.text.trim();
  let overviewSources = isNotListed(overviewText)
    ? []
    : filterValidSources(draft.overview.sourceIds, sourceMap, {
        allowAggregatorAndLinkedIn: false,
        field: "overview",
        value: "overview",
        dropped,
      });

  if (overviewSources.length > 0) {
    const missingOverviewNums = findMissingNumbers(overviewText, overviewSources);
    if (missingOverviewNums.length > 0) {
      const sentences = overviewText.split(/(?<=[.!?])\s+/);
      const keptSentences: string[] = [];
      for (const sentence of sentences) {
        const missingInSentence = findMissingNumbers(sentence, overviewSources);
        if (missingInSentence.length === 0) {
          keptSentences.push(sentence);
        } else {
          dropped.push({
            field: "overview",
            value: sentence,
            reason: `Number(s) [${missingInSentence.join(", ")}] not found in cited sources`,
          });
        }
      }
      if (keptSentences.length > 0) {
        overviewText = keptSentences.join(" ");
      } else {
        overviewText = "Not publicly listed";
        overviewSources = [];
      }
    }
  } else if (!isNotListed(overviewText)) {
    dropped.push({
      field: "overview",
      value: overviewText,
      reason: "No verified non-aggregator source remained",
    });
    overviewText = "Not publicly listed";
  } else {
    overviewText = "Not publicly listed";
  }

  // 2. Size (LinkedIn and aggregators ARE allowed, verify numbers)
  let sizeText = draft.size.text.trim();
  let sizeSources = isNotListed(sizeText)
    ? []
    : filterValidSources(draft.size.sourceIds, sourceMap, {
        allowAggregatorAndLinkedIn: true,
        field: "size",
        value: sizeText,
        dropped,
      });

  if (sizeSources.length > 0) {
    const missingSizeNums = findMissingNumbers(sizeText, sizeSources);
    if (missingSizeNums.length > 0) {
      dropped.push({
        field: "size",
        value: sizeText,
        reason: `Number(s) [${missingSizeNums.join(", ")}] not found in cited sources`,
      });
      sizeText = "Not publicly listed";
      sizeSources = [];
    }
  } else if (!isNotListed(sizeText)) {
    dropped.push({
      field: "size",
      value: sizeText,
      reason: "No verified source remained",
    });
    sizeText = "Not publicly listed";
  } else {
    sizeText = "Not publicly listed";
  }

  // 3. Locations (no aggregator/LinkedIn; HQ text check + office-context check)
  let locationSources = filterValidSources(draft.locations.sourceIds, sourceMap, {
    allowAggregatorAndLinkedIn: false,
    field: "locations",
    value: draft.locations.headquarters,
    dropped,
  });

  let headquarters = draft.locations.headquarters.trim();
  if (isNotListed(headquarters)) {
    headquarters = "Not publicly listed";
  } else {
    const hqCity = headquarters.split(",")[0].trim().toLowerCase();
    const hqFound =
      hqCity.length >= 2 &&
      locationSources.some((src) =>
        src.text.toLowerCase().includes(hqCity)
      );
    if (!hqFound) {
      dropped.push({
        field: "locations.headquarters",
        value: headquarters,
        reason: "Headquarters city not found in cited non-aggregator sources",
      });
      headquarters = "Not publicly listed";
    }
  }

  const verifiedOffices: string[] = [];
  for (const office of draft.locations.offices) {
    const cleanOffice = office.trim();
    if (!cleanOffice || isNotListed(cleanOffice)) continue;
    const hasOfficeContext = locationSources.some((src) =>
      cityHasOfficeContext(cleanOffice, src)
    );
    if (hasOfficeContext) {
      verifiedOffices.push(cleanOffice);
    } else {
      dropped.push({
        field: "locations.offices",
        value: cleanOffice,
        reason:
          "City did not appear near an office/branch/hub keyword in cited sources",
      });
    }
  }

  if (isNotListed(headquarters) && verifiedOffices.length === 0) {
    locationSources = [];
  }

  // 4. Recent News (no aggregator/LinkedIn, headline words in source, numbers in source, date from Tavily)
  const verifiedNews: Array<{
    headline: string;
    date: string;
    summary: string;
    sourceIds: string[];
  }> = [];

  for (const item of draft.recentNews) {
    const candidateSources = filterValidSources(item.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "recentNews",
      value: item.headline,
      dropped,
    });

    const headlineMatchingSources = candidateSources.filter((src) =>
      sourceMatchesHeadline(item.headline, src)
    );

    if (headlineMatchingSources.length === 0) {
      dropped.push({
        field: "recentNews",
        value: item.headline,
        reason: "Headline keywords not confirmed in cited sources",
      });
      continue;
    }

    const missingNewsNums = findMissingNumbers(
      `${item.headline} ${item.summary}`,
      headlineMatchingSources
    );
    if (missingNewsNums.length > 0) {
      dropped.push({
        field: "recentNews",
        value: item.headline,
        reason: `Number(s) [${missingNewsNums.join(", ")}] not found in cited sources`,
      });
      continue;
    }

    const tavilyDate =
      headlineMatchingSources
        .map((src) => formatTavilyDate(src.publishedDate))
        .find((d): d is string => Boolean(d)) ?? "Date not listed";

    verifiedNews.push({
      headline: item.headline.trim(),
      date: tavilyDate,
      summary: item.summary.trim(),
      sourceIds: headlineMatchingSources.map((s) => s.id),
    });
  }

  // 5. Decision-Makers (no aggregator/LinkedIn, name near company & role, reject cross-company cases)
  const verifiedDecisionMakers: Array<{
    name: string;
    role: string;
    sourceIds: string[];
  }> = [];

  for (const dm of draft.decisionMakers) {
    const candidateSources = filterValidSources(dm.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "decisionMakers",
      value: dm.name,
      dropped,
    });

    const confirmedIds: string[] = [];
    const rejectionReasons: string[] = [];

    for (const src of candidateSources) {
      const check = sourceConfirmsDecisionMaker(
        dm.name,
        dm.role,
        src,
        companyAliases
      );
      if (check.ok) {
        confirmedIds.push(src.id);
      } else if (check.reason) {
        rejectionReasons.push(check.reason);
      }
    }

    if (confirmedIds.length > 0) {
      verifiedDecisionMakers.push({
        name: dm.name.trim(),
        role: dm.role.trim(),
        sourceIds: confirmedIds,
      });
    } else {
      dropped.push({
        field: "decisionMakers",
        value: `${dm.name} (${dm.role})`,
        reason:
          rejectionReasons[0] ||
          "No valid non-aggregator source confirmed target-company leadership tie",
      });
    }
  }

  // 6. Contacts — verified per item against its own sourceIds
  let websiteValue = draft.contacts.website.value.trim();
  let websiteSourceIds: string[] = [];
  if (!isNotListed(websiteValue)) {
    const candidateWebsiteSources = filterValidSources(
      draft.contacts.website.sourceIds,
      sourceMap,
      {
        allowAggregatorAndLinkedIn: false,
        field: "contacts.website",
        value: websiteValue,
        dropped,
      }
    );
    const websiteDomain = getDomainFromUrl(websiteValue);
    const matchingWebsiteSources = candidateWebsiteSources.filter((src) => {
      if (!websiteDomain) return false;
      return (
        src.domain === websiteDomain ||
        src.domain.endsWith(`.${websiteDomain}`) ||
        websiteDomain.endsWith(`.${src.domain}`) ||
        (officialDomain !== null && websiteDomain === officialDomain) ||
        src.text.toLowerCase().includes(websiteDomain)
      );
    });

    if (matchingWebsiteSources.length > 0) {
      websiteSourceIds = matchingWebsiteSources.map((s) => s.id);
    } else {
      dropped.push({
        field: "contacts.website",
        value: websiteValue,
        reason: "Website domain not verified in cited non-aggregator sources",
      });
      websiteValue = "Not publicly listed";
    }
  } else {
    websiteValue = "Not publicly listed";
  }

  const verifiedEmails: Array<{ value: string; sourceIds: string[] }> = [];
  for (const emailItem of draft.contacts.emails) {
    const cleanEmail = emailItem.value.trim();
    if (!cleanEmail || isNotListed(cleanEmail)) continue;
    const candidateSources = filterValidSources(emailItem.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "contacts.emails",
      value: cleanEmail,
      dropped,
    });
    const matchedIds = candidateSources
      .filter((src) => src.text.toLowerCase().includes(cleanEmail.toLowerCase()))
      .map((s) => s.id);

    if (matchedIds.length > 0) {
      verifiedEmails.push({ value: cleanEmail, sourceIds: matchedIds });
    } else {
      dropped.push({
        field: "contacts.emails",
        value: cleanEmail,
        reason: "Email not found in cited non-aggregator source text",
      });
    }
  }

  const verifiedPhones: Array<{ value: string; sourceIds: string[] }> = [];
  for (const phoneItem of draft.contacts.phones) {
    const cleanPhone = phoneItem.value.trim();
    if (!cleanPhone || isNotListed(cleanPhone)) continue;
    const candidateSources = filterValidSources(phoneItem.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "contacts.phones",
      value: cleanPhone,
      dropped,
    });
    const phoneDigits = cleanPhone.replace(/\D/g, "");
    const matchedIds =
      phoneDigits.length >= 8
        ? candidateSources
            .filter((src) =>
              src.text.replace(/[\s().-]+/g, "").includes(phoneDigits)
            )
            .map((s) => s.id)
        : [];

    if (matchedIds.length > 0) {
      verifiedPhones.push({ value: cleanPhone, sourceIds: matchedIds });
    } else {
      dropped.push({
        field: "contacts.phones",
        value: cleanPhone,
        reason: "Phone digits not found in cited non-aggregator source text",
      });
    }
  }

  const verifiedAddresses: Array<{ value: string; sourceIds: string[] }> = [];
  for (const addrItem of draft.contacts.addresses) {
    const cleanAddr = addrItem.value.trim();
    if (!cleanAddr || isNotListed(cleanAddr)) continue;
    const candidateSources = filterValidSources(addrItem.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "contacts.addresses",
      value: cleanAddr,
      dropped,
    });
    const matchedIds = candidateSources
      .filter((src) => sourceMatchesAddress(cleanAddr, src))
      .map((s) => s.id);

    if (matchedIds.length > 0) {
      verifiedAddresses.push({ value: cleanAddr, sourceIds: matchedIds });
    } else {
      dropped.push({
        field: "contacts.addresses",
        value: cleanAddr,
        reason: "Address text not verified in cited non-aggregator sources",
      });
    }
  }

  const verifiedSocialLinks: Array<{ value: string; sourceIds: string[] }> = [];
  for (const socialItem of draft.contacts.socialLinks) {
    const cleanSocial = socialItem.value.trim();
    if (!cleanSocial || isNotListed(cleanSocial)) continue;
    const candidateSources = filterValidSources(socialItem.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: true,
      field: "contacts.socialLinks",
      value: cleanSocial,
      dropped,
    });
    const matchedIds = candidateSources
      .filter((src) => sourceMatchesSocialLink(cleanSocial, src))
      .map((s) => s.id);

    if (matchedIds.length > 0) {
      verifiedSocialLinks.push({ value: cleanSocial, sourceIds: matchedIds });
    } else {
      dropped.push({
        field: "contacts.socialLinks",
        value: cleanSocial,
        reason: "Social URL not found in cited sources",
      });
    }
  }

  // 7. Talking Points (strip invalid/aggregator/LinkedIn sourceIds; drop if none remain)
  const verifiedTalkingPoints: Array<{
    angle: string;
    pitch: string;
    groundedInFact: string;
    sourceIds: string[];
  }> = [];

  for (const tp of draft.talkingPoints) {
    const validTpSources = filterValidSources(tp.sourceIds, sourceMap, {
      allowAggregatorAndLinkedIn: false,
      field: "talkingPoints",
      value: tp.angle,
      dropped,
    });

    if (validTpSources.length > 0) {
      verifiedTalkingPoints.push({
        angle: tp.angle.trim(),
        pitch: tp.pitch.trim(),
        groundedInFact: tp.groundedInFact.trim(),
        sourceIds: validTpSources.map((s) => s.id),
      });
    } else {
      dropped.push({
        field: "talkingPoints",
        value: tp.angle,
        reason: "Talking point had no valid non-aggregator source citation",
      });
    }
  }

  // 8. Number ONLY the sources actually cited ([1], [2], ...) in display order.
  const citationMap = new Map<string, number>();
  const citedSources: CitedSource[] = [];

  const mapCitations = (sourceIds: string[]): number[] => {
    const numbers: number[] = [];
    for (const id of sourceIds) {
      let num = citationMap.get(id);
      if (num === undefined) {
        const src = sourceMap.get(id);
        if (!src) continue;
        num = citedSources.length + 1;
        citationMap.set(id, num);
        citedSources.push({
          number: num,
          id: src.id,
          title: src.title,
          url: src.url,
          domain: src.domain,
          tier: src.tier,
          publishedDate: formatTavilyDate(src.publishedDate),
        });
      }
      if (!numbers.includes(num)) {
        numbers.push(num);
      }
    }
    return numbers;
  };

  const toVerifiedClaims = (
    items: Array<{ value: string; sourceIds: string[] }>
  ): VerifiedClaimItem[] =>
    items.map((item) => ({
      value: item.value,
      citations: mapCitations(item.sourceIds),
    }));

  return {
    resolvedEntity: draft.resolvedEntity,
    overview: {
      text: overviewText,
      citations: mapCitations(overviewSources.map((s) => s.id)),
    },
    size: {
      text: sizeText,
      citations: mapCitations(sizeSources.map((s) => s.id)),
    },
    locations: {
      headquarters,
      offices: verifiedOffices,
      citations: mapCitations(locationSources.map((s) => s.id)),
    },
    recentNews: verifiedNews.map((item) => ({
      headline: item.headline,
      date: item.date,
      summary: item.summary,
      citations: mapCitations(item.sourceIds),
    })),
    decisionMakers: verifiedDecisionMakers.map((dm) => ({
      name: dm.name,
      role: dm.role,
      citations: mapCitations(dm.sourceIds),
    })),
    contacts: {
      website: {
        value: websiteValue,
        citations: mapCitations(websiteSourceIds),
      },
      emails: toVerifiedClaims(verifiedEmails),
      phones: toVerifiedClaims(verifiedPhones),
      addresses: toVerifiedClaims(verifiedAddresses),
      socialLinks: toVerifiedClaims(verifiedSocialLinks),
    },
    talkingPoints: verifiedTalkingPoints.map((tp) => ({
      angle: tp.angle,
      pitch: tp.pitch,
      groundedInFact: tp.groundedInFact,
      citations: mapCitations(tp.sourceIds),
    })),
    citedSources,
    dropped,
  };
}
