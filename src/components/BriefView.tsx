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
          className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 hover:bg-amber-100 hover:text-amber-900"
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
    <article className="brief-sheet mx-auto w-full max-w-[820px] rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      {/* Top Banner: Resolved Company + Domain + Size + HQ */}
      <header className="border-b border-slate-200 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
                {brief.resolvedEntity.name}
              </h2>
              {brief.resolvedEntity.domain &&
                brief.resolvedEntity.domain !== "Not publicly listed" && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-mono text-xs font-medium text-amber-800">
                    {brief.resolvedEntity.domain}
                  </span>
                )}
            </div>
            {brief.resolvedEntity.note && (
              <p className="mt-1 text-xs text-slate-500">
                {brief.resolvedEntity.note}
              </p>
            )}
          </div>

          <div className="no-print flex items-center gap-2">
            <button
              type="button"
              onClick={() => downloadBriefCsv(brief)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Export PDF
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 text-xs sm:grid-cols-2">
          <div>
            <span className="font-semibold text-slate-500 uppercase">Size: </span>
            {isSizeMissing ? (
              <NotListedText />
            ) : (
              <span className="text-slate-800">
                {brief.size.text}
                <CitationBadges citations={brief.size.citations} />
              </span>
            )}
          </div>
          <div>
            <span className="font-semibold text-slate-500 uppercase">
              Headquarters:{" "}
            </span>
            {isHqMissing ? (
              <NotListedText />
            ) : (
              <span className="text-slate-800">
                {brief.locations.headquarters}
                <CitationBadges citations={brief.locations.citations} />
              </span>
            )}
            {brief.locations.offices.length > 0 && (
              <div className="mt-1 text-slate-600">
                <span className="font-semibold text-slate-500 uppercase">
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
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              What They Do
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-slate-800">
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
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              Recent News
            </h3>
            {brief.recentNews.length === 0 ? (
              <p className="mt-1.5 text-sm">
                <NotListedText label="No verified recent news found" />
              </p>
            ) : (
              <ul className="mt-2 space-y-3">
                {brief.recentNews.map((item, idx) => (
                  <li
                    key={`${item.headline}-${idx}`}
                    className="rounded-lg border border-slate-100 bg-slate-50/70 p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-900">
                        {item.headline}
                        <CitationBadges citations={item.citations} />
                      </p>
                      <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 ring-1 ring-slate-200">
                        {item.date}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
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
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              Key Decision-Makers
            </h3>
            {brief.decisionMakers.length === 0 ? (
              <p className="mt-1.5 text-sm">
                <NotListedText />
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-100">
                {brief.decisionMakers.map((dm, idx) => (
                  <li key={`${dm.name}-${idx}`} className="px-3 py-2 text-xs">
                    <div className="font-semibold text-slate-900">
                      {dm.name}
                      <CitationBadges citations={dm.citations} />
                    </div>
                    <div className="text-slate-600">{dm.role}</div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="brief-section">
            <h3 className="text-xs font-bold tracking-wider text-slate-500 uppercase">
              Public Contact Details
            </h3>
            <dl className="mt-2 space-y-2 text-xs">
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
                        className="break-all text-amber-700 underline hover:text-amber-900"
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
                      <div key={email.value} className="break-all text-slate-800">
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
                      <div key={`${addr.value}-${idx}`} className="text-slate-800">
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
                            className="text-amber-700 underline hover:text-amber-900"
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
      <section className="brief-section mt-5 rounded-lg border border-amber-200 bg-amber-50/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold tracking-wider text-amber-900 uppercase">
            Suggested Talking Points for First Meeting
          </h3>
          <span className="text-[11px] text-amber-800">
            Context: {pitchContext}
          </span>
        </div>

        {brief.talkingPoints.length === 0 ? (
          <p className="mt-2 text-xs">
            <NotListedText label="Insufficient verified facts to generate talking points" />
          </p>
        ) : (
          <div className="mt-2.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {brief.talkingPoints.map((tp, idx) => (
              <div
                key={`${tp.angle}-${idx}`}
                className="rounded-md border border-amber-200/80 bg-white p-2.5 text-xs"
              >
                <p className="font-semibold text-slate-900">
                  {idx + 1}. {tp.angle}
                  <CitationBadges citations={tp.citations} />
                </p>
                <p className="mt-1 leading-relaxed text-slate-700">
                  {tp.pitch}
                </p>
                <p className="mt-1.5 border-t border-slate-100 pt-1 text-[11px] text-slate-500">
                  <span className="font-medium">Grounded in:</span>{" "}
                  {tp.groundedInFact}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Verification Note */}
      <div className="brief-verify-note mt-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Verification:</strong>{" "}
            {droppedCount === 0
              ? "All claims matched retrieved sources (0 items dropped)."
              : `Verification dropped ${droppedCount} unverifiable item${droppedCount === 1 ? "" : "s"}.`}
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
          <ol className="mt-2 space-y-1 text-xs text-slate-700">
            {brief.citedSources.map((src) => (
              <li
                key={src.id}
                id={`source-${src.number}`}
                className="flex flex-wrap items-baseline gap-x-2"
              >
                <span className="font-mono font-semibold text-slate-900">
                  [{src.number}]
                </span>
                <span className="font-medium text-slate-800">{src.title}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600 uppercase">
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
                    className="break-all text-amber-700 underline hover:text-amber-900"
                  >
                    {src.url}
                  </a>
                )}
              </li>
            ))}
          </ol>
        )}
      </footer>
    </article>
  );
}
