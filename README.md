# Company Research Agent

A web application that researches any company on the live web and returns a source-verified, one-page A4 B2B brief with:
- **Company profile**: what the company does, size, headquarters, offices, and recent news
- **Key decision-makers & public contact details**: leadership names/roles, website, emails, phones, addresses, and social links
- **First-meeting talking points**: three tailored conversation starters grounded in verified company facts (defaulting to *"B2B digital fuel credit & fleet expense management"*, editable per query)
- **Inline citations**: numbered `[1]`, `[2]` badges linking every fact to its verified public source URL
- **Exports**: single-row **CSV** download and one-page A4 **PDF** export via print stylesheet

---

## Architecture: 4-Stage Grounded Pipeline

```text
User Input (companyName, optional hint, pitchContext)
   │
   ▼
[Stage 1: Query Planner]          src/lib/search.ts
   │  4 concurrent Tavily searches: profile, contacts, leadership, news (relative time_range)
   ▼
[Stage 2: Retrieval & Ranking]    src/lib/retrieve.ts
   │  Deduplicate URLs -> identify official domain -> SSRF-guarded Tavily Extract
   │  (+ 4s cheerio fallback) -> strip repeated nav text -> rank official > credible > aggregator
   │  -> assign S1..Sn IDs (preserve raw text for verification)
   ▼
[Stage 3: Grounded Synthesis]     src/lib/agent.ts
   │  Regex extracts email/phone/social candidates in code -> Gemini generates Zod-validated JSON
   │  citing S1..Sn IDs (retries once with fallback model on transient errors)
   ▼
[Stage 4: Deterministic Verifier] src/lib/verify.ts (pure TypeScript, no LLM)
   │  Strips fake sourceIds -> checks emails/phones/addresses per source -> checks figures/numbers
   │  -> ties decision-makers to target company (rejects cross-company/former roles)
   │  -> enforces office-context & LinkedIn/aggregator rules -> numbers only cited sources [1]..[k]
   ▼
SSE Stream (/api/research) -> One-Page Brief UI -> Export CSV / Export PDF
```

---

## Setup & Environment Variables

### 1. Prerequisites
- Node.js 22+ (tested with Node 24)
- A [Tavily API key](https://app.tavily.com/)
- A [Google Gemini API key](https://aistudio.google.com/apikey)

### 2. Local Installation
```bash
npm install
cp .env.example .env.local
```

Edit `.env.local`:
```env
TAVILY_API_KEY=your_tavily_api_key_here
GEMINI_API_KEY=your_gemini_api_key_here

# Optional: override the default primary model (defaults to gemini-3.5-flash-lite with gemini-3.5-flash fallback)
# GEMINI_MODEL=gemini-3.5-flash-lite
```

Run the development server:
```bash
npm run dev
```
Open `http://localhost:3000`.

### 3. Deploy to Vercel
1. Push the repository to GitHub (`.env*` is gitignored; only `.env.example` is tracked).
2. Import the repository in Vercel.
3. Add `TAVILY_API_KEY` and `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) under **Project Settings → Environment Variables**.
4. Deploy. `POST /api/research` sets `export const maxDuration = 60`.

---

## Key Design Decisions

- **Why source IDs `S1..Sn`?**  
  Passing raw URLs to an LLM frequently leads to subtly altered or hallucinated links. Assigning discrete IDs (`S1..Sn`) lets the model cite short tokens, while Stage 4 deterministically discards any unknown ID and maps only surviving citations back to verified URLs (`[1]`, `[2]`, ...).
- **Why the verifier (`src/lib/verify.ts`) is deterministic TypeScript (no LLM):**  
  An LLM checking its own output can repeat the same hallucinations. Pure TypeScript string, digit, proximity, and metadata checks are fast, unit-testable, reproducible, and produce an explicit `dropped[]` audit log explaining why every rejected claim was removed.
- **Why regex (not the LLM) extracts emails and phones:**  
  LLMs tend to guess common patterns like `info@company.com` when a contact page is sparse. Extracting email and phone candidates deterministically from non-aggregator raw text—and verifying each selected value back against its own cited source—prevents fabricated contact details.

---

## Known Limitations

- **Per-instance rate limiting:** The `8 requests / 60s` per-IP rate limiter in `src/app/api/research/route.ts` uses an in-memory `Map`, so each serverless instance tracks its own counter (replacing it with Upstash Redis would make it global).
- **Bot protection on third-party sites:** Some corporate websites block automated scraping or return minimal HTML; in those cases, extraction relies on Tavily Search/Extract snippets and falls back to `"Not publicly listed"` rather than guessing.
- **Public web data only:** All facts, leadership roles, and contact details reflect publicly indexed web pages at query time (no private databases, paywalled directories, or LinkedIn scraping behind login).

---

## Running Tests & Checks

```bash
# Run deterministic verifier and CSV export unit tests
npm test

# Typecheck, lint, and production build
npm run typecheck
npm run lint
npm run build
```

See [AI_MISTAKES.md](./AI_MISTAKES.md) for real bugs caught and fixed during development.
