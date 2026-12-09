// Force runtime rendering so env var readiness checks reflect deployed Vercel env vars.
export const dynamic = "force-dynamic";

export default function HomePage() {
  const hasTavilyKey = Boolean(process.env.TAVILY_API_KEY);
  const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY);

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-12">
      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold tracking-wider text-amber-600 uppercase">
          Phase 0 — Deployment Skeleton
        </p>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
          Company Research Agent
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Hello-world skeleton deployed with Next.js App Router, TypeScript, and
          Tailwind CSS. Next phases will add the 4-stage grounded search,
          synthesis, and deterministic verification pipeline.
        </p>

        <div className="mt-6 rounded-lg border border-slate-100 bg-slate-50 p-4">
          <h2 className="text-xs font-semibold tracking-wider text-slate-500 uppercase">
            Environment Variable Check (Booleans Only)
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li className="flex items-center justify-between">
              <span className="font-mono text-slate-700">TAVILY_API_KEY</span>
              <span
                className={
                  hasTavilyKey
                    ? "rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800"
                    : "rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-medium text-rose-800"
                }
              >
                {hasTavilyKey ? "Configured" : "Missing"}
              </span>
            </li>
            <li className="flex items-center justify-between">
              <span className="font-mono text-slate-700">GEMINI_API_KEY</span>
              <span
                className={
                  hasGeminiKey
                    ? "rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800"
                    : "rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-medium text-rose-800"
                }
              >
                {hasGeminiKey ? "Configured" : "Missing"}
              </span>
            </li>
          </ul>
        </div>
      </div>
    </main>
  );
}
