import { NextRequest, NextResponse } from "next/server";
import { synthesizeBrief } from "@/lib/agent";
import { executeRetrievalStage } from "@/lib/retrieve";
import { executeSearchStage } from "@/lib/search";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DEFAULT_TEST_COMPANIES = ["Blue Dart", "VRL Logistics", "Zoho"];

/**
 * Phase 1 test endpoint for Stages 1-2 (search, dedupe, extract, ranking).
 * Usage:
 *   GET /api/test-sources                              -> tests 3 default companies
 *   GET /api/test-sources?company=FuelON%20Bharat      -> tests 1 company
 *   GET /api/test-sources?companies=A,B,C&hint=India   -> tests up to 3 companies
 *   Add &full=1 to include complete extracted source text in the JSON response.
 */
export async function GET(request: NextRequest) {
  if (!process.env.TAVILY_API_KEY) {
    return NextResponse.json(
      { error: "TAVILY_API_KEY is not configured in the environment." },
      { status: 500 }
    );
  }

  const { searchParams } = new URL(request.url);
  const singleCompany = searchParams.get("company")?.trim();
  const companiesParam = searchParams.get("companies")?.trim();
  const hint = searchParams.get("hint")?.trim() || undefined;
  const includeFullText = searchParams.get("full") === "1";
  const withAgent = searchParams.get("withAgent") === "1";

  let companies: string[];
  if (singleCompany) {
    companies = [singleCompany.slice(0, 80)];
  } else if (companiesParam) {
    companies = companiesParam
      .split(",")
      .map((c) => c.trim().slice(0, 80))
      .filter(Boolean)
      .slice(0, 3);
  } else {
    companies = DEFAULT_TEST_COMPANIES;
  }

  if (companies.length === 0) {
    return NextResponse.json(
      { error: "Provide at least one valid company name." },
      { status: 400 }
    );
  }

  const results = [];

  for (const companyName of companies) {
    try {
      const searchResult = await executeSearchStage({ companyName, hint });
      const retrieval = await executeRetrievalStage(
        companyName,
        searchResult.hits,
        searchResult.plannedQueries,
        searchResult.queriesSucceeded,
        searchResult.warnings,
        hint
      );

      let agentResult:
        | { draft: unknown; candidates: unknown }
        | undefined;
      if (withAgent) {
        agentResult = await synthesizeBrief({
          companyName,
          hint,
          officialDomain: retrieval.officialDomain,
          sources: retrieval.sources,
        });
      }

      results.push({
        companyName,
        officialDomain: retrieval.officialDomain,
        stats: retrieval.stats,
        warnings: retrieval.warnings,
        plannedQueries: retrieval.plannedQueries,
        ...(agentResult
          ? {
              candidates: agentResult.candidates,
              draft: agentResult.draft,
            }
          : {}),
        sources: retrieval.sources.map((src) => ({
          id: src.id,
          tier: src.tier,
          isAggregator: src.isAggregator,
          extractionMethod: src.extractionMethod,
          domain: src.domain,
          title: src.title,
          url: src.url,
          publishedDate: src.publishedDate,
          matchedCategories: src.matchedCategories,
          textLength: src.text.length,
          ...(includeFullText
            ? { text: src.text }
            : { textPreview: src.text.slice(0, 240) }),
        })),
      });
    } catch (error) {
      results.push({
        companyName,
        error:
          error instanceof Error ? error.message : "Failed to retrieve sources.",
      });
    }
  }

  return NextResponse.json({
    ok: true,
    companiesTested: companies,
    results,
  });
}
