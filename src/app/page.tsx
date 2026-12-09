"use client";

import { useState, type FormEvent } from "react";
import { BriefView } from "@/components/BriefView";
import type { RetrievalStats, VerifiedBrief } from "@/lib/types";

const DEFAULT_PITCH_CONTEXT = "B2B digital fuel credit & fleet expense management";

const PROGRESS_STEPS = [
  { step: "searching", label: "Searching web" },
  { step: "extracting", label: "Extracting contacts" },
  { step: "synthesizing", label: "Synthesizing" },
  { step: "verifying", label: "Verifying citations" },
] as const;

type ProgressStep = (typeof PROGRESS_STEPS)[number]["step"];

interface ResearchResultPayload {
  brief: VerifiedBrief;
  stats: RetrievalStats | null;
  officialDomain: string | null;
  pitchContext: string;
}

export default function HomePage() {
  const [companyName, setCompanyName] = useState("");
  const [hint, setHint] = useState("");
  const [pitchContext, setPitchContext] = useState(DEFAULT_PITCH_CONTEXT);

  const [isLoading, setIsLoading] = useState(false);
  const [activeStep, setActiveStep] = useState<ProgressStep | null>(null);
  const [completedSteps, setCompletedSteps] = useState<ProgressStep[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<ResearchResultPayload | null>(null);

  async function runResearch(targetCompany: string, targetHint?: string) {
    const cleanName = targetCompany.trim();
    if (!cleanName) {
      setErrorMessage("Please enter a company name.");
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setActiveStep("searching");
    setCompletedSteps([]);

    try {
      const response = await fetch("/api/research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyName: cleanName,
          hint: targetHint?.trim() || undefined,
          pitchContext: pitchContext.trim() || DEFAULT_PITCH_CONTEXT,
        }),
      });

      const contentType = response.headers.get("content-type") || "";

      // Non-streaming JSON response (validation error, rate limit, or JSON fallback).
      if (!contentType.includes("text/event-stream")) {
        const data = (await response.json()) as {
          error?: string;
          brief?: VerifiedBrief;
          stats?: RetrievalStats | null;
          officialDomain?: string | null;
          pitchContext?: string;
        };

        if (!response.ok || data.error) {
          setErrorMessage(
            data.error || `Request failed with status ${response.status}.`
          );
          return;
        }

        if (data.brief) {
          setResult({
            brief: data.brief,
            stats: data.stats ?? null,
            officialDomain: data.officialDomain ?? null,
            pitchContext: data.pitchContext || DEFAULT_PITCH_CONTEXT,
          });
          setCompletedSteps(PROGRESS_STEPS.map((s) => s.step));
        }
        return;
      }

      if (!response.body) {
        setErrorMessage("Empty response stream from server.");
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let receivedTerminalEvent = false;

      const handleSseBlock = (block: string) => {
        const lines = block.split(/\r?\n/);
        let eventName = "message";
        const dataLines: string[] = [];

        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (dataLines.length === 0) return;
        const payload = JSON.parse(dataLines.join("\n")) as Record<
          string,
          unknown
        >;

        if (eventName === "progress") {
          const step = payload.step as ProgressStep | undefined;
          if (step) {
            setActiveStep((prev) => {
              if (prev && prev !== step) {
                setCompletedSteps((done) =>
                  done.includes(prev) ? done : [...done, prev]
                );
              }
              return step;
            });
          }
        } else if (eventName === "result") {
          receivedTerminalEvent = true;
          setCompletedSteps(PROGRESS_STEPS.map((s) => s.step));
          setActiveStep(null);
          setResult(payload as unknown as ResearchResultPayload);
        } else if (eventName === "error") {
          receivedTerminalEvent = true;
          setErrorMessage(
            typeof payload.message === "string"
              ? payload.message
              : "Research failed. Please try again."
          );
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const blocks = buffer.split("\n\n");
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          if (block.trim()) {
            handleSseBlock(block);
          }
        }
      }

      if (buffer.trim()) {
        handleSseBlock(buffer);
      }

      if (!receivedTerminalEvent) {
        setErrorMessage("Stream ended before returning the brief. Please retry.");
      }
    } catch {
      setErrorMessage(
        "Network error while contacting the research endpoint. Please try again."
      );
    } finally {
      setIsLoading(false);
      setActiveStep(null);
    }
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runResearch(companyName, hint);
  }

  function handleQuickSelect(sampleCompany: string, sampleHint?: string) {
    setCompanyName(sampleCompany);
    setHint(sampleHint ?? "");
    void runResearch(sampleCompany, sampleHint);
  }

  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 sm:py-10">
      {/* Search & Controls Header (hidden when printing) */}
      <section className="no-print mx-auto mb-6 w-full max-w-[860px] rounded-2xl border border-slate-200/90 bg-white/95 p-5 shadow-md shadow-slate-900/5 backdrop-blur-xs sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-amber-400 shadow-xs">
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="M21 21l-4.35-4.35" strokeLinecap="round" />
              </svg>
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-widest text-amber-700 uppercase">
                Grounded Web Intelligence
              </p>
              <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                Company Research Agent
              </h1>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Source-verified 1-page B2B brief
          </span>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="companyName"
                className="block text-xs font-semibold text-slate-700"
              >
                Company Name <span className="text-rose-600">*</span>
              </label>
              <input
                id="companyName"
                type="text"
                required
                maxLength={80}
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Blue Dart, VRL Logistics, Zoho"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-2xs transition placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="hint"
                className="block text-xs font-semibold text-slate-700"
              >
                Website or City (Optional)
              </label>
              <input
                id="hint"
                type="text"
                maxLength={100}
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="e.g. bluedart.com or Ahmedabad"
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-2xs transition placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor="pitchContext"
                className="block text-xs font-semibold text-slate-700"
              >
                Your Pitch Context (Optional, max 200 chars)
              </label>
              <input
                id="pitchContext"
                type="text"
                maxLength={200}
                value={pitchContext}
                onChange={(e) => setPitchContext(e.target.value)}
                placeholder={DEFAULT_PITCH_CONTEXT}
                className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-2xs transition placeholder:text-slate-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 focus:ring-2 focus:ring-amber-400 focus:ring-offset-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading && (
                <svg
                  className="h-4 w-4 animate-spin text-amber-400"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle
                    className="opacity-25"
                    cx="12"
                    cy="12"
                    r="10"
                    stroke="currentColor"
                    strokeWidth="4"
                  />
                  <path
                    className="opacity-75"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"
                  />
                </svg>
              )}
              {isLoading ? "Researching..." : "Research Company"}
            </button>
          </div>
        </form>

        {/* Quick Demo Examples */}
        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-medium text-slate-600">Try an example:</span>
          {[
            { name: "Blue Dart", hint: "bluedart.com" },
            { name: "VRL Logistics", hint: "vrlgroup.in" },
            { name: "Zoho", hint: "zoho.com" },
          ].map((sample) => (
            <button
              key={sample.name}
              type="button"
              disabled={isLoading}
              onClick={() => handleQuickSelect(sample.name, sample.hint)}
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 font-medium text-slate-700 transition hover:border-amber-300 hover:bg-amber-50 hover:text-amber-900 disabled:opacity-50"
            >
              {sample.name}
            </button>
          ))}
        </div>

        {/* Live SSE Progress Steps */}
        {(isLoading || completedSteps.length > 0) && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-4">
            {PROGRESS_STEPS.map((item, idx) => {
              const isDone = completedSteps.includes(item.step);
              const isActive = activeStep === item.step;
              return (
                <div
                  key={item.step}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                    isDone
                      ? "border-emerald-200 bg-emerald-50 font-medium text-emerald-800"
                      : isActive
                        ? "border-amber-300 bg-amber-50 font-semibold text-amber-950 shadow-2xs"
                        : "border-slate-200 bg-slate-50/70 text-slate-400"
                  }`}
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] ${
                      isDone
                        ? "bg-emerald-600 text-white"
                        : isActive
                          ? "animate-pulse bg-amber-500 text-white"
                          : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {isDone ? "✓" : idx + 1}
                  </span>
                  <span>{item.label}</span>
                </div>
              );
            })}
          </div>
        )}

        {/* Friendly Error Alert */}
        {errorMessage && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
          >
            {errorMessage}
          </div>
        )}
      </section>

      {/* Brief Output or Feature Overview Empty State */}
      {result ? (
        <BriefView
          brief={result.brief}
          pitchContext={result.pitchContext}
          stats={result.stats}
        />
      ) : (
        !isLoading && (
          <section className="no-print mx-auto w-full max-w-[860px] rounded-2xl border border-dashed border-slate-300 bg-white/75 p-6 sm:p-8">
            <div className="text-center">
              <p className="text-sm font-semibold text-slate-800">
                Ready to build a verifiable one-page company brief
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Enter any company above or click an example to run live web
                search, deterministic citation verification, and export.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 text-left sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <p className="text-xs font-bold text-slate-900">
                  1. Profile &amp; Recent News
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Overview, employee/revenue size, HQ, verified hubs, and recent
                  news with publication dates.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <p className="text-xs font-bold text-slate-900">
                  2. Leaders &amp; Contacts
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  Current decision-makers plus regex-verified emails, phones,
                  addresses, and social links.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                <p className="text-xs font-bold text-slate-900">
                  3. Pitch &amp; Exports
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  3 meeting talking points, clickable [n] source citations,
                  1-page PDF print, and CSV export.
                </p>
              </div>
            </div>
          </section>
        )
      )}
    </main>
  );
}
