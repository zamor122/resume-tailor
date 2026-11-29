import { describe, it, expect, vi, beforeEach } from "vitest";
import { analyzeAndSyncLinkedIn } from "@/app/services/linkedinSyncAgent";

const mockGenerateContent = vi.fn();

vi.mock("@/app/services/ai-provider", () => ({
  generateContentWithFallback: (...args: unknown[]) =>
    mockGenerateContent(...args),
}));

const SAMPLE_RESUME = `
JORDAN ELLIS
Senior Product Manager | San Francisco, CA | jordan@example.com
EXPERIENCE
Senior Product Manager | Stripe | Jan 2023 - Present
- Led checkout conversion roadmap across 14 markets, lifting mobile conversion by 8.4% ($18M annualized volume).
- Shipped AI-assisted fraud dispute workflows with engineering and risk ops.
Product Manager | Square | Jun 2020 - Dec 2022
- Launched merchant invoicing analytics used by 42,000 SMBs.
`;

const SAMPLE_LINKEDIN = `
Headline: Product Manager at Square
About: Passionate product manager building payments tools for small businesses.
Experience:
Product Manager | Square | 2020 - Present
- Worked on invoicing and merchant tools.
`;

describe("linkedinSyncAgent", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects resume or LinkedIn text under 80 characters", async () => {
    await expect(
      analyzeAndSyncLinkedIn({
        resumeText: "Too short",
        linkedinText: SAMPLE_LINKEDIN,
      })
    ).rejects.toThrow(/80 characters/i);

    await expect(
      analyzeAndSyncLinkedIn({
        resumeText: SAMPLE_RESUME,
        linkedinText: "Short bio",
      })
    ).rejects.toThrow(/80 characters/i);
  });

  it("clamps pillar scores, computes exact composite score, and caps headline to 220 chars", async () => {
    const overlyLongHeadline = "Senior Product Manager ".repeat(15);
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        resumeStrengthScore: 105,
        scoreBreakdown: {
          headlineFit: 9,
          aboutSummaryAlignment: 8,
          experienceDescriptions: 30, // exceeds max 25 -> clamped to 25
          titleDateParity: 4,
          skillsAndAiOverlap: 7,
        },
        driftItems: [
          {
            severity: "high",
            section: "dates_titles",
            issue: "LinkedIn still lists Square as Present and omits your current Stripe role (2023 - Present).",
          },
        ],
        syncedDraft: {
          headline: overlyLongHeadline,
          aboutParagraph:
            "I lead checkout conversion and AI-assisted risk workflows at Stripe, building payments products that scale across global markets.",
          experienceDescriptions: [
            {
              roleTitle: "Senior Product Manager",
              company: "Stripe",
              dateRange: "Jan 2023 - Present",
              linkedinDescription:
                "Leading the global checkout conversion roadmap across 14 markets (+8.4% mobile conversion) and AI-assisted fraud dispute workflows.",
            },
          ],
          missingResumeWins: [],
        },
      }),
    });

    const result = await analyzeAndSyncLinkedIn({
      resumeText: SAMPLE_RESUME,
      linkedinText: SAMPLE_LINKEDIN,
    });

    expect(result.resumeStrengthScore).toBe(100);
    expect(result.scoreBreakdown.experienceDescriptions).toBe(25);
    // 9 + 8 + 25 + 4 + 7 = 53
    expect(result.alignmentScore).toBe(53);
    expect(result.syncedDraft.headline.length).toBeLessThanOrEqual(220);
    expect(result.driftItems).toHaveLength(1);
    expect(result.syncedDraft.experienceDescriptions).toHaveLength(1);

    // Verify prompt includes inert-data anti-injection boundary
    const promptSent = String(mockGenerateContent.mock.calls[0][0]);
    expect(promptSent).toMatch(/SECURITY/i);
    expect(promptSent).toMatch(/inert/i);
  });

  it("retries once on malformed JSON and succeeds cleanly", async () => {
    mockGenerateContent
      .mockResolvedValueOnce({ text: "not valid json at all {" })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          resumeStrengthScore: 86,
          scoreBreakdown: {
            headlineFit: 12,
            aboutSummaryAlignment: 10,
            experienceDescriptions: 15,
            titleDateParity: 8,
            skillsAndAiOverlap: 10,
          },
          driftItems: [],
          syncedDraft: {
            headline: "Senior Product Manager at Stripe | Checkout & Payments",
            aboutParagraph:
              "I build high-converting global checkout experiences and AI-assisted risk workflows at Stripe.",
            experienceDescriptions: [
              {
                roleTitle: "Senior Product Manager",
                company: "Stripe",
                dateRange: "Jan 2023 - Present",
                linkedinDescription:
                  "Led checkout conversion roadmap across 14 markets (+8.4% mobile conversion).",
              },
            ],
            missingResumeWins: [],
          },
        }),
      });

    const result = await analyzeAndSyncLinkedIn({
      resumeText: SAMPLE_RESUME,
      linkedinText: SAMPLE_LINKEDIN,
    });

    expect(mockGenerateContent).toHaveBeenCalledTimes(2);
    expect(result.alignmentScore).toBe(55);
    expect(result.syncedDraft.headline).toContain("Stripe");
  });
});
