/**
 * ART-127 paywall contract tests (PR-1 gate proof).
 *
 * Synthetic resume whose LOCKED bullets carry distinctive canary strings.
 * For free/guest entitlement, NO canary — exact, substring, normalized
 * (case/whitespace/punctuation), or paraphrase-shingle variant — may appear
 * in ANY payload surface: serializer (stream complete), cache-hit payload,
 * SSE events, /api/resume/list, /api/resume/retrieve, diff fields,
 * Futureproof, or cover-letter. Unlocked entitlement must still return the
 * full content (no over-redaction regression).
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// ---------------------------------------------------------------- mocks ---
const mockSingle = vi.fn();
const mockMaybeSingle = vi.fn();
const mockLimit = vi.fn();
const mockIn = vi.fn();
const mockQueryResult = vi.fn();

function makeQueryBuilder() {
  const builder: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "gt", "order", "insert", "update", "upsert"]) {
    builder[m] = vi.fn(() => builder);
  }
  builder.single = mockSingle;
  builder.maybeSingle = mockMaybeSingle;
  builder.limit = mockLimit;
  builder.in = mockIn;
  // Thenable so `await supabase.from(...).select(...).eq(...)` resolves.
  builder.then = (resolve: (v: unknown) => void) => resolve(mockQueryResult());
  return builder;
}

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    rpc: vi.fn().mockResolvedValue({ data: [{ allowed: true }], error: null }),
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "user-123", email: "free@example.com" } },
        error: null,
      }),
    },
    from: vi.fn(() => makeQueryBuilder()),
  },
}));

const mockAccessInfo = vi.fn();
const mockFreeResumeIds = vi.fn();
const mockWithinFreeLimit = vi.fn();
vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: (...a: unknown[]) => mockAccessInfo(...a),
  getFreeResumeIdsServer: (...a: unknown[]) => mockFreeResumeIds(...a),
  isWithinFreeResumeLimitServer: (...a: unknown[]) => mockWithinFreeLimit(...a),
}));

vi.mock("@/app/utils/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ userId: "user-123", emailConfirmed: true }),
  verifyUserIdMatch: vi.fn().mockReturnValue({ ok: true }),
  extractAuthToken: vi.fn((req: NextRequest) =>
    req.headers.get("authorization") ? "mock-token" : null
  ),
  getAuthenticatedUser: vi.fn(async (token: string | null) =>
    token ? { id: "user-123" } : null
  ),
  getAuthenticatedUserDetailed: vi.fn(async () => ({
    id: "user-123",
    email: "free@example.com",
    emailConfirmed: true,
  })),
}));

const mockGraphStream = vi.fn();
vi.mock("@/app/agent/graph", () => ({
  buildResumeAgentGraph: () => ({ stream: mockGraphStream }),
}));
vi.mock("@/app/utils/model-helper", () => ({
  getModelFromSession: vi.fn().mockResolvedValue({ modelKey: "test-model", sessionApiKeys: undefined }),
}));
vi.mock("@/app/utils/apiRateLimiter", () => ({
  checkApiRateLimit: vi.fn().mockResolvedValue({ allowed: true }),
  trackRateLimitHit: vi.fn().mockResolvedValue(undefined),
  estimateTokens: vi.fn().mockReturnValue(100),
  hashIPAddress: vi.fn(async (ip: string) => `hash_${ip}`),
  extractIPAddress: vi.fn().mockReturnValue("203.0.113.9"),
}));
vi.mock("@/app/utils/umamiServer", () => ({
  trackEventServer: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/app/services/observability/langfuse", () => ({
  startLangfuseTrace: vi.fn().mockReturnValue(null),
  endLangfuseTrace: vi.fn(),
  setCurrentLangfuseTrace: vi.fn(),
  flushLangfuse: vi.fn().mockResolvedValue(undefined),
}));
const mockCachedWinner = vi.fn();
vi.mock("@/app/services/reproducibilityCache", () => ({
  MODEL_VERSION: "test-model-v1",
  computeTailorInputHash: vi.fn().mockReturnValue("input-hash-1"),
  getCachedTailorWinner: (...a: unknown[]) => mockCachedWinner(...a),
  saveCachedTailorWinner: vi.fn().mockResolvedValue(undefined),
}));
const mockAnonAllowed = vi.fn();
vi.mock("@/app/utils/anonymousTailorAllowance", () => ({
  checkAnonymousTailorAllowed: (...a: unknown[]) => mockAnonAllowed(...a),
  recordAnonymousTailorUsage: vi.fn().mockResolvedValue(undefined),
  recordExhaustedAccountSubnetLock: vi.fn().mockResolvedValue(undefined),
}));

import {
  serializeResumeResult,
  redactImprovementMetrics,
  redactFormatSpec,
} from "@/app/utils/resultSerializer";
import { sanitizeFutureproofForLocked } from "@/app/utils/futureproofSanitizer";
import { GET as resumeListGET } from "@/app/api/resume/list/route";
import { POST as resumeRetrievePOST } from "@/app/api/resume/retrieve/route";
import { POST as streamPOST } from "@/app/api/humanize/stream/route";
import { POST as coverLetterPOST } from "@/app/api/cover-letter/generate/route";

// -------------------------------------------------------------- fixture ---
const CANARY_A = "CANARY127ALPHA";
const CANARY_B = "CANARY127BRAVO";
const CANARY_C = "CANARY127CHARLIE";
const LOCKED_BULLETS = [
  `${CANARY_A} quietly reorganized the warehouse shelving process for seasonal inventory counts`,
  `${CANARY_B} patiently catalogued the archive boxes for the regional storage facility audit`,
  `${CANARY_C} carefully relabelled the supply cabinets throughout the northern distribution depot`,
];
const SAMPLE_BULLETS = [
  "Increased enterprise revenue 40% by launching an automated billing platform for 200+ accounts",
  "Reduced checkout latency 35% by rebuilding the payment pipeline used by 90+ regional teams",
  "Improved activation 28% by shipping an onboarding flow adopted by 150+ new customers weekly",
];

const ORIGINAL_RESUME = [
  "Jordan Rivera",
  "jordan@example.com | Senior Operations Manager",
  "EXPERIENCE",
  "Senior Operations Manager, ExampleCo (2020 - Present)",
  "- Managed warehouse shelving for seasonal inventory",
  "- Catalogued archive boxes for storage audits",
  "- Relabelled supply cabinets at the depot",
  "- Ran billing operations for enterprise accounts",
  "- Maintained the payment pipeline for regional teams",
  "- Owned onboarding for new customers",
  "EDUCATION",
  "B.S. Business Administration, State University (2016)",
].join("\n");

function makeSuggestions() {
  const originals = [
    "Ran billing operations for enterprise accounts",
    "Maintained the payment pipeline for regional teams",
    "Owned onboarding for new customers",
    "Managed warehouse shelving for seasonal inventory",
    "Catalogued archive boxes for storage audits",
    "Relabelled supply cabinets at the depot",
  ];
  const texts = [...SAMPLE_BULLETS, ...LOCKED_BULLETS];
  return texts.map((suggestedText, i) => ({
    id: `s${i + 1}`,
    section: "Experience",
    originalText: originals[i],
    suggestedText,
    reason: "Strengthens measurable impact for the target role.",
    keywords: ["operations"],
    status: "accepted" as const,
  }));
}

function makeSectionGroups(suggestions = makeSuggestions()) {
  return [
    {
      id: "g1",
      sectionType: "experience",
      title: "Experience",
      orderIndex: 0,
      status: "ready",
      auditRationale: "Experience bullets aligned to the target role.",
      originalContent: ORIGINAL_RESUME,
      tailoredContent: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
      hasChanges: true,
      suggestions,
    },
  ];
}

function makeAST() {
  return {
    experience: [
      {
        title: "Senior Operations Manager",
        bullets: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].map((text) => ({ text })),
        tailoredDescription: LOCKED_BULLETS[0],
      },
    ],
    sections: [
      {
        title: "Experience",
        items: [...LOCKED_BULLETS],
      },
    ],
  };
}

function makeMetrics() {
  return {
    bulletsRewritten: 6,
    keywordsAdded: 4,
    scoreImprovement: 31,
    intensityApplied: "balanced",
    metricsInjected: 2,
    rubricVersion: "2026-12-17.v4",
    modelVersion: "test-model-v1",
    suggestions: makeSuggestions(),
    sectionGroups: makeSectionGroups(),
    resumeAST: makeAST(),
    tailoredResume: LOCKED_BULLETS.join("\n"),
  };
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

/** Assert no locked canary / locked-bullet shingle survives in a payload. */
function expectNoLockedLeak(payload: unknown, label: string) {
  const json = typeof payload === "string" ? payload : JSON.stringify(payload);
  const normalizedJson = ` ${normalize(json)} `;
  for (const canary of [CANARY_A, CANARY_B, CANARY_C]) {
    expect(json, `${label} leaked ${canary}`).not.toContain(canary);
    expect(normalizedJson, `${label} leaked normalized ${canary}`).not.toContain(
      normalize(canary)
    );
  }
  for (const bullet of LOCKED_BULLETS) {
    expect(json, `${label} leaked locked bullet`).not.toContain(bullet);
    const words = normalize(bullet).split(" ");
    for (let i = 0; i + 4 <= words.length; i++) {
      const shingle = words.slice(i, i + 4).join(" ");
      expect(normalizedJson, `${label} leaked shingle "${shingle}"`).not.toContain(
        ` ${shingle} `
      );
    }
  }
}

