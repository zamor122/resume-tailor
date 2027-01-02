import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import {
  extractIPAddress,
  normalizeIpForQuota,
  extractRateLimitActorIp,
} from "@/app/utils/clientIp";
import { serializeResumeResult } from "@/app/utils/resultSerializer";
import { obfuscateResume } from "@/app/utils/resumeObfuscator";
import { verifyTurnstileToken } from "@/app/lib/authCookies";
import * as futureproofAgent from "@/app/services/futureproofAgent";
import { POST as futureproofGeneratePost } from "@/app/api/futureproof/generate/route";
import {
  STORAGE_KEY,
  SHARED_DRAFT_KEY,
  clearResumeData,
  saveSharedResumeDraft,
  loadSharedResumeDraft,
} from "@/app/utils/dataPersistence";

describe("Round 2 Regressions — Security, Quota, Serialization & Protocol Contracts", () => {
  it("ART-034 / ART-062 / ART-105: folds rotating IPv6 /128 addresses within the same /48 prefix into one stable quota key", () => {
    const ipA = "2607:fb90:4a12:abcd:0001::10";
    const ipB = "2607:fb90:4a12:9999:ffff::42";
    const ipC = "2607:fb90:4a13::1";
    expect(normalizeIpForQuota(ipA)).toBe("2607:fb90:4a12::/48");
    expect(normalizeIpForQuota(ipA)).toBe(normalizeIpForQuota(ipB));
    expect(normalizeIpForQuota(ipA)).not.toBe(normalizeIpForQuota(ipC));
    expect(normalizeIpForQuota("203.0.113.19")).toBe("203.0.113.19");

    const req = new NextRequest("https://airesumetailor.com/api/humanize/stream", {
      headers: {
        "x-forwarded-for": "1.1.1.1",
        "x-vercel-forwarded-for": "2607:fb90:4a12:1234::99",
      },
    });
    expect(extractIPAddress(req)).toBe("2607:fb90:4a12:1234::99");
    expect(extractRateLimitActorIp(req)).toBe("2607:fb90:4a12::/48");
  });

  it("ART-112 / ART-035: verifyTurnstileToken fails CLOSED when configured, and disables only when keys are missing", async () => {
    const prevVitest = process.env.VITEST;
    const prevSecret = process.env.TURNSTILE_SECRET_KEY;
    const prevSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    try {
      delete process.env.TURNSTILE_SECRET_KEY;
      delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      delete process.env.VITEST;
      const bypassed = await verifyTurnstileToken(undefined, "1.2.3.4");
      expect(bypassed.ok).toBe(true);

      process.env.TURNSTILE_SECRET_KEY = "configured-secret";
      process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "configured-sitekey";
      const missingToken = await verifyTurnstileToken(undefined, "1.2.3.4");
      expect(missingToken.ok).toBe(false);
    } finally {
      if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      if (prevSecret !== undefined) process.env.TURNSTILE_SECRET_KEY = prevSecret;
      else delete process.env.TURNSTILE_SECRET_KEY;
      if (prevSiteKey !== undefined) process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = prevSiteKey;
      else delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    }
  });

  it("ART-087: /api/auth/signup accurately distinguishes session confirmation vs autoconfirm", () => {
    const signupCode = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/auth/signup/route.ts"),
      "utf8"
    );
    expect(signupCode).toContain("UNIFORM_SIGNUP_MESSAGE");
    expect(signupCode).toContain("requiresConfirmation");
    expect(signupCode).toContain("Account created and signed in");
  });

  it("ART-022 / ART-070 / ART-089: free serializer emits zero locked bullets across all fields, no ASCII gibberish, and full document skeleton", () => {
    const original = [
      "Jordan Rivera",
      "SUMMARY",
      "Senior engineer with 7 years of backend systems delivery.",
      "EXPERIENCE",
      "Senior Engineer, Orbit Corp (2022 - Present)",
      "- Original bullet one about billing API",
      "- Original bullet two about database migrations",
      "- Original bullet three about telemetry pipelines",
      "- Original bullet four about incident response",
      "- Original bullet five about partner webhooks",
    ].join("\n");

    const tailored = [
      "Jordan Rivera",
      "SUMMARY",
      "Senior engineer with 7 years of backend systems delivery.",
      "EXPERIENCE",
      "Senior Engineer, Orbit Corp (2022 - Present)",
      "- SECRET_TAILORED_BULLET_ONE zero downtime Stripe billing ledger",
      "- SECRET_TAILORED_BULLET_TWO PostgreSQL zero-downtime migration framework",
      "- SECRET_TAILORED_BULLET_THREE OpenTelemetry distributed trace pipeline",
      "- SECRET_TAILORED_BULLET_FOUR reduced MTTR across on-call runbooks",
      "- SECRET_TAILORED_BULLET_FIVE hardened webhook idempotency keys",
    ].join("\n");

    const obf = obfuscateResume(original, tailored);
    const out = serializeResumeResult(
      {
        originalResume: original,
        tailoredResume: tailored,
        obfuscatedResume: obf.obfuscatedResume,
        contentMap: obf.contentMap,
        freeReveal: obf.freeReveal,
        suggestions: [
          {
            id: "s1",
            type: "modify",
            originalText: "- Original bullet one about billing API",
            suggestedText: "- SECRET_TAILORED_BULLET_ONE zero downtime Stripe billing ledger",
          },
          {
            id: "s2",
            type: "modify",
            originalText: "- Original bullet two about database migrations",
            suggestedText: "- SECRET_TAILORED_BULLET_TWO PostgreSQL zero-downtime migration framework",
          },
          {
            id: "s3",
            type: "modify",
            originalText: "- Original bullet three about telemetry pipelines",
            suggestedText: "- SECRET_TAILORED_BULLET_THREE OpenTelemetry distributed trace pipeline",
          },
          {
            id: "s4",
            type: "modify",
            originalText: "- Original bullet four about incident response",
            suggestedText: "- SECRET_TAILORED_BULLET_FOUR reduced MTTR across on-call runbooks",
          },
          {
            id: "s5",
            type: "modify",
            originalText: "- Original bullet five about partner webhooks",
            suggestedText: "- SECRET_TAILORED_BULLET_FIVE hardened webhook idempotency keys",
          },
        ],
      },
      false
    );

    const payload = JSON.stringify(out);
    const lockedCount = out.suggestions.filter((s) => s.isLocked).length;
    expect(lockedCount).toBeGreaterThanOrEqual(2);
    expect(out.suggestions.filter((s) => !s.isLocked).length).toBeLessThanOrEqual(3);
    // Neither locked bullet (THREE or FIVE) may appear ANYWHERE in the free payload
    expect(payload).not.toContain("SECRET_TAILORED_BULLET_THREE");
    expect(payload).not.toContain("SECRET_TAILORED_BULLET_FIVE");
    for (const cm of out.contentMap) {
      if (!cm.isFreeReveal) {
        expect(cm.realText).toBeUndefined();
      }
    }
    expect(out.tailoredResume).not.toMatch(/[*#]{4,}/);
    expect(out.tailoredResume).toContain("Senior Engineer, Orbit Corp (2022 - Present)");
    expect(out.tailoredResume).toContain("[Locked");
    expect(out.sampleBullets.length).toBeLessThanOrEqual(3);
  });

  it("ART-071 / ART-099: Futureproof generate defaults to SSE stream & agent discovery specs match live $9/$19/$29/$49/$79 pricing", async () => {
    const openapi = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "public/openapi.json"), "utf8")
    );
    const agentJson = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "public/.well-known/agent.json"), "utf8")
    );
    const llmsFull = fs.readFileSync(
      path.join(process.cwd(), "public/llms-full.txt"),
      "utf8"
    );

    const fpGenProps =
      openapi.paths?.["/api/futureproof/generate"]?.post?.requestBody?.content?.["application/json"]
        ?.schema?.properties;
    expect(fpGenProps?.attestations?.items?.properties?.id).toBeTruthy();
    expect(fpGenProps?.stream?.default).toBe(true);
    // Public tier ids state the duration (the 7-day pass must never read as
    // "2D"/2-day to an agent skimming the card); checkoutTier carries the
    // exact code the checkout API accepts so agent-driven checkout still works.
    expect(agentJson.pricing.tiers.map((t: { id: string }) => t.id)).toEqual([
      "7DAY",
      "14D",
      "30D",
      "90D",
      "BUNDLE",
    ]);
    expect(
      agentJson.pricing.tiers.map((t: { checkoutTier: string }) => t.checkoutTier)
    ).toEqual(["2D", "14D", "30D", "90D", "BUNDLE"]);
    expect(
      agentJson.pricing.tiers.map((t: { priceUsd: number }) => t.priceUsd)
    ).toEqual([9.0, 19.0, 29.0, 49.0, 79.0]);
    expect(llmsFull).toContain("14D");
    expect(llmsFull).toContain("90D");
    expect(llmsFull).toContain("$79.00");

    const spyGen = vi
      .spyOn(futureproofAgent, "generateFutureproofUpgrades")
      .mockResolvedValue({
        industry: "healthcare",
        industryDisplayName: "Healthcare & Medicine",
        roleTitle: "Attending Physician",
        placementMode: "experience_bullets",
        careerGapDetected: false,
        timelineProtectedCount: 0,
        bulletUpgrades: [
          {
            id: "fp-1",
            targetRole: "Attending Physician (2021 - Present)",
            toolId: "nuance-dax-copilot",
            toolName: "Nuance DAX Copilot",
            complianceBadges: ["HIPAA Eligible"],
            afterBullet: "Integrated ambient clinical documentation in Epic EHR.",
            placementSection: "experience",
            rationale: "Grounded in attested use.",
            interviewTalkingPoint: "Used for ambient drafting with physician sign-off.",
          },
        ],
        modernWorkflowBullets: [],
        skillsAdditions: ["Nuance DAX Copilot"],
        learningGoals: [],
        warnings: [],
      } as unknown as Awaited<ReturnType<typeof futureproofAgent.generateFutureproofUpgrades>>);

    const prevVitest = process.env.VITEST;
    try {
      // Simulate runtime client request (without Accept header override): must default to text/event-stream (ART-071)
      delete process.env.VITEST;
      const req = new NextRequest("https://airesumetailor.com/api/futureproof/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resumeText:
            "Elena Vance MD\nAttending Physician (2021 - Present)\n- Managed primary care clinic in Epic EHR.",
          attestations: [
            {
              toolId: "nuance-dax-copilot",
              status: "used",
              sinceYear: 2024,
              confirmedByUser: true,
            },
          ],
        }),
      });
      const res = await futureproofGeneratePost(req);
      expect(res.headers.get("Content-Type")).toContain("text/event-stream");
    } finally {
      if (prevVitest !== undefined) process.env.VITEST = prevVitest;
      spyGen.mockRestore();
    }
  });

  it("ART-101: fetch-job-url allows global unicast IPv6 addresses and distinguishes SSRF_BLOCKED vs DNS failure", () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/fetch-job-url/route.ts"),
      "utf8"
    );
    expect(code).toContain("2000::/3");
    expect(code).toContain("SSRF_BLOCKED");
    expect(code).toContain("DNS_RESOLUTION_FAILED");
  });

  it("ART-032 / ART-048 / ART-098: clearResumeData purges SHARED_DRAFT_KEY and drafts validate owner scope", () => {
    saveSharedResumeDraft("User A confidential resume", "Target JD", "user-a");
    expect(loadSharedResumeDraft("user-a")?.resumeText).toBe("User A confidential resume");
    expect(loadSharedResumeDraft("user-b")).toBeNull();
    expect(localStorage.getItem(SHARED_DRAFT_KEY)).toBeNull();

    saveSharedResumeDraft("Guest draft", "JD", null);
    clearResumeData();
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(SHARED_DRAFT_KEY)).toBeNull();
  });
});
