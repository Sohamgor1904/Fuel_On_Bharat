import type { VerifiedBrief } from "./types";

const CSV_HEADERS = [
  "company",
  "domain",
  "overview",
  "size",
  "HQ",
  "offices",
  "news",
  "decision makers",
  "emails",
  "phones",
  "addresses",
  "socials",
  "talking points",
  "sources",
] as const;

/**
 * Escapes a single CSV field per RFC 4180: doubles internal quotes and wraps
 * the field in double quotes whenever it contains commas, quotes, or newlines.
 */
export function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r\n/g, "\n");
  if (/[",\n\r]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

/**
 * Serializes a VerifiedBrief into a two-line CSV string (header + one company row).
 */
export function briefToCsv(brief: VerifiedBrief): string {
  const sourceByNumber = new Map(
    brief.citedSources.map((src) => [src.number, src.url])
  );

  const newsText = brief.recentNews
    .map((item) => {
      const firstUrl = item.citations
        .map((num) => sourceByNumber.get(num))
        .find((u): u is string => Boolean(u));
      return `${item.headline} | ${item.date} | ${firstUrl ?? ""}`;
    })
    .join(" ; ");

  const decisionMakersText = brief.decisionMakers
    .map((dm) => `${dm.name} - ${dm.role}`)
    .join(" ; ");

  const talkingPointsText = brief.talkingPoints
    .map((tp, idx) => `${idx + 1}. ${tp.angle}: ${tp.pitch}`)
    .join(" ; ");

  const sourcesText = brief.citedSources
    .map((src) => `[${src.number}] ${src.url}`)
    .join(" ; ");

  const row = [
    brief.resolvedEntity.name,
    brief.resolvedEntity.domain,
    brief.overview.text,
    brief.size.text,
    brief.locations.headquarters,
    brief.locations.offices.join(" ; "),
    newsText,
    decisionMakersText,
    brief.contacts.emails.map((e) => e.value).join(" ; "),
    brief.contacts.phones.map((p) => p.value).join(" ; "),
    brief.contacts.addresses.map((a) => a.value).join(" ; "),
    brief.contacts.socialLinks.map((s) => s.value).join(" ; "),
    talkingPointsText,
    sourcesText,
  ];

  const headerLine = CSV_HEADERS.map((h) => escapeCsvCell(h)).join(",");
  const rowLine = row.map((cell) => escapeCsvCell(cell)).join(",");

  // Include UTF-8 BOM so Excel on Windows displays currency symbols (e.g. ₹) cleanly.
  return `\uFEFF${headerLine}\r\n${rowLine}\r\n`;
}

/**
 * Triggers a browser download of the brief as `<company-slug>-brief.csv`.
 */
export function downloadBriefCsv(brief: VerifiedBrief): void {
  const csvContent = briefToCsv(brief);
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);

  const slug = brief.resolvedEntity.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "company";

  const link = document.createElement("a");
  link.href = url;
  link.download = `${slug}-brief.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