function streamCompletePayload(isUnlocked: boolean) {
  const serialized = serializeResumeResult(
    {
      originalResume: ORIGINAL_RESUME,
      tailoredResume: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
      suggestions: makeSuggestions() as never,
      sectionGroups: makeSectionGroups() as never,
      resumeAST: makeAST(),
      contentMap: LOCKED_BULLETS.map((realText) => ({
        realText,
        obfuscatedText: "xxxx",
        position: { start: 0, end: 10 },
        section: "Experience",
        isFreeReveal: false,
      })) as never,
      freeReveal: null,
    },
    isUnlocked
  );
  return {
    ...serialized,
    improvementMetrics: redactImprovementMetrics(makeMetrics(), serialized, isUnlocked),
    isUnlocked,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAccessInfo.mockResolvedValue({ hasAccess: false, isExpired: true });
  mockFreeResumeIds.mockResolvedValue([]);
  mockWithinFreeLimit.mockResolvedValue(false);
  mockCachedWinner.mockResolvedValue(null);
  mockAnonAllowed.mockResolvedValue({ allowed: true, hashedIP: "hash_203.0.113.9" });
  mockSingle.mockResolvedValue({ data: { id: "res-1" }, error: null });
  mockMaybeSingle.mockResolvedValue({ data: null, error: null });
  mockLimit.mockResolvedValue({ data: [], error: null });
  mockIn.mockResolvedValue({ data: [], error: null });
  mockQueryResult.mockReturnValue({ data: [], error: null, count: 0 });
});

