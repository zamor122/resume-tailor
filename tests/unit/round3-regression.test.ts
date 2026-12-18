import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";

vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    rpc: vi.fn().mockResolvedValue({ data: false, error: null }),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: "user-123" } }, error: null }),
      admin: {
        signOut: vi.fn().mockResolvedValue({ error: null }),
      },
    },
    from: vi.fn(),
  },
}));

import {
  extractMentionedToolsFromResume,
  extractNegatedToolIdsFromResume,
  getRecommendedToolsForResume,
} from "@/app/config/aiToolRegistry";
import { formatToolFitReason } from "@/app/services/futureproofAgent";
import { computeKeywordPanel, normalizeKeywordTerm } from "@/app/utils/deterministicScorer";
import { extractSourceFactSet, validateGeneratedBullet } from "@/app/utils/honestyGrounding";
import { verifyTurnstileToken, isTurnstileConfigured } from "@/app/lib/authCookies";
import { formatPassEndDate } from "@/app/config/pricing";

describe("Round 3 Regression Guards (ART-006, ART-042, ART-088, ART-112..ART-126)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("ART-112: Turnstile does not fail closed with 'not configured' when keys are absent, and enforces when both keys exist", async () => {
    delete process.env.TURNSTILE_SECRET_KEY;
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    expect(isTurnstileConfigured()).toBe(false);

    const bypassRes = await verifyTurnstileToken(undefined, "1.2.3.4");
    expect(bypassRes.ok).toBe(true);
    expect(bypassRes.bypassed).toBe(true);

    process.env.TURNSTILE_SECRET_KEY = "test-secret";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-sitekey";
    expect(isTurnstileConfigured()).toBe(true);

    const missingTokenRes = await verifyTurnstileToken(undefined, "1.2.3.4");
    expect(missingTokenRes.ok).toBe(false);
    expect(missingTokenRes.error).toContain("complete the human verification challenge");
  });

  it("ART-115: client accessManager module contains zero supabaseAdmin or server-secret references", () => {
    const clientAccessSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/utils/accessManager.ts"),
      "utf8"
    );
    expect(clientAccessSrc).not.toContain("supabaseAdmin");
    expect(clientAccessSrc).not.toContain("@/app/lib/supabase/server");
    expect(clientAccessSrc).not.toContain("SUPABASE_SECRET_KEY");

    const serverAccessSrc = fs.readFileSync(
      path.join(process.cwd(), "src/app/utils/accessManagerServer.ts"),
      "utf8"
    );
    expect(serverAccessSrc).toContain('import "server-only"');
    expect(serverAccessSrc).toContain("supabaseAdmin");
  });

  it("ART-117: clause-scoped negation detects ChatGPT while excluding negated Harvey AI", () => {
    const resume =
      "Corporate Paralegal\nDrafted contract summaries and research memos. Never used Harvey AI; occasionally use ChatGPT for internal outlines.";

    const mentioned = extractMentionedToolsFromResume(resume);
    const negated = extractNegatedToolIdsFromResume(resume);

    expect(mentioned.map((m) => m.id)).toContain("chatgpt");
    expect(mentioned.map((m) => m.id)).not.toContain("harvey-ai");
    expect(negated.has("harvey-ai")).toBe(true);

    const recs = getRecommendedToolsForResume({ resumeText: resume, comfortLevel: "everyday" });
    expect(recs.tools.map((t) => t.id)).not.toContain("harvey-ai");
    expect(recs.tools[0]?.id).toBe("chatgpt");
  });

  it("ART-118: explicit industryOverride='healthcare' on a retail resume excludes Shopify/Square POS tools", () => {
    const retailResume =
      "Store Manager at Home Goods Retail Outlet (2021-Present). Managed POS transactions, merchandising displays, inventory counts, and store associates.";
    const recs = getRecommendedToolsForResume({
      resumeText: retailResume,
      industry: "healthcare",
      hasExplicitIndustry: true,
      comfortLevel: "everyday",
    });

    const ids = recs.tools.map((t) => t.id);
    expect(recs.industry).toBe("healthcare");
    expect(ids).not.toContain("shopify-magic-retail");
    expect(ids).not.toContain("square-pos-insights");
    expect(recs.tools.some((t) => t.category === "healthcare")).toBe(true);
  });

  it("ART-119: pre-2023 warehouse logistics resume drops retail POS tools and rejects self-contradictory fitReason", () => {
    const logisticsResume =
      "Warehouse Operations Supervisor, Acme Fulfillment Center (2018-2021). Directed pallet shipping, receiving schedules, forklift safety OSHA audits, and cycle counting.";
    const recs = getRecommendedToolsForResume({
      resumeText: logisticsResume,
      comfortLevel: "everyday",
    });

    const ids = recs.tools.map((t) => t.id);
    expect(ids).not.toContain("shopify-magic-retail");
    expect(ids).not.toContain("square-pos-insights");

    const sampleTool = recs.tools[0];
    const cleanReason = formatToolFitReason(
      "Shopify Magic is less relevant to warehouse logistics operations.",
      sampleTool
    );
    expect(cleanReason.toLowerCase()).not.toContain("less relevant");
  });

  it("ART-088 & ART-042: Spanish Unicode keyword normalization preserves accents and filters Spanish/English filler", () => {
    expect(normalizeKeywordTerm("Atención al cliente y gestión de análisis")).toBe(
      "atención al cliente y gestión de análisis"
    );

    const spanishResume =
      "Especialista en Soporte Técnico (2021–Presente). Resolución de incidencias de SQL y atención directa por correo.";
    const spanishJd =
      "Buscamos especialista con experiencia de atención al cliente, gestión de inventarios, SQL y análisis de datos.";

    const panel = computeKeywordPanel(spanishResume, spanishJd);
    const allTermsLower = [...panel.foundInResume, ...panel.missingKeywords].map((s) => s.toLowerCase());

    expect(allTermsLower).not.toContain("de");
    expect(allTermsLower).not.toContain("atenci");
    expect(allTermsLower).not.toContain("gesti");
    expect(allTermsLower).not.toContain("lisis");
    expect(allTermsLower).not.toContain("buscamos");

    // Bare "interim team lead" must not assert full "leadership" keyword in resume
    const engPanel = computeKeywordPanel(
      "Senior Software Engineer — served as interim team lead for backend APIs",
      "Looking for strong Leadership, Leadership experience, Kubernetes, Kubernetes"
    );
    expect(engPanel.foundInResume.map((k) => k.toLowerCase())).not.toContain("leadership");
  });

  it("ART-006: ungrounded SaaS jargon ('reducing churn', 'time-to-value', 'pipeline') fails honesty gate", () => {
    const retailSource =
      "Retail Store Manager — resolved customer complaints cleanly and supervised seasonal store cashiers.";
    const facts = extractSourceFactSet(retailSource);

    expect(validateGeneratedBullet("Reduced churn risk across customer accounts", facts).length).toBeGreaterThan(0);
    expect(validateGeneratedBullet("Accelerated time-to-value for enterprise onboarding", facts).length).toBeGreaterThan(0);
    expect(validateGeneratedBullet("Maintained pipeline continuity across quarterly renewals", facts).length).toBeGreaterThan(0);
    expect(validateGeneratedBullet("Resolved escalated shopper issues while coaching seasonal associates", facts).length).toBe(0);
  });

  it("ART-125: pricing pass end date formats cleanly server-side without hydration mismatch", () => {
    const label = formatPassEndDate(14, new Date("2026-12-18T12:00:00Z"), "UTC");
    expect(label).toContain("Ends Jan 1, 2027");
  });
});
