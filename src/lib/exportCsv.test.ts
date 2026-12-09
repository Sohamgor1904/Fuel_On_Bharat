import assert from "node:assert/strict";
import test from "node:test";
import { briefToCsv, escapeCsvCell } from "./exportCsv.ts";
import type { VerifiedBrief } from "./types";

test("escapeCsvCell doubles quotes and wraps commas/newlines", () => {
  assert.equal(escapeCsvCell("plain"), "plain");
  assert.equal(escapeCsvCell('a, "quoted" value'), '"a, ""quoted"" value"');
  assert.equal(escapeCsvCell("line1\nline2"), '"line1\nline2"');
});

test("briefToCsv outputs exact 14 columns with escaped single company row", () => {
  const brief: VerifiedBrief = {
    resolvedEntity: {
      name: 'Acme "Express", Ltd',
      domain: "acme.com",
      note: "Logistics firm",
    },
    overview: { text: "Moves freight, fast.", citations: [1] },
    size: { text: "500+ employees", citations: [1] },
    locations: { headquarters: "Ahmedabad, India", offices: ["Mumbai", "Delhi"], citations: [1] },
    recentNews: [
      {
        headline: "Acme Launches Hub",
        date: "2026-11-01",
        summary: "Opened new hub.",
        citations: [1],
      },
    ],
    decisionMakers: [{ name: "Asha Patel", role: "CEO", citations: [1] }],
    contacts: {
      website: { value: "https://acme.com", citations: [1] },
      emails: [{ value: "info@acme.com", citations: [1] }],
      phones: [{ value: "02240611234", citations: [1] }],
      addresses: [{ value: "10 Ring Road, Ahmedabad", citations: [1] }],
      socialLinks: [{ value: "https://linkedin.com/company/acme", citations: [2] }],
    },
    talkingPoints: [
      {
        angle: "Fleet Credit",
        pitch: "Cut diesel cash leakage.",
        groundedInFact: "Operates trucks.",
        citations: [1],
      },
    ],
    citedSources: [
      {
        number: 1,
        id: "S1",
        title: "Acme Official",
        url: "https://acme.com/about",
        domain: "acme.com",
        tier: "official",
        publishedDate: "2026-11-01",
      },
      {
        number: 2,
        id: "S2",
        title: "Acme LinkedIn",
        url: "https://linkedin.com/company/acme",
        domain: "linkedin.com",
        tier: "aggregator",
        publishedDate: null,
      },
    ],
    dropped: [],
  };

  const csv = briefToCsv(brief).replace(/^\uFEFF/, "");
  const lines = csv.trim().split("\r\n");
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    "company,domain,overview,size,HQ,offices,news,decision makers,emails,phones,addresses,socials,talking points,sources"
  );
  assert.ok(lines[1].includes('"Acme ""Express"", Ltd"'));
  assert.ok(lines[1].includes("Acme Launches Hub | 2026-11-01 | https://acme.com/about"));
  assert.ok(lines[1].includes("Asha Patel - CEO"));
  assert.ok(lines[1].includes("[1] https://acme.com/about ; [2] https://linkedin.com/company/acme"));
});
