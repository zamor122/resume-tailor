import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  extractMentionedToolsFromResume,
  getRecommendedToolsForResume,
} from "@/app/config/aiToolRegistry";
import {
  DEFAULT_FUTUREPROOF_VARIANT,
  SHARED_HONESTY_STATEMENT,
} from "@/app/config/futureproofVariants";
import { POST as POST_ANALYZE } from "@/app/api/futureproof/analyze/route";
import { POST as POST_GENERATE } from "@/app/api/futureproof/generate/route";

const mockGenerateContent = vi.fn();
vi.mock("@/app/services/ai-provider", () => ({
  generateContentWithFallback: (...args: unknown[]) => mockGenerateContent(...args),
}));

vi.mock("@/app/utils/auth", () => ({
  extractAuthToken: vi.fn().mockReturnValue(null),
  getAuthenticatedUser: vi.fn().mockResolvedValue(null),
}));

vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: vi.fn().mockResolvedValue({ hasAccess: false, isExpired: true }),
}));

describe("Futureproof Honesty, Attestation, Role Specificity & Rate Gates (ART-012..021, 066, 071)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("removes dishonest 'add experience / without sounding fake' phrasing cleanly (ART-012)", () => {
    expect(DEFAULT_FUTUREPROOF_VARIANT.headline.toLowerCase()).not.toContain("without sounding fake");
    expect(DEFAULT_FUTUREPROOF_VARIANT.headline.toLowerCase()).not.toContain("add real ai");
    expect(SHARED_HONESTY_STATEMENT).toContain("never invent experience");
  });

  it("preserves consumer tools like ChatGPT verbatim while ignoring negated mentions (ART-014)", () => {
    const usedChatGpt = `Jordan Lee — Store Manager (2022 - Present)
    - Used ChatGPT to draft weekly team checklists and customer email templates.`;
    const mentioned = extractMentionedToolsFromResume(usedChatGpt);
    expect(mentioned.some((m) => m.id === "chatgpt")).toBe(true);
    expect(mentioned.some((m) => m.id === "claude-enterprise-cowork")).toBe(false);

    const negated = `Alex Kim — Retail Associate (2022 - Present)
    - Coordinated store inventory; never used ChatGPT or any generative AI at work.`;
    expect(extractMentionedToolsFromResume(negated)).toHaveLength(0);
  });

  it("gives distinctly tailored tool sets to retail managers vs office admins (ART-019)", () => {
    const retailResume = `BrightHome Retail — Assistant Store Manager (2021 - Present)
    - Led 12 floor associates, daily POS reconciliations, merchandising resets, and inventory shrink control.`;
    const adminResume = `Acme Corp — Executive Administrative Assistant (2021 - Present)
    - Managed C-suite calendars, board decks, executive correspondence, and travel itineraries.`;

    const retailRec = getRecommendedToolsForResume({ resumeText: retailResume });
    const adminRec = getRecommendedToolsForResume({ resumeText: adminResume });

    expect(retailRec.industry).toBe("operations_logistics");
    expect(adminRec.industry).toBe("general_business");
    expect(retailRec.tools[0].id).not.toBe(adminRec.tools[0].id);
    expect(retailRec.tools.every((t) => !t.preselected)).toBe(true);
    expect(adminRec.tools.every((t) => !t.preselected)).toBe(true);
  });

  it("decouples industry classification from comfortLevel toggling (ART-018)", async () => {
    const resume = `Pat Morgan — Registered Nurse (2020 - Present)
    - Delivered bedside patient care across Med-Surg unit using Epic EHR and HIPAA protocols.`;

    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        industry: "healthcare",
        subRoleLabel: "Registered Nurse",
        roles: [{ title: "Registered Nurse", company: "City Hospital", dateRange: "2020 - Present" }],
        fitReasons: {},
      }),
    });

    const rEveryday = await (
      await POST_ANALYZE(
        new NextRequest("http://localhost:3000/api/futureproof/analyze", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ resumeText: resume, comfortLevel: "everyday" }),
        })
      )
    ).json();

    const rAutomator = await (
      await POST_ANALYZE(
        new NextRequest("http://localhost:3000/api/futureproof/analyze", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ resumeText: resume, comfortLevel: "automator" }),
        })
      )
    ).json();

    expect(rEveryday.industry).toBe("healthcare");
    expect(rAutomator.industry).toBe("healthcare");
  });

  it("routes zero-attested want_to_learn tools exclusively into learningGoals with zero fabricated experience bullets (ART-013 / ART-015 / ART-021)", async () => {
    const pre2023Resume = `Sam Carter — Office Coordinator (2017 - 2021)
    - Scheduled appointments, managed supply invoices, and coordinated office onboarding.`;

    const res = await POST_GENERATE(
      new NextRequest("http://localhost:3000/api/futureproof/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resumeText: pre2023Resume,
          industry: "general_business",
          hasRecentRoles: false,
          attestations: [
            { id: "chatgpt", status: "want_to_learn" },
            { id: "microsoft-365-copilot", status: "used" }, // omitted sinceYear >= 2023 on pre-2023 history -> learningGoals!
          ],
        }),
      })
    );
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.placementMode).toBe("learning_goals_only");
    expect(data.bulletUpgrades).toHaveLength(0);
    expect(data.skillsBlock).toHaveLength(0);
    expect(data.learningGoals.length).toBe(2);
    expect(data.interviewTalkingPoints[0].isLocked).toBe(false);
    expect(data.interviewTalkingPoints[0].framing).toBe("learning_goal_example");
    expect(mockGenerateContent).not.toHaveBeenCalled();
  });

  it("rejects unknown comfortLevel enum values and unknown tool IDs explicitly with 400 field errors (ART-066)", async () => {
    const validResume = `Sam Carter — Operations Coordinator (2022 - Present)
    - Coordinated warehouse shipping schedules, ERP inventory updates, and vendor deliveries.`;

    const badComfort = await POST_GENERATE(
      new NextRequest("http://localhost:3000/api/futureproof/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ resumeText: validResume, comfortLevel: "wizard_guru" }),
      })
    );
    expect(badComfort.status).toBe(400);
    const badComfortData = await badComfort.json();
    expect(badComfortData.errorDetail?.fields?.comfortLevel).toBeDefined();

    const badTool = await POST_GENERATE(
      new NextRequest("http://localhost:3000/api/futureproof/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          resumeText: validResume,
          selectedToolIds: ["nonexistent-ai-tool-xyz"],
        }),
      })
    );
    expect(badTool.status).toBe(400);
    const badToolData = await badTool.json();
    expect(badToolData.error).toContain("nonexistent-ai-tool-xyz");
  });
});
