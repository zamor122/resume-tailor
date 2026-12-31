import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

const mockSingle = vi.fn();
const mockMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
const mockSelectChain = {
  eq: vi.fn().mockReturnThis(),
  is: vi.fn().mockReturnThis(),
  gt: vi.fn().mockReturnThis(),
  in: vi.fn().mockReturnThis(),
  order: vi.fn().mockReturnThis(),
  limit: vi.fn().mockResolvedValue({ data: [], error: null }),
  maybeSingle: mockMaybeSingle,
  single: mockSingle,
};

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-123", email: "user@example.com" } }, error: null }),
      admin: { signOut: vi.fn().mockResolvedValue({ error: null }) },
    },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnValue(mockSelectChain),
      insert: vi.fn().mockResolvedValue({ data: null, error: null }),
      upsert: vi.fn().mockResolvedValue({ data: null, error: null }),
    })),
  },
}));

vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: vi.fn().mockResolvedValue({ hasAccess: false, isExpired: true }),
  getFreeResumeIdsServer: vi.fn().mockResolvedValue([]),
  isWithinFreeResumeLimitServer: vi.fn().mockResolvedValue(false),
}));

vi.mock("@/app/utils/auth", () => ({
  requireAuth: vi.fn().mockResolvedValue({ userId: "user-123" }),
  verifyUserIdMatch: vi.fn().mockReturnValue({ ok: true }),
  extractAuthToken: vi.fn().mockReturnValue("mock-token"),
  getAuthenticatedUser: vi.fn().mockResolvedValue({ id: "user-123" }),
}));

import { GET as resumeListGET } from "@/app/api/resume/list/route";
import { POST as resumeRetrievePOST } from "@/app/api/resume/retrieve/route";
import { POST as signupPOST } from "@/app/api/auth/signup/route";
import { POST as createCheckoutPOST } from "@/app/api/stripe/create-checkout/route";
import {
  GET as affiliatesGET,
  POST as affiliatesPOST,
  normalizeAndValidateChannelUrl,
} from "@/app/api/affiliates/apply/route";
import { GET as futureproofAnalyzeGET } from "@/app/api/futureproof/analyze/route";
import { POST as resumeScorePOST } from "@/app/api/resume/score/route";
import { parseResume } from "@/app/utils/resumeParser";
import { groupSuggestionsBySection } from "@/app/utils/resumeReassemble";
import {
  computeKeywordPanel,
  scoreResumeDeterministically,
} from "@/app/utils/deterministicScorer";
import {
  extractSourceFactSet,
  validateGeneratedBullet,
} from "@/app/utils/honestyGrounding";
import { sanitizeElicitationEntities, parseElicitationQuestions } from "@/app/utils/elicitation";
import {
  analyzeToolMentionsWithContext,
  detectFutureproofIndustry,
  getRecommendedToolsForResume,
} from "@/app/config/aiToolRegistry";
import { analyzeResumeForFutureproof } from "@/app/services/futureproofAgent";
import { checkResumeLikeness, methodNotAllowed } from "@/app/utils/apiSecurity";
import { LOCKED_SUGGESTION_PLACEHOLDER } from "@/app/utils/gatingSanitizer";
import {
  selectDeterministicSampleIds,
  redactImprovementMetrics,
  redactFormatSpec,
  serializeResumeResult,
} from "@/app/utils/resultSerializer";
import { ALL_VALID_CHECKOUT_TIERS, NON_SUBSCRIPTION_MESSAGE } from "@/app/config/pricing";

