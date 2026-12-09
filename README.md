# Company Research Agent

> Enter any company name and get a **source-verified, one-page A4 B2B brief** powered by live web search, structured synthesis, and deterministic verification.

Built with **Next.js (App Router, TypeScript)**, **Tailwind CSS**, **Tavily Search & Extract**, **Google Gemini**, and **Zod**.

---

## What It Does

- **Company Snapshot:** Resolves the target company and official domain, summarizing what it does, company size, headquarters, verified office locations, and recent news.
- **Decision-Makers & Public Contacts:** Surfaces current leadership roles, official website, emails, phone numbers, physical addresses, and social links—explicitly showing `"Not publicly listed"` when unverified.
- **First-Meeting Talking Points:** Generates 3 tailored conversation starters grounded in verified company facts, defaulting to *"B2B digital fuel credit & fleet expense management"* (editable per query).
- **Verifiable Citations:** Attaches inline `[1]`, `[2]` badges to every claim, linking directly to full source URLs in the numbered **Sources** footer and showing how many unverifiable items were dropped.
- **One-Click Exports:**
  - **Export CSV:** Single-row spreadsheet download with RFC 4180 escaping (`company`, `domain`, `overview`, `size`, `HQ`, `offices`, `news`, `decision makers`, `emails`, `phones`, `addresses`, `socials`, `talking points`, `sources`).
  - **Export PDF:** One-page A4 print layout (`@media print`) with clickable links.

---

## Architecture: 4-Stage Grounded Pipeline

```mermaid
flowchart TD
    U["User Input: Company Name + Optional Website/City + Pitch Context"] --> API["POST /api/research (SSE Stream, maxDuration = 60s)"]
    API --> S1

    subgraph Pipeline["4-Stage Grounded Research Pipeline"]
        direction TB
        S1["Stage 1: Query Planner — src/lib/search.ts\n4 parallel Tavily searches: profile, contacts, leadership, news"]
        S2["Stage 2: Retrieval & Ranking — src/lib/retrieve.ts\nNormalize & dedupe URLs -> detect official domain -> SSRF-safe Tavily Extract / 4s cheerio fallback -> strip nav noise -> assign S1..Sn"]
        S3["Stage 3: Grounded Synthesis — src/lib/agent.ts\nRegex extracts email/phone/social candidates -> Gemini fills strict Zod JSON schema citing S1..Sn"]
        S4["Stage 4: Deterministic Verifier — src/lib/verify.ts\nPure TypeScript (no LLM): verify IDs, figures, contacts, offices, news dates & company-linked executives -> number [1]..[k]"]
        S1 --> S2 --> S3 --> S4
    end

    S4 --> UI["One-Page A4 Brief UI — src/components/BriefView.tsx"]
    UI --> CSV["Export CSV — src/lib/exportCsv.ts"]
    UI --> PDF["Export PDF — @media print in globals.css"]
```

### Pipeline Breakdown

| Stage | Module | Responsibility | Key Safeguard |
| :--- | :--- | :--- | :--- |
| **1. Query Planner** | `src/lib/search.ts` | Builds 4 concurrent Tavily queries (`profile`, `contacts`, `leadership`, `news`) using relative `time_range` | Never hardcodes calendar years |
| **2. Retrieval & Ranking** | `src/lib/retrieve.ts` | Deduplicates URLs, finds official domain, enriches `/about`, `/team`, `/contact` via Tavily Extract + `cheerio` fallback, strips repeated nav lines, ranks `official > credible > aggregator` | SSRF guard blocks non-HTTP(S), private/loopback/link-local IPs, and non-Tavily URLs |
| **3. Grounded Synthesis** | `src/lib/agent.ts` | Extracts email/phone/social candidates via regex; calls Gemini (`responseJsonSchema` from Zod) with 1 retry fallback | LLM selects from regex candidates only and cites `S1..Sn` IDs |
| **4. Deterministic Verifier** | `src/lib/verify.ts` | Pure TypeScript verification of IDs, numbers, per-source contacts, news metadata dates, office-context cities, and executive ties | Drops unverified claims into an explicit `dropped[]` audit log |

---

## Key Design Decisions

