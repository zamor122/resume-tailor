import { describe, it, expect } from "vitest";
import {
  clampLinkedInBreakdown,
  computeLinkedInSyncStatus,
  sanitizeLinkedInProfileForLocked,
  type LinkedInProfileView,
} from "@/app/utils/myResumeSanitizer";
import { computeLineDiff } from "@/app/utils/textDiff";

const FULL_PROFILE: LinkedInProfileView = {
  importSource: "paste",
  headline: "Senior Product Manager",
  about: "Original LinkedIn about paragraph",
  experienceText: "PM at Acme",
  lastScoredVersionId: "ver-2",
  lastSyncedVersionId: "ver-1",
  alignmentScore: 76,
  resumeScoreSnapshot: 88,
  scoreBreakdown: {
    headlineFit: 16,
    aboutSummaryAlignment: 14,
    experienceDescriptions: 18,
    titleDateParity: 17,
    skillsAndAiOverlap: 11,
  },
  driftItems: [
    {
      severity: "high",
      section: "about",
      issue: "LinkedIn About misses your recent payments launch.",
    },
  ],
  syncedDraft: {
    headline: "Senior Product Manager | Payments & Platform Growth",
    aboutParagraph: "SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT",
    experienceDescriptions: [
      {
        roleTitle: "Senior Product Manager",
        company: "Acme Corp",
        dateRange: "2023 - Present",
        linkedinDescription: "SECRET_LOCKED_EXPERIENCE_DESCRIPTION",
      },
    ],
    missingResumeWins: ["SECRET_LOCKED_MISSING_WIN_FROM_LINKEDIN"],
    missingResumeWinsCount: 1,
    isLocked: false,
  },
  scoredAt: "2026-11-28T10:00:00.000Z",
  syncedAt: "2026-11-27T10:00:00.000Z",
  syncStatus: "out_of_sync",
};

describe("myResumeSanitizer & textDiff", () => {
  it("strips paid About, Experience descriptions, and missingResumeWins when locked", () => {
    const locked = sanitizeLinkedInProfileForLocked(FULL_PROFILE, false);
    const serialized = JSON.stringify(locked);

    expect(locked.alignmentScore).toBe(76);
    expect(locked.driftItems).toHaveLength(1);
    expect(locked.syncedDraft?.headline).toBe(
      "Senior Product Manager | Payments & Platform Growth"
    );
    expect(locked.syncedDraft?.isLocked).toBe(true);
    expect(locked.syncedDraft?.experienceDescriptions[0].roleTitle).toBe(
      "Senior Product Manager"
    );
    expect(locked.syncedDraft?.experienceDescriptions[0].company).toBe("Acme Corp");
    expect(locked.syncedDraft?.missingResumeWins).toEqual([]);
    expect(locked.syncedDraft?.missingResumeWinsCount).toBe(1);

    expect(serialized).not.toContain("SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT");
    expect(serialized).not.toContain("SECRET_LOCKED_EXPERIENCE_DESCRIPTION");
    expect(serialized).not.toContain("SECRET_LOCKED_MISSING_WIN_FROM_LINKEDIN");
  });

  it("preserves full synced draft when unlocked", () => {
    const unlocked = sanitizeLinkedInProfileForLocked(FULL_PROFILE, true);
    expect(unlocked.syncedDraft?.isLocked).toBe(false);
    expect(unlocked.syncedDraft?.aboutParagraph).toBe(
      "SECRET_LOCKED_ABOUT_PARAGRAPH_CONTENT"
    );
    expect(unlocked.syncedDraft?.missingResumeWins).toHaveLength(1);
  });

  it("clamps 5-pillar LinkedIn scores and computes exact weighted total", () => {
    const res = clampLinkedInBreakdown({
      headlineFit: 99,
      aboutSummaryAlignment: -5,
      experienceDescriptions: 25,
      titleDateParity: 18,
      skillsAndAiOverlap: 14,
    });
    expect(res.breakdown).toEqual({
      headlineFit: 20,
      aboutSummaryAlignment: 0,
      experienceDescriptions: 25,
      titleDateParity: 18,
      skillsAndAiOverlap: 14,
    });
    expect(res.total).toBe(77);
  });

  it("computes syncStatus transitions accurately", () => {
    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: false,
        activeVersionId: "v2",
        lastScoredVersionId: null,
        lastSyncedVersionId: null,
      })
    ).toBe("not_connected");

    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: true,
        activeVersionId: "v2",
        lastScoredVersionId: null,
        lastSyncedVersionId: null,
      })
    ).toBe("needs_score");

    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: true,
        activeVersionId: "v2",
        lastScoredVersionId: "v2",
        lastSyncedVersionId: "v2",
      })
    ).toBe("synced");

    expect(
      computeLinkedInSyncStatus({
        hasLinkedInData: true,
        activeVersionId: "v3",
        lastScoredVersionId: "v2",
        lastSyncedVersionId: "v2",
      })
    ).toBe("out_of_sync");
  });

  it("computes line-level diffs between two resume iterations", () => {
    const diff = computeLineDiff(
      "Line 1\nOld bullet\nLine 3",
      "Line 1\nNew upgraded bullet\nLine 3"
    );
    expect(diff.some((d) => d.type === "removed" && d.text.includes("Old bullet"))).toBe(true);
    expect(diff.some((d) => d.type === "added" && d.text.includes("New upgraded bullet"))).toBe(true);
    expect(diff.some((d) => d.type === "unchanged" && d.text.includes("Line 1"))).toBe(true);
  });
});
