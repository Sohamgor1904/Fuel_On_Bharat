import assert from "node:assert/strict";
import test from "node:test";
import type { CompanyBriefDraft, SourceDocument } from "./types";
import { verifyBrief } from "./verify.ts";

function makeSource(overrides: Partial<SourceDocument> & { id: string }): SourceDocument {
  return {
    title: "Test Source",
    url: `https://example.com/${overrides.id}`,
    domain: "example.com",
    publishedDate: null,
    tier: "credible",
    isAggregator: false,
    isLinkedIn: false,
    matchedCategories: ["profile"],
    text: "",
    llmText: "",
    extractionMethod: "tavily_search",
    ...overrides,
  };
}

function makeBaseDraft(): CompanyBriefDraft {
  return {
    resolvedEntity: {
      name: "Blue Dart Express Limited",
      domain: "bluedart.com",
      note: "Express logistics company in India.",
    },
    overview: {
      text: "Blue Dart Express Limited provides domestic and international express delivery across India.",
      sourceIds: ["S1"],
    },
    size: {
      text: "10,001+ employees",
      sourceIds: ["S2"],
    },
    locations: {
      headquarters: "Mumbai, India",
      offices: ["Delhi"],
      sourceIds: ["S1"],
    },
    recentNews: [
      {
        headline: "Blue Dart Reports FY2026 Revenue Growth of 7%",
        date: "2099-01-01",
        summary: "Revenue grew 7% to Rs 6,141 crore.",
        sourceIds: ["S3"],
      },
    ],
    decisionMakers: [
      {
        name: "Balfour Manuel",
        role: "Managing Director & CEO",
        sourceIds: ["S1"],
      },
    ],
    contacts: {
      website: { value: "https://www.bluedart.com", sourceIds: ["S1"] },
      emails: [{ value: "customerservice@bluedart.com", sourceIds: ["S1"] }],
      phones: [{ value: "02240611234", sourceIds: ["S1"] }],
      addresses: [
        {
          value: "Blue Dart Centre, Sahar Airport Road, Mumbai 400099",
          sourceIds: ["S1"],
        },
      ],
      socialLinks: [
        {
          value: "https://www.linkedin.com/company/bluedart",
          sourceIds: ["S2"],
        },
      ],
    },
    talkingPoints: [
      {
        angle: "Fleet Fuel Efficiency",
        pitch: "Optimize ground express fuel expenses across hubs.",
        groundedInFact: "Blue Dart operates express delivery hubs across India.",
        sourceIds: ["S1"],
      },
      {
        angle: "Revenue Scaling",
        pitch: "Control variable fleet costs alongside 7% annual growth.",
        groundedInFact: "Revenue grew 7% in FY2026.",
        sourceIds: ["S3"],
      },
      {
        angle: "Delhi Hub Operations",
        pitch: "Streamline fuel cards for regional hub vehicles.",
        groundedInFact: "Blue Dart runs a Delhi regional hub.",
        sourceIds: ["S1"],
      },
    ],
  };
}

function makeBaseSources(): SourceDocument[] {
  return [
    makeSource({
      id: "S1",
      title: "About & Contact - Blue Dart",
      url: "https://www.bluedart.com/contact",
      domain: "bluedart.com",
      tier: "official",
      text: [
        "Blue Dart Express Limited provides domestic and international express delivery across India.",
        "Headquarters: Mumbai. Regional hub in Delhi handles northern freight operations.",
        "Managing Director & CEO Balfour Manuel leads Blue Dart Express Limited.",
        "Corporate Office: Blue Dart Centre, Sahar Airport Road, Mumbai 400099.",
        "Email: CustomerService@BlueDart.com | Phone: 022-4061 1234",
      ].join("\n"),
    }),
    makeSource({
      id: "S2",
      title: "Blue Dart | LinkedIn",
      url: "https://www.linkedin.com/company/bluedart",
      domain: "linkedin.com",
      tier: "aggregator",
      isAggregator: true,
      isLinkedIn: true,
      text: "Blue Dart | Company size: 10,001+ employees | Contact: fake@bluedart.com",
    }),
    makeSource({
      id: "S3",
      title: "Blue Dart Reports FY2026 Revenue Growth",
      url: "https://finance.example.com/bluedart-q4",
      domain: "finance.example.com",
      tier: "credible",
      publishedDate: "Thu, 21 May 2026 01:01:32 GMT",
      text: "Blue Dart Express reported FY2026 revenue growth of 7% to Rs 6,141 crore with 1,438,000 tons handled.",
    }),
  ];
}

test("1. Strips fake sourceIds everywhere including inside talkingPoints", () => {
  const draft = makeBaseDraft();
  draft.overview.sourceIds.push("S99");
  draft.talkingPoints[0].sourceIds = ["S99", "S1"];
  draft.talkingPoints[2].sourceIds = ["S88"]; // completely fake -> point dropped

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources: makeBaseSources(),
  });

  assert.equal(verified.talkingPoints.length, 2);
  assert.ok(
    verified.dropped.some((d) => d.field === "overview" && d.reason.includes("S99"))
  );
  assert.ok(
    verified.dropped.some((d) => d.field === "talkingPoints" && d.reason.includes("S88"))
  );
});

