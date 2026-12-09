# AI Mistakes Log

A running log of real bugs, incorrect assumptions, or wrong outputs encountered while building the Company Research Agent, how each was caught, and how it was fixed.

## 1. Phase 1: Scraper, Dossier, and Tracking Sites Ranked as "Credible" Sources
- **What went wrong:** In the initial source classifier (`src/lib/retrieve.ts`), `AGGREGATOR_DOMAINS` omitted several company-dossier, contact-scraper, complaint, and shipment-tracking domains (`pissedconsumer.com`, `complaintsboard.com`, `prospeo.io`, `crustdata.com`, `bizkonnect.ai`, `graphiq.ai`, `askcyborg.com`, `tavily.com`, and `trackingi.com`), causing them to rank alongside credible media and be eligible as contact sources.
- **How it was caught:** Running the Phase 1 `/api/test-sources` smoke test across `Blue Dart`, `VRL Logistics`, and `Zoho` showed `tavily.com/knowledge/...`, `trackingi.com`, `pissedconsumer.com`, and `prospeo.io` tagged as `credible`.
- **How it was fixed:** Expanded `AGGREGATOR_DOMAINS` so those domains rank last (`aggregator` tier) and are blocked from supplying official contact details. Also restricted LinkedIn sources to `size` and `socialLinks` only.

## 2. Phase 1: Official Page Navigation Clutter & Cross-Company Executive False Positive Risk
- **What went wrong:** Official company pages pulled repeated header/footer navigation menus across pages, and a Blue Dart news search returned an *Economic Times* article about *Vakrangee* appointing a former Blue Dart veteran (Anil Khanna)—which a naive "person's name appears in source" verifier would mistakenly accept as a Blue Dart decision-maker.
- **How it was caught:** Inspecting the retrieved text and titles from the Phase 1 3-company test output.
- **How it was fixed:** Added `buildCleanedLlmText` in `src/lib/retrieve.ts` to strip repeated cross-page/in-page nav lines into `llmText` (while preserving raw `text` for verification), and updated the Stage 3/Stage 4 design so decision-makers must be explicitly tied to the target company in the cited text rather than merely appearing in an article.

## 3. Phase 2: Deprecated Gemini Model ID (`gemini-2.5-flash` 404 for New Keys)
- **What went wrong:** `src/lib/agent.ts` initially hardcoded `gemini-2.5-flash`, assuming it was still active for new API keys.
- **How it was caught:** Running the live Phase 2 test against `/api/test-sources?company=Blue+Dart&withAgent=1` returned HTTP 404 (`models/gemini-2.5-flash is no longer available to new users. Please update your code to use models/gemini-3.5-flash-lite`).
- **How it was fixed:** Updated `GEMINI_MODEL` in `src/lib/agent.ts` to `process.env.GEMINI_MODEL || "gemini-3.5-flash-lite"` with a retry fallback to `gemini-3.5-flash`.

## 4. Phase 3: Cross-Line Context Bleed in Office City Verification
- **What went wrong:** `cityHasOfficeContext` in `src/lib/verify.ts` collapsed all newlines and used a `±180`-character window, allowing `"Corporate Office:"` on one line to falsely validate `"Bengaluru"` and `"Chennai"` inside a `"Customer Care Phone:"` listing two lines below.
- **How it was caught:** Unit test #7 in `src/lib/verify.test.ts` failed (`[ 'Delhi', 'Bengaluru', 'Chennai' ]` instead of `['Delhi']`).
- **How it was fixed:** Scoped `cityHasOfficeContext` per line/sentence (`split(/\r?\n|(?<=[.!?])\s+/)`) with a tighter `±90`-character window so unrelated headings cannot bleed across lines.
