/**
 * CLI helper for Phase 1: prints ranked sources for 3 companies via /api/test-sources.
 * Run `npm run dev` in one terminal, then run `npm run test:sources` in another.
 * Optional args: node scripts/test-sources.mjs "Blue Dart" "VRL Logistics" "Zoho"
 */

const baseUrl = process.env.BASE_URL || "http://localhost:3000";
const args = process.argv.slice(2);
const companies = args.length > 0 ? args.slice(0, 3) : ["Blue Dart", "VRL Logistics", "Zoho"];

const url = `${baseUrl}/api/test-sources?companies=${encodeURIComponent(companies.join(","))}`;

try {
  const response = await fetch(url);
  const data = await response.json();

  if (!response.ok) {
    console.error("Request failed:", data.error || response.statusText);
    process.exit(1);
  }

  for (const item of data.results || []) {
    console.log("\n============================================================");
    console.log(`COMPANY: ${item.companyName}`);
    if (item.error) {
      console.log(`ERROR: ${item.error}`);
      continue;
    }
    console.log(`OFFICIAL DOMAIN: ${item.officialDomain ?? "Not detected"}`);
    console.log("STATS:", JSON.stringify(item.stats));
    if (item.warnings?.length) {
      console.log("WARNINGS:", item.warnings.join(" | "));
    }
    console.log("SOURCES:");
    for (const src of item.sources || []) {
      console.log(
        `  [${src.id}] (${src.tier} | ${src.extractionMethod} | ${src.textLength} chars) ${src.title}`
      );
      console.log(`       ${src.url}`);
      if (src.publishedDate) {
        console.log(`       Published: ${src.publishedDate}`);
      }
    }
  }
  console.log("\n============================================================\n");
} catch (error) {
  console.error(
    `Could not connect to ${baseUrl}. Start the dev server first with "npm run dev".`
  );
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