test("2. Drops fabricated emails and matches unformatted phone digits", () => {
  const draft = makeBaseDraft();
  draft.contacts.emails.push({ value: "ceo@bluedart.com", sourceIds: ["S1"] });
  draft.contacts.phones = [{ value: "02240611234", sourceIds: ["S1"] }];

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources: makeBaseSources(),
  });

  assert.deepEqual(
    verified.contacts.emails.map((e) => e.value),
    ["customerservice@bluedart.com"]
  );
  assert.deepEqual(
    verified.contacts.phones.map((p) => p.value),
    ["02240611234"]
  );
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "contacts.emails" && d.value === "ceo@bluedart.com"
    )
  );
});

test("3. Drops decision-maker whose name is not in the cited source", () => {
  const draft = makeBaseDraft();
  draft.decisionMakers.push({
    name: "Rohan Mehta",
    role: "Chief Financial Officer",
    sourceIds: ["S1"],
  });

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources: makeBaseSources(),
  });

  assert.deepEqual(
    verified.decisionMakers.map((d) => d.name),
    ["Balfour Manuel"]
  );
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "decisionMakers" && d.value.includes("Rohan Mehta")
    )
  );
});

test("4. Rejects cross-company executive (Vakrangee / Anil Khanna case)", () => {
  const sources = makeBaseSources();
  sources.push(
    makeSource({
      id: "S4",
      title: "Vakrangee Appoints Blue Dart Veteran Anil Khanna as Managing Director and Group CEO",
      url: "https://news.example.com/vakrangee-anil-khanna",
      domain: "news.example.com",
      tier: "credible",
      text: "Vakrangee Limited has appointed Blue Dart veteran Anil Khanna as its new Managing Director and Group CEO.",
    })
  );

  const draft = makeBaseDraft();
  draft.decisionMakers.push({
    name: "Anil Khanna",
    role: "Managing Director and Group CEO",
    sourceIds: ["S4"],
  });

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources,
  });

  assert.deepEqual(
    verified.decisionMakers.map((d) => d.name),
    ["Balfour Manuel"]
  );
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "decisionMakers" && d.value.includes("Anil Khanna")
    )
  );
});

test("5. Blocks LinkedIn/aggregator sources for contacts & decision-makers, allows them for size & socialLinks", () => {
  const draft = makeBaseDraft();
  draft.contacts.emails.push({ value: "fake@bluedart.com", sourceIds: ["S2"] });
  draft.decisionMakers.push({
    name: "LinkedIn Person",
    role: "Director",
    sourceIds: ["S2"],
  });

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources: makeBaseSources(),
  });

  assert.equal(verified.size.text, "10,001+ employees");
  assert.deepEqual(
    verified.contacts.socialLinks.map((s) => s.value),
    ["https://www.linkedin.com/company/bluedart"]
  );
  assert.equal(verified.contacts.emails.length, 1);
  assert.equal(verified.decisionMakers.length, 1);
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "contacts.emails" && d.reason.includes("LinkedIn")
    )
  );
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "decisionMakers" && d.reason.includes("LinkedIn")
    )
  );
});

test("6. Drops claims containing numbers not present in cited sources", () => {
  const draft = makeBaseDraft();
  draft.overview.text =
    "Blue Dart Express Limited provides express delivery across India. It operates 500 cargo aircraft.";
  draft.size.text = "25,000 employees";
  draft.recentNews.push({
    headline: "Blue Dart Reports FY2026 Growth",
    date: "2026-05-21",
    summary: "Volume surged 45% year-on-year.",
    sourceIds: ["S3"],
  });

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources: makeBaseSources(),
  });

  assert.equal(
    verified.overview.text,
    "Blue Dart Express Limited provides express delivery across India."
  );
  assert.equal(verified.size.text, "Not publicly listed");
  assert.equal(verified.recentNews.length, 1); // Only the 7% / 6,141 news item survives
  assert.equal(verified.recentNews[0].date, "2026-05-21"); // Taken from Tavily metadata, not LLM's 2099-01-01
});

test("7. Drops office cities inferred from phone listings and numbers only cited sources", () => {
  const sources = makeBaseSources();
  sources[0].text += "\nCustomer Care Phone: Bengaluru 080-25229856, Chennai 044-28252280.";
  sources.push(
    makeSource({
      id: "S4",
      title: "Unused Source",
      url: "https://unused.example.com",
      domain: "unused.example.com",
      text: "Unused text",
    })
  );

  const draft = makeBaseDraft();
  draft.locations.offices = ["Delhi", "Bengaluru", "Chennai"];

  const verified = verifyBrief({
    companyName: "Blue Dart",
    officialDomain: "bluedart.com",
    draft,
    sources,
  });

  assert.deepEqual(verified.locations.offices, ["Delhi"]);
  assert.ok(
    verified.dropped.some(
      (d) => d.field === "locations.offices" && d.value === "Bengaluru"
    )
  );
  // Only S1, S2, S3 were cited (S4 was unused), numbered sequentially [1], [2], [3].
  assert.deepEqual(
    verified.citedSources.map((s) => ({ number: s.number, id: s.id })),
    [
      { number: 1, id: "S1" },
      { number: 2, id: "S2" },
      { number: 3, id: "S3" },
    ]
  );
});