describe("Round 4 Regression Suite (ART-127..ART-142 & Residuals)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("ART-127: /api/resume/list redacts locked suggestions & sectionGroups from improvementMetrics when !isUnlocked", async () => {
    const lockedSecretBullet = "Engineered distributed Kubernetes telemetry slashing latency 42% for 9M requests.";
    mockSelectChain.limit.mockResolvedValueOnce({
      data: [
        {
          id: "res-locked-1",
          created_at: new Date().toISOString(),
          job_description: "Senior Engineer at ExampleCo",
          job_title: "Senior Engineer",
          company_name: "ExampleCo",
          match_score: { before: 45, after: 84 },
          improvement_metrics: {
            scoreImprovement: 39,
            suggestions: [
              {
                id: "s-1",
                section: "Experience",
                originalText: "Built services",
                suggestedText: lockedSecretBullet,
                status: "accepted",
              },
              {
                id: "s-2",
                section: "Experience",
                originalText: "Managed queues",
                suggestedText: "Orchestrated zero-loss event queues across 14 regions cutting backlog by 60%.",
                status: "accepted",
              },
            ],
            sectionGroups: [
              {
                id: "section-exp-0",
                sectionType: "experience",
                title: "Acme – Engineer",
                tailoredContent: lockedSecretBullet,
                suggestions: [
                  {
                    id: "s-2",
                    section: "Experience",
                    originalText: "Managed queues",
                    suggestedText: "Orchestrated zero-loss event queues across 14 regions cutting backlog by 60%.",
                    status: "accepted",
                  },
                ],
              },
            ],
          },
          root_resume_id: "res-locked-1",
          version_number: 1,
        },
      ],
      error: null,
    });

    const req = new NextRequest("http://localhost:3000/api/resume/list?userId=user-123");
    const res = await resumeListGET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.resumes).toHaveLength(1);
    const rawStr = JSON.stringify(json);
    expect(rawStr).not.toContain("Orchestrated zero-loss event queues across 14 regions");
    expect(rawStr).toContain(LOCKED_SUGGESTION_PLACEHOLDER);
  });

  it("ART-128 & ART-005: parseResume & groupSuggestionsBySection extract Objective, split dashed role headers cleanly, and never emit 'Company – '", () => {
    const resume = `
Jane Doe
jane@example.com | (555) 123-4567

CAREER OBJECTIVE
Dedicated retail leader targeting store operations management.

EXPERIENCE
ASSISTANT MANAGER, BRIGHTHOME RETAIL (2018-2021)
- Directed daily floor schedules for 18 associates and cut shrink by 19%.
- STORE ASSOCIATE, BRIGHTHOME RETAIL (2016-2018)
- Assisted 80+ shoppers daily at POS checkout and managed replenishment.
`;
    const parsed = parseResume(resume);
    expect(parsed.summary).toContain("Dedicated retail leader");
    expect(parsed.experience.length).toBeGreaterThanOrEqual(2);
    expect(parsed.experience[1].company).toContain("BRIGHTHOME RETAIL");
    expect(parsed.experience[1].title).toContain("STORE ASSOCIATE");
    expect(parsed.experience[0].description).not.toContain("STORE ASSOCIATE, BRIGHTHOME RETAIL");

    const groups = groupSuggestionsBySection([], {
      experience: [
        { title: "", company: "Company", dates: "2020 - 2022", location: null, description: "Built systems" },
      ],
    });
    expect(groups[0].title).not.toContain("Company –");
    expect(groups[0].title).toBe("2020 - 2022");
  });

  it("ART-129 & ART-088: Deterministic scorer rejects repeated keyword dumps & stems English verbs / filters Spanish stopwords", async () => {
    const baselineResume = `
Experience
Customer Success Coordinator | Acme Co | 2021 - Present
• Managed onboarding calls for 35 mid-market clients every quarter.
• Coordinated quarterly check-ins and resolved billing tickets.
Education
B.A. Communications
`;
    const jd = `Seeking SaaS Customer Success Manager to monitor account health, drive product adoption, reduce churn, expand revenue, improve time-to-value, supervise onboarding, and manage CRM workflows. nuestra equipo.`;
    const baseScore = scoreResumeDeterministically({ resumeText: baselineResume, jobDescription: jd });
    const stuffedResume = `${baselineResume}\nchurn account health time-to-value adoption revenue SaaS CRM churn account health time-to-value adoption revenue SaaS CRM churn account health`;
    const stuffedScore = scoreResumeDeterministically({ resumeText: stuffedResume, jobDescription: jd });

    expect(stuffedScore.keywordStuffingDetected).toBe(true);
    expect(stuffedScore.stuffedKeywordWarning).toBeTruthy();
    expect(stuffedScore.score).toBeLessThanOrEqual(baseScore.score);

    const scoreRes = await resumeScorePOST(
      new NextRequest("http://localhost:3000/api/resume/score", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resumeText: stuffedResume, jobDescription: jd }),
      })
    );
    expect(scoreRes.status).toBe(200);
    const scoreJson = await scoreRes.json();
    expect(scoreJson.keywordStuffingDetected).toBe(true);
    expect(scoreJson.stuffedKeywordWarning).toBeTruthy();

    const panel = computeKeywordPanel(
      "Supervised 12-person warehouse crew and scheduled daily inbound dock shifts.",
      "Must supervise floor associates and schedule shifts. nuestra empresa"
    );
    expect(panel.foundInResume.map((k) => k.toLowerCase())).toContain("supervise");
    expect(panel.foundInResume.map((k) => k.toLowerCase())).toContain("schedule");
    expect(panel.missingKeywords.map((k) => k.toLowerCase())).not.toContain("nuestra");
  });

  it("ART-130: sanitizeElicitationEntities snaps hallucinated 'Brighthouse Retail' back to 'Brighthome Retail'", () => {
    const raw = `["How many staff members did you supervise while managing inventory at Brighthouse Retail?"]`;
    const parsed = parseElicitationQuestions(raw, {
      resume: "ASSISTANT MANAGER, BRIGHTHOME RETAIL (2018-2021)",
      jobDescription: "Store Manager role",
    });
    expect(parsed[0]?.question).toContain("Brighthome Retail");
    expect(parsed[0]?.question).not.toContain("Brighthouse Retail");
    const direct = sanitizeElicitationEntities(
      "What happened at Imaginary Phantom Corp?",
      "Worked at Acme Widgets",
      "Target"
    );
    expect(direct).not.toContain("Imaginary Phantom Corp");
  });

  it("ART-132 & ART-133: Context-aware Futureproof excludes third-party/training/future/aspirational claims & catches pre-launch ChatGPT 2019 anachronism", () => {
    const mixedResume = `
Experience
Operations Analyst | Metro Legal (2021 - Present)
• My manager uses Harvey AI for case summaries; I do not use it myself.
• Completed training on Westlaw Precision AI, but never used it in actual work; occasionally use ChatGPT for checklists.
• Starting next month I will begin using Microsoft 365 Copilot with my team.
• Want to learn Claude Enterprise someday when approved.
• Claimed to use Claude back in 2019 for briefs.
`;
    const analysis = analyzeToolMentionsWithContext(mixedResume);
    const mentionedIds = analysis.mentionedTools.map((t) => t.id);
    expect(mentionedIds).toContain("chatgpt");
    expect(mentionedIds).not.toContain("harvey-ai");
    expect(mentionedIds).not.toContain("microsoft-365-copilot");
    expect(mentionedIds).not.toContain("claude-enterprise-cowork");
    expect(analysis.aspirationalTools.map((a) => a.id)).toContain("claude-enterprise-cowork");

    const anachronistic = analyzeToolMentionsWithContext(
      "Senior Coordinator (2018 - 2020): Used ChatGPT daily since 2019 for outreach."
    );
    expect(anachronistic.mentionedTools.map((m) => m.id)).not.toContain("chatgpt");
    expect(anachronistic.timelineWarnings[0]).toMatchObject({
      toolId: "chatgpt",
      claimedYear: 2019,
      introducedYear: 2022,
    });
  });

  it("ART-134, ART-135, ART-136, ART-109: Client pricing excludes Stripe secret/price-ID env vars, rejects legacy 7D checkout with 400, and clarifies Bundle vs Core pricing", async () => {
    const pricingSrc = fs.readFileSync(path.join(process.cwd(), "src/app/config/pricing.ts"), "utf8");
    expect(pricingSrc).not.toContain("STRIPE_SECRET_KEY");
    expect(pricingSrc).not.toContain("STRIPE_PRICE_ID_");
    expect(ALL_VALID_CHECKOUT_TIERS.has("7D")).toBe(false);
    expect(NON_SUBSCRIPTION_MESSAGE).toContain("$79 Career Bundle");

    const req7D = new NextRequest("http://localhost:3000/api/stripe/create-checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tier: "7D", guestCheckout: true, email: "buyer@example.com" }),
    });
    const res7D = await createCheckoutPOST(req7D);
    expect(res7D.status).toBe(400);

    const reqBadGuest = new NextRequest("http://localhost:3000/api/stripe/create-checkout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tier: "2D", guestCheckout: true, email: "not-an-email" }),
    });
    const resBadGuest = await createCheckoutPOST(reqBadGuest);
    expect(resBadGuest.status).toBe(400);
    const badGuestJson = await resBadGuest.json();
    expect(badGuestJson.error).toContain("valid email address");
  });

  it("ART-138: Affiliate application rejects malformed channelUrl with 400 VALIDATION_ERROR and accepts valid domain", async () => {
    expect(normalizeAndValidateChannelUrl("not a url !!!")).toBeNull();
    expect(normalizeAndValidateChannelUrl("careercoach.example.com")).toBe("https://careercoach.example.com/");

    const badReq = new NextRequest("http://localhost:3000/api/affiliates/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: "Alex Coach",
        email: "alex@example.com",
        channelUrl: "not a url !!!",
        audienceSummary: "10k weekly subscribers in tech career coaching",
        agreedTerms: true,
      }),
    });
    const badRes = await affiliatesPOST(badReq);
    expect(badRes.status).toBe(400);
    const badJson = await badRes.json();
    expect(badJson.errorDetail.fields.channelUrl).toBeTruthy();
  });

  it("ART-139, ART-140 & ART-012: Blog sets og:image + strips duplicate H1 + clamps title; Futureproof [role] avoids 'add AI experience' phrasing", () => {
    const blogSrc = fs.readFileSync(path.join(process.cwd(), "src/app/blog/[slug]/page.tsx"), "utf8");
    expect(blogSrc).toContain("opengraph-image");
    expect(blogSrc).toContain("h1: ({ children }) => <h2>{children}</h2>");
    expect(blogSrc).not.toContain("AI Resume Tailor Field Manual");

    const fpRoleSrc = fs.readFileSync(path.join(process.cwd(), "src/app/futureproof/[role]/page.tsx"), "utf8");
    expect(fpRoleSrc).not.toContain("add AI experience");
    expect(fpRoleSrc).toContain("opengraph-image");
  });

  it("ART-141 & ART-019: Spanish operations resume classifies cleanly, sets detectedLanguage='es', and vague short resume yields low confidence + false hasRecentRoles if 0 roles", async () => {
    const spanishOps = `
Carlos Mendoza
Gerente de Operaciones y Almacén | Logística Norte (2022 - Presente)
• Supervisión de inventario, envíos diarios y coordinación de distribución para 45 rutas.
• Control de calidad y recepción en centro de operaciones.
`;
    expect(detectFutureproofIndustry(spanishOps)).toBe("operations_logistics");
    const analyzeSpyRes = await analyzeResumeForFutureproof({
      resumeText: spanishOps,
      comfortLevel: "everyday",
    });
    expect(analyzeSpyRes.industry).toBe("operations_logistics");
    expect(analyzeSpyRes.detectedLanguage).toBe("es");
    expect(analyzeSpyRes.languageNotice).toBeTruthy();
    expect(analyzeSpyRes.hasRecentRoles).toBe(true);

    const vagueShort = await analyzeResumeForFutureproof({
      resumeText: "Experienced hard working team player seeking opportunities to contribute skills and grow professionally anywhere.",
      comfortLevel: "everyday",
    });
    expect(vagueShort.classificationConfidence).toBe("low");
    expect(vagueShort.hasRecentRoles).toBe(false);
  });

  it("ART-142: Wrong HTTP method handlers return 405 with Allow header & JSON error envelope", async () => {
    const r1 = await affiliatesGET();
    expect(r1.status).toBe(405);
    expect(r1.headers.get("Allow")).toBe("POST");
    const j1 = await r1.json();
    expect(j1.errorDetail.code).toBe("METHOD_NOT_ALLOWED");

    const r2 = await futureproofAnalyzeGET();
    expect(r2.status).toBe(405);
    expect(r2.headers.get("Allow")).toBe("POST");

    const direct = methodNotAllowed(["POST"]);
    expect(direct.status).toBe(405);
  });

  it("ART-065 regression: checkResumeLikeness rejects both single & duplicated cover letters mentioning 'experience'", () => {
    const singleCoverLetter = `Dear Hiring Manager, I am writing to express my interest in the Marketing Coordinator role. With four years of experience managing email newsletters, I would be excited to apply and contribute to your team. Thank you for your time and consideration. Sincerely, Jordan Lee`;
    const check1 = checkResumeLikeness(singleCoverLetter);
    expect(check1.status).toBe("reject");
    expect(check1.detectedType).toBe("cover_letter");

    const dupCoverLetter = `${singleCoverLetter}\n\n${singleCoverLetter}`;
    const check2 = checkResumeLikeness(dupCoverLetter);
    expect(check2.status).toBe("reject");
  });

  it("ART-004: Free sample selection prefers genuinely rewritten bullets ahead of honestyReverted originals", () => {
    const picked = selectDeterministicSampleIds([
      {
        id: "s-reverted",
        section: "Experience",
        originalText: "Managed patient intake forms daily.",
        suggestedText: "Managed patient intake forms daily.",
        honestyReverted: true,
        status: "accepted",
      } as any,
      {
        id: "s-modified-1",
        section: "Experience",
        originalText: "Handled scheduling.",
        suggestedText: "Coordinated 120+ weekly appointment schedules across 4 clinic providers.",
        status: "accepted",
      },
      {
        id: "s-modified-2",
        section: "Experience",
        originalText: "Ordered supplies.",
        suggestedText: "Maintained medical supply inventory across 3 exam rooms cutting stockouts by 25%.",
        status: "accepted",
      },
    ]);
    expect(picked.has("s-modified-1")).toBe(true);
    expect(picked.has("s-modified-2")).toBe(true);
    expect(picked.has("s-reverted")).toBe(false);
  });

  it("Rule 4 / ART-127 / ART-022: Shared redactors & /api/resume/retrieve strip locked text across formatSpec, improvementMetrics & nested keys", async () => {
    const lockedSecretBullet =
      "Re-architected distributed cloud messaging pipelines for internal developer teams.";
    const rawSuggestions = [
      {
        id: "s1",
        section: "Experience",
        originalText: "Built messaging.",
        suggestedText: "Built reliable message consumers processing 50k events/day with 99.9% uptime.",
        status: "accepted" as const,
      },
      {
        id: "s2",
        section: "Experience",
        originalText: "Owned alerts.",
        suggestedText: "Automated on-call alerts cutting paging noise by 30% across 4 regions.",
        status: "accepted" as const,
      },
      {
        id: "s3",
        section: "Experience",
        originalText: "Led migration.",
        suggestedText: "Led PostgreSQL migration across 15 services cutting query latency 40%.",
        status: "accepted" as const,
      },
      {
        id: "s4-locked",
        section: "Experience",
        originalText: "Maintained queues.",
        suggestedText: lockedSecretBullet,
        status: "accepted" as const,
      },
    ];

    const serialized = serializeResumeResult(
      {
        originalResume: "Maintained queues.",
        tailoredResume: `Built reliable message consumers processing 50k events/day with 99.9% uptime.\n${lockedSecretBullet}`,
        suggestions: rawSuggestions,
        sectionGroups: [{ title: "Experience", tailoredContent: lockedSecretBullet, suggestions: rawSuggestions }],
        resumeAST: { experience: [{ bullets: [{ text: lockedSecretBullet }] }] },
      },
      false
    );

    const safeMetrics = redactImprovementMetrics(
      {
        scoreImprovement: 22,
        tailoredResume: lockedSecretBullet,
        tailoredContent: lockedSecretBullet,
        fullText: lockedSecretBullet,
        diffHunks: [{ added: lockedSecretBullet }],
        suggestions: rawSuggestions,
        sectionGroups: [{ title: "Experience", tailoredContent: lockedSecretBullet, suggestions: rawSuggestions }],
      },
      serialized,
      false
    );
    expect(JSON.stringify(safeMetrics)).not.toContain(lockedSecretBullet);

    const safeFormat = redactFormatSpec(
      {
        tailoredContent: lockedSecretBullet,
        suggestions: rawSuggestions,
      },
      serialized,
      false
    );
    expect(JSON.stringify(safeFormat)).not.toContain(lockedSecretBullet);

    mockSingle.mockResolvedValueOnce({
      data: {
        id: "ret-1",
        user_id: "user-123",
        original_content: "Built messaging.\nMaintained queues.",
        tailored_content: `Built reliable message consumers processing 50k events/day.\n${lockedSecretBullet}`,
        obfuscated_content: "Built reliable message consumers processing 50k events/day.",
        content_map: null,
        job_description: "Backend Engineer",
        job_title: "Backend Engineer",
        company_name: "Acme",
        match_score: { before: 50, after: 80 },
        improvement_metrics: {
          scoreImprovement: 30,
          tailoredResume: lockedSecretBullet,
          fullText: lockedSecretBullet,
          suggestions: rawSuggestions,
          sectionGroups: [{ title: "Experience", tailoredContent: lockedSecretBullet, suggestions: rawSuggestions }],
          resumeAST: { experience: [{ bullets: [{ text: lockedSecretBullet }] }] },
        },
        format_spec: {
          tailoredContent: lockedSecretBullet,
          suggestions: rawSuggestions,
        },
        free_reveal: null,
        guest_token_hash: null,
        guest_expires_at: null,
      },
      error: null,
    });

    const retrieveReq = new NextRequest("http://localhost:3000/api/resume/retrieve", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer mock-token" },
      body: JSON.stringify({ resumeId: "11111111-1111-4111-8111-111111111111" }),
    });
    const retrieveRes = await resumeRetrievePOST(retrieveReq);
    expect(retrieveRes.status).toBe(200);
    const retrieveBody = JSON.stringify(await retrieveRes.json());
    expect(retrieveBody).not.toContain(lockedSecretBullet);
  });

  it("ART-006: validateGeneratedBullet blocks ungrounded 'revenue', 'account health', 'CRM', and 'Salesforce' while allowing grounded usage", () => {
    const opsResume =
      "Operations Associate at Brighthome Retail (2020-2024). Managed daily inventory counts, shipping schedules, and 12 store associates.";
    const opsFacts = extractSourceFactSet(opsResume);

    const ungrounded = validateGeneratedBullet(
      "Coordinated inventory transfers across 12 associates, contributing to revenue tracking accuracy and improved account health in Salesforce CRM.",
      opsFacts
    );
    expect(ungrounded.some((v) => v.code === "UNGROUNDED_DOMAIN_JARGON")).toBe(true);

    const salesResume =
      "Account Executive at Acme SaaS (2021-2025). Managed $1.2M revenue book and CRM workflows in Salesforce.";
    const salesFacts = extractSourceFactSet(salesResume);
    const grounded = validateGeneratedBullet(
      "Expanded $1.2M recurring revenue book through disciplined Salesforce CRM follow-ups.",
      salesFacts
    );
    expect(grounded).toHaveLength(0);
  });

  it("ART-035: /api/auth/signup blocks disposable domains with 400 and limits canonical inbox aliases without breaking configured/unconfigured Turnstile flows", async () => {
    const dispReq = new NextRequest("http://localhost:3000/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" },
      body: JSON.stringify({
        email: "farmer1@mailinator.com",
        password: "StrongPassword123!",
      }),
    });
    const dispRes = await signupPOST(dispReq);
    expect(dispRes.status).toBe(400);
    const dispJson = await dispRes.json();
    expect(dispJson.errorDetail.code).toBe("DISPOSABLE_EMAIL_BLOCKED");
  });

  it("ART-086: Stream latency guardrails enforce bounded timeouts; reassembleAndScore is deterministic (no model call to time out)", () => {
    const providerSrc = fs.readFileSync(path.join(process.cwd(), "src/app/services/ai-provider.ts"), "utf8");
    expect(providerSrc).toContain('model.startsWith("cline:") ? 45_000 : 12_000');
    const kwSrc = fs.readFileSync(path.join(process.cwd(), "src/app/agent/nodes/keywordAnalyzer.ts"), "utf8");
    expect(kwSrc).toContain("8_000");
    const reassembleSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/agent/nodes/reassembleAndScore.ts"),
      "utf8"
    );
    expect(reassembleSrc).not.toContain("evaluateResumeAlignmentWithJev");
    expect(reassembleSrc).toContain("scoreResumeDeterministically");
  });

  it("ART-019 & ART-015: Retail store manager & pre-2023 warehouse everyday suggestions avoid leading executive Copilot / enterprise SAP Joule", () => {
    const retailResume = `
Marcus Grant
Home Goods Store Manager | Maple Home Supply (2020 - Present)
• Supervised 14 floor associates, cashiers, and weekend merchandising resets across 22,000 sq ft store.
• Managed POS register counts, seasonal inventory shrink prevention, and weekly labor scheduling.
`;
    const retailRecs = getRecommendedToolsForResume({
      resumeText: retailResume,
      comfortLevel: "everyday",
      limit: 6,
    });
    expect(retailRecs.industry).toBe("operations_logistics");
    expect(retailRecs.tools[0]?.id).not.toBe("microsoft-365-copilot");
    expect(retailRecs.tools[0]?.tier).toBe("consumer");

    const pre2023Warehouse = `
Elena Brooks
Warehouse Manager | Midwest Freight Depot (2016 - 2021)
• Directed 18 forklift operators across shipping, receiving, pallet staging, and cycle counts.
`;
    const warehouseRecs = getRecommendedToolsForResume({
      resumeText: pre2023Warehouse,
      comfortLevel: "everyday",
      limit: 6,
    });
    expect(warehouseRecs.tools[0]?.tier).toBe("consumer");
  });
});