- **Why source IDs (`S1..Sn`)?**  
  Asking an LLM to copy full URLs directly often produces broken or hallucinated links. Discrete `S1..Sn` tokens let the model cite exact documents while Stage 4 strips unknown IDs and maps only surviving citations sequentially to `[1]`, `[2]`, ...
- **Why a deterministic TypeScript verifier (no LLM)?**  
  An LLM validating its own output can repeat the same mistakes. Pure TypeScript string, digit, line-window, and metadata checks are fast, reproducible, unit-tested, and explainable line by line.
- **Why regex (not the LLM) extracts emails and phones?**  
  LLMs frequently guess generic addresses like `info@company.com` when pages are sparse. Extracting candidates with regex from non-aggregator sources—and verifying each item against its own cited source—prevents fabricated contact details.

---

## Setup & Deployment

### Prerequisites
- Node.js 22+ (tested on Node 24)
- [Tavily API key](https://app.tavily.com/) (`TAVILY_API_KEY`)
- [Google Gemini API key](https://aistudio.google.com/apikey) (`GEMINI_API_KEY`)

### Local Development
```bash
npm install
cp .env.example .env.local
```

Configure `.env.local`:
```env
TAVILY_API_KEY=your_tavily_api_key_here
GEMINI_API_KEY=your_gemini_api_key_here

# Optional: override the default primary model (gemini-3.5-flash-lite with gemini-3.5-flash fallback)
# GEMINI_MODEL=gemini-3.5-flash-lite
```

Start the dev server:
```bash
npm run dev
```
Visit `http://localhost:3000`.

### Deploy to Vercel
1. Push the repo to GitHub (`.env*` is gitignored; `.env.example` stays tracked).
2. Import the project in **Vercel**.
3. Add `TAVILY_API_KEY` and `GEMINI_API_KEY` (plus optional `GEMINI_MODEL`) under **Project Settings → Environment Variables**.
4. Deploy. `POST /api/research` sets `export const maxDuration = 60`.

---

## Project Structure

```text
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── health/route.ts        # Environment readiness check
│   │   │   ├── research/route.ts      # Main SSE 4-stage research endpoint
│   │   │   └── test-sources/route.ts  # Stage 1-2 (+ optional Stage 3) test route
│   │   ├── globals.css                # Tailwind v4 + one-page A4 @media print rules
│   │   ├── layout.tsx                 # Root metadata and layout
│   │   └── page.tsx                   # Search form, SSE progress UI, brief host
│   ├── components/
│   │   └── BriefView.tsx              # A4-proportioned one-page brief + citations UI
│   └── lib/
│       ├── agent.ts                   # Stage 3: regex candidates + Zod + Gemini call
│       ├── exportCsv.ts               # RFC 4180 CSV serializer & browser download
│       ├── exportCsv.test.ts          # CSV export unit tests
│       ├── retrieve.ts                # Stage 2: dedupe, SSRF guard, extract, rank
│       ├── search.ts                  # Stage 1: query planner & parallel Tavily search
│       ├── types.ts                   # Shared TypeScript interfaces
│       ├── verify.ts                  # Stage 4: deterministic TypeScript verifier
│       └── verify.test.ts             # Verifier unit tests (7 test cases)
├── scripts/
│   └── test-sources.mjs               # CLI helper to inspect Stage 1-2 sources
├── AI_MISTAKES.md                     # Real bugs encountered and fixed during development
├── .env.example                       # Required environment variables template
└── package.json
```

---

## Known Limitations

- **Per-instance rate limiting:** `POST /api/research` uses an in-memory sliding window (`8 requests / 60s` per IP), so counts are scoped per serverless instance rather than shared globally.
- **Anti-bot blocking:** Some third-party sites block direct scraping (`cheerio` fallback); in those cases, extraction relies on Tavily Search/Extract results and falls back to `"Not publicly listed"` instead of guessing.
- **Public web data only:** Outputs reflect publicly indexed pages at query time—no private databases, paywalled directories, or authenticated LinkedIn scraping.

---

## Running Tests & Checks

```bash
# Run deterministic verifier & CSV unit tests
npm test

# Typecheck, lint, and production build
npm run typecheck
npm run lint
npm run build
```

See [AI_MISTAKES.md](./AI_MISTAKES.md) for real bugs caught and fixed while building this tool.
