import { downloadBriefCsv } from "@/lib/exportCsv";
import type { RetrievalStats, VerifiedBrief } from "@/lib/types";

interface BriefViewProps {
  brief: VerifiedBrief;
  pitchContext: string;
  stats: RetrievalStats | null;
}

function isSafeHttpHref(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function CitationBadges({ citations }: { citations: number[] }) {
  if (citations.length === 0) return null;
  return (
    <span className="ml-1.5 inline-flex flex-wrap gap-1 align-middle">
      {citations.map((num) => (
        <a
          key={num}
          href={`#source-${num}`}
          className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 ring-1 ring-slate-200/80 transition hover:bg-amber-100 hover:text-amber-900 hover:ring-amber-300"
          title={`Jump to source [${num}]`}
        >
          [{num}]
        </a>
      ))}
    </span>
  );
}

function NotListedText({ label = "Not publicly listed" }: { label?: string }) {
  return <span className="italic text-slate-400">{label}</span>;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function BriefView({ brief, pitchContext, stats }: BriefViewProps) {
  const isOverviewMissing = brief.overview.text === "Not publicly listed";
  const isSizeMissing = brief.size.text === "Not publicly listed";
  const isHqMissing = brief.locations.headquarters === "Not publicly listed";
  const isWebsiteMissing =
    brief.contacts.website.value === "Not publicly listed" ||
    !isSafeHttpHref(
      /^https?:\/\//i.test(brief.contacts.website.value)
        ? brief.contacts.website.value
        : `https://${brief.contacts.website.value}`
    );

  const normalizedWebsiteHref =
    brief.contacts.website.value !== "Not publicly listed"
      ? /^https?:\/\//i.test(brief.contacts.website.value)
        ? brief.contacts.website.value
        : `https://${brief.contacts.website.value}`
      : "";

  const droppedCount = brief.dropped.length;

  return (
    <article className="brief-sheet brief-animate-in mx-auto w-full max-w-[860px] overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md shadow-slate-900/5">
      {/* Subtle Brand Top Accent */}
      <div className="no-print h-1.5 w-full bg-gradient-to-r from-slate-900 via-amber-500 to-slate-900" />

      <div className="p-6 sm:p-8">
        {/* Top Banner: Resolved Company + Domain + Size + HQ */}
        <header className="border-b border-slate-200 pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="no-print mb-1 text-[10px] font-bold tracking-widest text-amber-700 uppercase">
                Executive Company Brief
              </p>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                  {brief.resolvedEntity.name}
                </h2>
                {brief.resolvedEntity.domain &&
                  brief.resolvedEntity.domain !== "Not publicly listed" && (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-medium text-amber-800">
                      <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                      {brief.resolvedEntity.domain}
                    </span>
                  )}
              </div>
              {brief.resolvedEntity.note && (
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  {brief.resolvedEntity.note}
                </p>
              )}
            </div>

            <div className="no-print flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => downloadBriefCsv(brief)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-2xs transition hover:border-slate-400 hover:bg-slate-50"
              >
                <svg
                  className="h-3.5 w-3.5 text-slate-500"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M10.75 2.75a.75.75 0 00-1.5 0v8.614L6.295 8.235a.75.75 0 10-1.09 1.03l4.25 4.5a.75.75 0 001.09 0l4.25-4.5a.75.75 0 00-1.09-1.03l-2.955 3.129V2.75z" />
                  <path d="M3.5 12.75a.75.75 0 00-1.5 0v2.5A2.75 2.75 0 004.75 18h10.5A2.75 2.75 0 0018 15.25v-2.5a.75.75 0 00-1.5 0v2.5c0 .69-.56 1.25-1.25 1.25H4.75c-.69 0-1.25-.56-1.25-1.25v-2.5z" />
                </svg>
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800"
              >
                <svg
                  className="h-3.5 w-3.5 text-amber-400"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path
                    fillRule="evenodd"
                    d="M5 2.75C5 1.784 5.784 1 6.75 1h6.5c.966 0 1.75.784 1.75 1.75v3.552c.377.046.752.097 1.126.153A2.212 2.212 0 0118 8.653v4.097A2.25 2.25 0 0115.75 15h-.241l.305 1.984A1.75 1.75 0 0114.084 19H5.915a1.75 1.75 0 01-1.73-2.016L4.492 15H4.25A2.25 2.25 0 012 12.75V8.653c0-1.082.775-2.034 1.874-2.198.374-.056.75-.107 1.127-.153L5 6.25V2.75zm8.5 3.397a41.533 41.533 0 00-7 0V2.75a.25.25 0 01.25-.25h6.5a.25.25 0 01.25.25v3.397zM6.608 12.5a.25.25 0 00-.247.212l-.693 4.5a.25.25 0 00.247.288h8.17a.25.25 0 00.246-.288l-.692-4.5a.25.25 0 00-.247-.212H6.608z"
                    clipRule="evenodd"
                  />
                </svg>
                Export PDF
              </button>
            </div>
          </div>

          <div className="mt-3.5 grid grid-cols-1 gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-xs sm:grid-cols-2">
            <div>
              <span className="font-semibold tracking-wide text-slate-500 uppercase">
                Company Size:{" "}
              </span>
              {isSizeMissing ? (
                <NotListedText />
              ) : (
                <span className="font-medium text-slate-800">
                  {brief.size.text}
                  <CitationBadges citations={brief.size.citations} />
                </span>
              )}
            </div>
            <div>
              <span className="font-semibold tracking-wide text-slate-500 uppercase">
                Headquarters:{" "}
              </span>
              {isHqMissing ? (
                <NotListedText />
              ) : (
                <span className="font-medium text-slate-800">
                  {brief.locations.headquarters}
                  <CitationBadges citations={brief.locations.citations} />
                </span>
              )}
              {brief.locations.offices.length > 0 && (
                <div className="mt-1 text-slate-600">
                  <span className="font-semibold tracking-wide text-slate-500 uppercase">
                    Offices:{" "}
                  </span>
                  {brief.locations.offices.join(", ")}
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Two-Column Body: Left (What They Do + News) | Right (Decision-Makers + Contacts) */}
        <div className="brief-grid mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Left Column */}
          <div className="space-y-5">
            <section className="brief-section">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                What They Do
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-800">
                {isOverviewMissing ? (
                  <NotListedText />
                ) : (
                  <>
                    {brief.overview.text}
                    <CitationBadges citations={brief.overview.citations} />
                  </>
                )}
              </p>
            </section>

            <section className="brief-section">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Recent News
              </h3>
              {brief.recentNews.length === 0 ? (
                <p className="mt-2 text-sm">
                  <NotListedText label="No verified recent news found" />
                </p>
              ) : (
                <ul className="mt-2 space-y-2.5">
                  {brief.recentNews.map((item, idx) => (
                    <li
                      key={`${item.headline}-${idx}`}
                      className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-slate-300"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold leading-snug text-slate-900">
                          {item.headline}
                          <CitationBadges citations={item.citations} />
                        </p>
                        <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                          {item.date}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                        {item.summary}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Right Column */}
          <div className="space-y-5">
            <section className="brief-section">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
                <span className="h-2 w-2 rounded-full bg-slate-800" />
                Key Decision-Makers
              </h3>
              {brief.decisionMakers.length === 0 ? (
                <p className="mt-2 text-sm">
                  <NotListedText />
                </p>
              ) : (
                <ul className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200/80 bg-white">
                  {brief.decisionMakers.map((dm, idx) => (
                    <li
                      key={`${dm.name}-${idx}`}
                      className="flex items-center gap-2.5 px-3 py-2 text-xs"
                    >
                      <span className="no-print flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 font-mono text-[10px] font-bold text-slate-700">
                        {getInitials(dm.name)}
                      </span>
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900">
                          {dm.name}
                          <CitationBadges citations={dm.citations} />
                        </div>
                        <div className="text-slate-600">{dm.role}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="brief-section">
              <h3 className="flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-500 uppercase">
                <span className="h-2 w-2 rounded-full bg-slate-800" />
                Public Contact Details
              </h3>
              <dl className="mt-2 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/40 p-3 text-xs">
                <div>
                  <dt className="font-semibold text-slate-500">Website</dt>
                  <dd className="mt-0.5">
                    {isWebsiteMissing ? (
                      <NotListedText />
                    ) : (
                      <>
                        <a
                          href={normalizedWebsiteHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="break-all font-medium text-amber-700 underline decoration-amber-300 underline-offset-2 hover:text-amber-900"
                        >
                          {brief.contacts.website.value}
                        </a>
                        <CitationBadges
                          citations={brief.contacts.website.citations}
                        />
                      </>
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-semibold text-slate-500">Email(s)</dt>
                  <dd className="mt-0.5 space-y-0.5">
                    {brief.contacts.emails.length === 0 ? (
                      <NotListedText />
                    ) : (
                      brief.contacts.emails.map((email) => (
                        <div
                          key={email.value}
                          className="break-all text-slate-800"
                        >
                          {email.value}
                          <CitationBadges citations={email.citations} />
                        </div>
                      ))
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-semibold text-slate-500">Phone(s)</dt>
                  <dd className="mt-0.5 space-y-0.5">
                    {brief.contacts.phones.length === 0 ? (
                      <NotListedText />
                    ) : (
                      brief.contacts.phones.map((phone) => (
                        <div key={phone.value} className="text-slate-800">
                          {phone.value}
                          <CitationBadges citations={phone.citations} />
                        </div>
                      ))
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-semibold text-slate-500">Address(es)</dt>
                  <dd className="mt-0.5 space-y-0.5">
                    {brief.contacts.addresses.length === 0 ? (
                      <NotListedText />
                    ) : (
                      brief.contacts.addresses.map((addr, idx) => (
                        <div
                          key={`${addr.value}-${idx}`}
                          className="text-slate-800"
                        >
                          {addr.value}
                          <CitationBadges citations={addr.citations} />
                        </div>
                      ))
                    )}
                  </dd>
                </div>

                <div>
                  <dt className="font-semibold text-slate-500">Social Links</dt>
                  <dd className="mt-0.5 space-y-0.5">
                    {brief.contacts.socialLinks.length === 0 ? (
                      <NotListedText />
                    ) : (
                      brief.contacts.socialLinks.map((social) =>
                        isSafeHttpHref(social.value) ? (
                          <div key={social.value} className="break-all">
                            <a
                              href={social.value}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-amber-700 underline decoration-amber-300 underline-offset-2 hover:text-amber-900"
                            >
                              {social.value}
                            </a>
                            <CitationBadges citations={social.citations} />
                          </div>
                        ) : null
                      )
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>

        {/* Highlighted Talking Points Section */}
        <section className="brief-section mt-5 rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-orange-50/40 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-bold tracking-wider text-amber-950 uppercase">
              Suggested Talking Points for First Meeting
            </h3>
            <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200/80">
              Pitch: {pitchContext}
            </span>
          </div>

          {brief.talkingPoints.length === 0 ? (
            <p className="mt-2 text-xs">
              <NotListedText label="Insufficient verified facts to generate talking points" />
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {brief.talkingPoints.map((tp, idx) => (
                <div
                  key={`${tp.angle}-${idx}`}
                  className="flex flex-col justify-between rounded-lg border border-amber-200/80 bg-white p-3 text-xs shadow-2xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      <span className="mr-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-100 font-mono text-[10px] font-bold text-amber-900">
                        {idx + 1}
                      </span>
                      {tp.angle}
                      <CitationBadges citations={tp.citations} />
                    </p>
                    <p className="mt-1.5 leading-relaxed text-slate-700">
                      {tp.pitch}
                    </p>
                  </div>
                  <p className="mt-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-600">
                      Grounded in:
                    </span>{" "}
                    {tp.groundedInFact}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Verification Note */}
        <div className="brief-verify-note mt-4 rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs text-slate-600">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" />
              <span>
                <strong>Verification:</strong>{" "}
                {droppedCount === 0
                  ? "All claims matched retrieved sources (0 items dropped)."
                  : `Verification dropped ${droppedCount} unverifiable item${droppedCount === 1 ? "" : "s"}.`}
              </span>
            </span>
            {stats && (
              <span className="font-mono text-[11px] text-slate-500">
                {stats.deduplicatedCount} unique pages checked →{" "}
                {brief.citedSources.length} cited
              </span>
            )}
          </div>

          {droppedCount > 0 && (
            <details className="no-print mt-1.5">
              <summary className="cursor-pointer font-medium text-slate-700 hover:text-slate-900">
                View dropped items ({droppedCount})
              </summary>
              <ul className="mt-1.5 space-y-1 border-t border-slate-200 pt-1.5 text-[11px]">
                {brief.dropped.map((item, idx) => (
                  <li key={`${item.field}-${idx}`}>
                    <span className="font-mono font-semibold text-slate-700">
                      {item.field}:
                    </span>{" "}
                    <span className="text-slate-800">{item.value}</span> —{" "}
                    <span className="text-rose-700">{item.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        {/* Numbered Sources Footer */}
        <footer className="brief-section mt-5 border-t border-slate-200 pt-4">
          <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
            Sources
          </h3>
          {brief.citedSources.length === 0 ? (
            <p className="mt-1.5 text-xs">
              <NotListedText label="No verified sources cited" />
            </p>
          ) : (
            <ol className="mt-2 space-y-1.5 text-xs text-slate-700">
              {brief.citedSources.map((src) => (
                <li
                  key={src.id}
                  id={`source-${src.number}`}
                  className="flex flex-wrap items-baseline gap-x-2 rounded px-1 py-0.5 transition target:bg-amber-50"
                >
                  <span className="font-mono font-semibold text-slate-900">
                    [{src.number}]
                  </span>
                  <span className="font-medium text-slate-800">
                    {src.title}
                  </span>
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 uppercase">
                    {src.tier}
                  </span>
                  {src.publishedDate && (
                    <span className="text-[11px] text-slate-500">
                      ({src.publishedDate})
                    </span>
                  )}
                  {isSafeHttpHref(src.url) && (
                    <a
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="break-all text-amber-700 underline decoration-amber-300 underline-offset-2 hover:text-amber-900"
                    >
                      {src.url}
                    </a>
                  )}
                </li>
              ))}
            </ol>
          )}
        </footer>
      </div>
    </article>
  );
}