// ---------------------------------------------------------------- tests ---
describe("ART-127: locked canaries absent from every free/guest payload surface", () => {
  it("stream complete payload (serializer + redacted metrics) has zero locked text, samples still revealed", () => {
    const payload = streamCompletePayload(false);
    expectNoLockedLeak(payload, "stream complete");
    const json = JSON.stringify(payload);
    for (const sample of SAMPLE_BULLETS) expect(json).toContain(sample);
    expect(payload.suggestions.filter((s) => s.isLocked)).toHaveLength(3);
    // Legit scalar metrics survive the allowlist.
    expect(payload.improvementMetrics.scoreImprovement).toBe(31);
    expect(payload.improvementMetrics.bulletsRewritten).toBe(6);
  });

  it("cache-hit payload construction has zero locked text", () => {
    const serialized = serializeResumeResult(
      {
        originalResume: ORIGINAL_RESUME,
        tailoredResume: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
        suggestions: makeSuggestions() as never,
        sectionGroups: makeSectionGroups() as never,
        resumeAST: makeAST(),
      },
      false
    );
    const cachePayload = {
      tailoredResume: serialized.tailoredResume,
      obfuscatedResume: serialized.obfuscatedResume,
      segments: serialized.segments,
      sampleBullets: serialized.sampleBullets,
      suggestions: serialized.suggestions,
      sectionGroups: serialized.sectionGroups,
      resumeAST: serialized.resumeAST,
      improvementMetrics: redactImprovementMetrics(
        { ...makeMetrics(), scoreImprovement: 31 },
        serialized,
        false
      ),
      contentMap: serialized.contentMap,
      freeReveal: serialized.freeReveal,
      cached: true,
    };
    expectNoLockedLeak(cachePayload, "cache-hit");
  });

  it("diff data is stripped from locked suggestions everywhere", () => {
    const suggestions = makeSuggestions().map((s, i) =>
      i >= 3
        ? {
            ...s,
            diffHunks: [{ added: LOCKED_BULLETS[i - 3] }],
            wordDiff: LOCKED_BULLETS[i - 3],
            beforeAfterDiff: LOCKED_BULLETS[i - 3],
          }
        : s
    );
    const payload = serializeResumeResult(
      {
        originalResume: ORIGINAL_RESUME,
        tailoredResume: LOCKED_BULLETS.join("\n"),
        suggestions: suggestions as never,
        sectionGroups: makeSectionGroups(suggestions as never) as never,
      },
      false
    );
    expectNoLockedLeak(payload, "diff");
    for (const s of payload.suggestions.filter((x) => x.isLocked)) {
      const rec = s as unknown as Record<string, unknown>;
      expect(rec.diffHunks).toBeUndefined();
      expect(rec.wordDiff).toBeUndefined();
      expect(rec.beforeAfterDiff).toBeUndefined();
    }
  });

  it("unknown metric/formatSpec keys cannot smuggle locked text (allowlist, ART-127 residual)", () => {
    const serialized = serializeResumeResult(
      { originalResume: ORIGINAL_RESUME, suggestions: makeSuggestions() as never },
      false
    );
    const metrics = redactImprovementMetrics(
      {
        ...makeMetrics(),
        mysteryField: LOCKED_BULLETS[0],
        nested: { deep: [LOCKED_BULLETS[1]] },
        scoreImprovement: { evil: LOCKED_BULLETS[2] },
        intensityApplied: LOCKED_BULLETS[0],
      },
      serialized,
      false
    );
    expectNoLockedLeak(metrics, "metrics unknown keys");
    expect(metrics.mysteryField).toBeUndefined();
    expect(metrics.nested).toBeUndefined();
    expect(metrics.bulletsRewritten).toBe(6);

    const formatSpec = redactFormatSpec(
      {
        fontFamily: "Georgia",
        fontSize: { base: 11, heading: 16, subheading: 13, evil: LOCKED_BULLETS[0] },
        margins: { top: 0.6, right: 0.6, bottom: 0.6, left: 0.6 },
        lineHeight: 1.4,
        layout: "single-column",
        sectionOrder: ["Experience", "Education"],
        style: "traditional",
        colorScheme: "black-white",
        mysteryField: LOCKED_BULLETS[1],
        tailoredContent: LOCKED_BULLETS[2],
        suggestions: makeSuggestions(),
      },
      serialized,
      false
    );
    expectNoLockedLeak(formatSpec, "formatSpec unknown keys");
    expect(formatSpec?.fontFamily).toBe("Georgia");
    expect(formatSpec?.mysteryField).toBeUndefined();
  });

  it("paraphrase / normalized variants in rationale, unknown suggestion fields, and AST do not survive", () => {
    const suggestions = makeSuggestions().map((s, i) => {
      if (i === 3) {
        return {
          ...s,
          // Normalized variant: case + punctuation + whitespace mangled.
          reason: `Now reads: canary127alpha   QUIETLY reorganized, the warehouse shelving process!`,
          addedMissingKeywords: [CANARY_A],
          jevJudge: { note: LOCKED_BULLETS[0], scoreDeltaPercent: 9 },
          mysteryField: LOCKED_BULLETS[0],
        };
      }
      if (i === 4) {
        return {
          ...s,
          // Paraphrase sharing a distinctive shingle + canary token.
          reason: `Reframed around ${CANARY_B} catalogued archive boxes for the regional storage facility`,
        };
      }
      return s;
    });
    const groups = makeSectionGroups(suggestions as never).map((g) => ({
      ...g,
      auditRationale: `Highlights ${CANARY_C} relabelled supply cabinets throughout the northern distribution depot`,
      mysteryGroupField: LOCKED_BULLETS[2],
    }));
    const ast = {
      ...makeAST(),
      summary: LOCKED_BULLETS[0],
      experience: [
        {
          title: "Senior Operations Manager",
          bullets: LOCKED_BULLETS.map((text) => ({ text })),
          highlights: [LOCKED_BULLETS[1]],
          nested: { deeper: { text: LOCKED_BULLETS[2] } },
        },
      ],
    };
    const payload = serializeResumeResult(
      {
        originalResume: ORIGINAL_RESUME,
        tailoredResume: LOCKED_BULLETS.join("\n"),
        suggestions: suggestions as never,
        sectionGroups: groups as never,
        resumeAST: ast,
      },
      false
    );
    expectNoLockedLeak(payload, "paraphrase/unknown fields");
  });

  it("/api/resume/list free payload has zero locked text; unlocked list returns full text", async () => {
    const row = {
      id: "res-1",
      created_at: new Date().toISOString(),
      job_description: "Senior Operations Manager",
      job_title: "Senior Operations Manager",
      company_name: "ExampleCo",
      match_score: { before: 50, after: 81 },
      improvement_metrics: { ...makeMetrics(), mysteryField: LOCKED_BULLETS[0] },
      root_resume_id: null,
      version_number: 1,
    };
    mockLimit.mockResolvedValue({ data: [row], error: null });

    const freeRes = await resumeListGET(
      new NextRequest("http://localhost:3000/api/resume/list?userId=user-123")
    );
    expect(freeRes.status).toBe(200);
    expectNoLockedLeak(await freeRes.json(), "list free");

    mockAccessInfo.mockResolvedValue({ hasAccess: true, isExpired: false });
    const paidRes = await resumeListGET(
      new NextRequest("http://localhost:3000/api/resume/list?userId=user-123")
    );
    const paidJson = JSON.stringify(await paidRes.json());
    for (const bullet of LOCKED_BULLETS) expect(paidJson).toContain(bullet);
  });

  it("/api/resume/retrieve free payload has zero locked text; unlocked retrieve returns full text", async () => {
    mockSingle.mockResolvedValue({
      data: {
        id: "res-1",
        user_id: "user-123",
        original_content: ORIGINAL_RESUME,
        tailored_content: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
        obfuscated_content: "xxxx",
        content_map: LOCKED_BULLETS.map((realText) => ({
          realText,
          obfuscatedText: "xxxx",
          position: { start: 0, end: 10 },
          section: "Experience",
          isFreeReveal: false,
        })),
        job_description: "Senior Operations Manager",
        job_title: "Senior Operations Manager",
        company_name: "ExampleCo",
        match_score: { before: 50, after: 81 },
        improvement_metrics: { ...makeMetrics(), mysteryField: LOCKED_BULLETS[0] },
        format_spec: {
          fontFamily: "Georgia",
          mysteryField: LOCKED_BULLETS[1],
          suggestions: makeSuggestions(),
          sectionGroups: makeSectionGroups(),
          resumeAST: makeAST(),
        },
        free_reveal: null,
        guest_token_hash: null,
        guest_expires_at: null,
      },
      error: null,
    });
    const req = () =>
      new NextRequest("http://localhost:3000/api/resume/retrieve", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer mock" },
        body: JSON.stringify({ resumeId: "res-1", userId: "user-123" }),
      });

    const freeRes = await resumeRetrievePOST(req());
    expect(freeRes.status).toBe(200);
    expectNoLockedLeak(await freeRes.json(), "retrieve free");

    mockAccessInfo.mockResolvedValue({ hasAccess: true, isExpired: false });
    const paidRes = await resumeRetrievePOST(req());
    const paidJson = JSON.stringify(await paidRes.json());
    for (const bullet of LOCKED_BULLETS) expect(paidJson).toContain(bullet);
  });

  it("guest SSE stream (cache-hit) emits no section events and zero locked text", async () => {
    mockCachedWinner.mockResolvedValue({
      tailoredResume: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
      suggestions: makeSuggestions(),
      sectionGroups: makeSectionGroups(),
      resumeAST: makeAST(),
      improvementMetrics: { ...makeMetrics(), mysteryField: LOCKED_BULLETS[0] },
      beforeScore: 50,
      afterScore: 81,
      keywordGap: { missingKeywords: [], foundInResume: [] },
      rubricVersion: "2026-12-17.v4",
      modelVersion: "test-model-v1",
    });
    const res = await streamPOST(
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.21",
        },
        body: JSON.stringify({
          resume: ORIGINAL_RESUME,
          jobDescription:
            "Senior Operations Manager role. Responsibilities include warehouse operations, inventory accuracy, and team leadership. Requirements: 5 years operations experience.",
        }),
      })
    );
    expect(res.status).toBe(200);
    const sse = await res.text();
    expect(sse).toContain("event: complete");
    expect(sse).not.toContain("event: section");
    expectNoLockedLeak(sse, "guest SSE cache-hit");
  });

  it("guest SSE stream (live graph) emits no section events and zero locked text; unlocked emits sections with full text", async () => {
    const agentResult = {
      finalResumeText: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
      suggestions: makeSuggestions(),
      sectionGroups: makeSectionGroups(),
      resumeAST: makeAST(),
      improvementMetrics: { ...makeMetrics(), mysteryField: LOCKED_BULLETS[0] },
      beforeScore: 50,
      afterScore: 81,
      keywordGap: { missingKeywords: [], foundInResume: [] },
      logs: [],
      errors: [],
    };
    mockGraphStream.mockImplementation(async function* () {
      yield ["values", agentResult];
    });
    const body = {
      resume: ORIGINAL_RESUME,
      jobDescription:
        "Senior Operations Manager role. Responsibilities include warehouse operations, inventory accuracy, and team leadership. Requirements: 5 years operations experience.",
    };
    const guestRes = await streamPOST(
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": "203.0.113.22",
        },
        body: JSON.stringify(body),
      })
    );
    const guestSse = await guestRes.text();
    expect(guestSse).toContain("event: complete");
    expect(guestSse).not.toContain("event: section");
    expectNoLockedLeak(guestSse, "guest SSE live");

    // Unlocked: authenticated + active pass → section events + full bullets.
    mockAccessInfo.mockResolvedValue({ hasAccess: true, isExpired: false });
    const paidRes = await streamPOST(
      new NextRequest("http://localhost:3000/api/humanize/stream", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer mock",
          "x-vercel-forwarded-for": "203.0.113.23",
        },
        body: JSON.stringify({ ...body, userId: "user-123", accessToken: "mock" }),
      })
    );
    const paidSse = await paidRes.text();
    expect(paidSse).toContain("event: section");
    for (const bullet of LOCKED_BULLETS) expect(paidSse).toContain(bullet);
  });

  it("Futureproof locked payload has zero locked bullet/talking-point/merged text; unlocked passes through", () => {
    const full = {
      industry: "operations",
      industryDisplayName: "Operations",
      selectedTools: [
        { id: "t1", name: "Tool One", vendor: "V", complianceBadges: [], status: "used" },
      ],
      attestedToolIds: ["t1"],
      placementMode: "inline_roles",
      bulletUpgrades: [
        {
          id: "b1", roleTitle: "Manager", company: "ExampleCo", dateRange: "2020 - Present",
          placementType: "role_experience", toolId: "t1", toolName: "Tool One",
          originalBullet: "Ran billing operations",
          upgradedBullet: SAMPLE_BULLETS[0], rationale: "ok", isLocked: false,
        },
        {
          id: "b2", roleTitle: "Manager", company: "ExampleCo", dateRange: "2020 - Present",
          placementType: "role_experience", toolId: "t1", toolName: "Tool One",
          originalBullet: "Maintained payment pipeline",
          upgradedBullet: SAMPLE_BULLETS[1], rationale: "ok", isLocked: false,
        },
        {
          id: "b3", roleTitle: "Manager", company: "ExampleCo", dateRange: "2020 - Present",
          placementType: "role_experience", toolId: "t1", toolName: "Tool One",
          originalBullet: "Managed warehouse shelving",
          upgradedBullet: LOCKED_BULLETS[0],
          addedHighlight: CANARY_A,
          rationale: `Because ${LOCKED_BULLETS[0]}`,
          isLocked: false,
        },
        {
          id: "b4", roleTitle: "Manager", company: "ExampleCo", dateRange: "2020 - Present",
          placementType: "role_experience", toolId: "t1", toolName: "Tool One",
          originalBullet: "Catalogued archive boxes",
          upgradedBullet: LOCKED_BULLETS[1], rationale: "ok", isLocked: false,
        },
      ],
      skillsBlock: ["Tool One", CANARY_B],
      interviewTalkingPoints: [
        {
          toolId: "t1", toolName: "Tool One", complianceBadges: [],
          plainEnglishSummary: "Summary",
          thirtySecondAnswer: `Talk about ${LOCKED_BULLETS[2]}`,
          framing: "attested_experience", isLocked: false,
        },
        {
          toolId: "t2", toolName: "Tool Two", complianceBadges: [],
          plainEnglishSummary: "Summary two",
          thirtySecondAnswer: LOCKED_BULLETS[1],
          framing: "attested_experience", isLocked: false,
        },
      ],
      mergedResume: [...SAMPLE_BULLETS, ...LOCKED_BULLETS].join("\n"),
      isUnlocked: false,
      totalUpgrades: 4,
      unlockedCount: 4,
      mysteryField: LOCKED_BULLETS[2],
    };
    const locked = sanitizeFutureproofForLocked(full as never);
    expectNoLockedLeak(locked, "futureproof locked");
    expect(locked.mergedResume).toBeNull();
    expect(JSON.stringify(locked)).toContain(SAMPLE_BULLETS[0]);

    const unlocked = sanitizeFutureproofForLocked({ ...full, isUnlocked: true } as never);
    expect(JSON.stringify(unlocked)).toContain(LOCKED_BULLETS[0]);
  });

  it("cover-letter locked payload contains no locked paragraph text; unlocked returns full letter", async () => {
    const resumeText = [
      "Jordan Rivera",
      `${CANARY_A} quietly reorganized the warehouse shelving process for seasonal inventory counts`,
      "EXPERIENCE",
      "Senior Operations Manager, ExampleCo (2020 - Present)",
      "- Managed warehouse shelving for seasonal inventory across regional depots",
      "- Led a team of twelve operations associates through peak season cycles",
      "EDUCATION",
      "B.S. Business Administration, State University (2016)",
      "jordan@example.com",
    ].join("\n");
    const jobDescription =
      "Senior Operations Manager role. Responsibilities include warehouse operations, inventory accuracy, and team leadership. Requirements: 5 years of operations management experience and strong communication skills.";
    const req = (ip: string, auth = false) =>
      new NextRequest("http://localhost:3000/api/cover-letter/generate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-vercel-forwarded-for": ip,
          ...(auth ? { authorization: "Bearer mock" } : {}),
        },
        body: JSON.stringify({ resumeText, jobDescription, tone: "direct" }),
      });

    const lockedRes = await coverLetterPOST(req("203.0.113.31"));
    expect(lockedRes.status).toBe(200);
    const lockedBody = await lockedRes.json();
    expect(lockedBody.isUnlocked).toBe(false);
    expect(JSON.stringify(lockedBody)).not.toContain(CANARY_A);

    mockAccessInfo.mockResolvedValue({ hasAccess: true, isExpired: false });
    const paidRes = await coverLetterPOST(req("203.0.113.32", true));
    const paidBody = await paidRes.json();
    expect(paidBody.isUnlocked).toBe(true);
    expect(JSON.stringify(paidBody)).toContain(CANARY_A);
  });

  it("unlocked serializer returns full content with no over-redaction", () => {
    const payload = streamCompletePayload(true);
    const json = JSON.stringify(payload);
    for (const bullet of [...SAMPLE_BULLETS, ...LOCKED_BULLETS]) {
      expect(json).toContain(bullet);
    }
    expect(payload.suggestions.every((s) => !s.isLocked)).toBe(true);
    expect(payload.improvementMetrics.mysteryField).toBeUndefined();
  });
});
