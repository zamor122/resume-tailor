import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST as POST_SYNC } from "@/app/api/my-resume/linkedin/sync/route";
import { POST as POST_MARK_SYNCED } from "@/app/api/my-resume/linkedin/mark-synced/route";
import { sanitizeLinkedInProfileForLocked } from "@/app/utils/myResumeSanitizer";

const mockRequireAuth = vi.fn();
const mockGetAccessInfoServer = vi.fn();
const mockGetVersionForUser = vi.fn();
const mockUpsertLinkedInSyncProfile = vi.fn();
const mockMarkLinkedInSynced = vi.fn();
const mockAnalyzeAndSyncLinkedIn = vi.fn();

vi.mock("@/app/utils/auth", () => ({
  requireAuth: (...args: unknown[]) => mockRequireAuth(...args),
}));

vi.mock("@/app/utils/accessManagerServer", () => ({
  getAccessInfoServer: (...args: unknown[]) => mockGetAccessInfoServer(...args),
}));

vi.mock("@/app/services/myResumeStore", () => ({
  getVersionForUser: (...args: unknown[]) => mockGetVersionForUser(...args),
  upsertLinkedInSyncProfile: (...args: unknown[]) =>
    mockUpsertLinkedInSyncProfile(...args),
  markLinkedInSynced: (...args: unknown[]) => mockMarkLinkedInSynced(...args),
}));

vi.mock("@/app/services/linkedinSyncAgent", () => ({
  analyzeAndSyncLinkedIn: (...args: unknown[]) =>
    mockAnalyzeAndSyncLinkedIn(...args),
}));

const SAMPLE_ANALYSIS = {
  resumeStrengthScore: 90,
  alignmentScore: 68,
  scoreBreakdown: {
    headlineFit: 14,
    aboutSummaryAlignment: 10,
    experienceDescriptions: 18,
    titleDateParity: 15,
    skillsAndAiOverlap: 11,
  },
  driftItems: [
    {
      severity: "high" as const,
      section: "about" as const,
      issue: "LinkedIn About is outdated and omits Stripe checkout wins.",
    },
  ],
  syncedDraft: {
    headline: "Senior Product Manager at Stripe | Global Payments & AI Workflows",
    aboutParagraph: "SECRET_PAID_LINKEDIN_ABOUT_COPY",
    experienceDescriptions: [
      {
        roleTitle: "Senior Product Manager",
        company: "Stripe",
        dateRange: "Jan 2023 - Present",
        linkedinDescription: "SECRET_PAID_EXPERIENCE_DESCRIPTION",
      },
    ],
    missingResumeWins: ["SECRET_PAID_MISSING_WIN"],
    missingResumeWinsCount: 1,
    isLocked: false,
  },
};

describe("My Resume LinkedIn Sync API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAuth.mockResolvedValue({ userId: "user-123" });
    mockGetVersionForUser.mockResolvedValue({
      id: "ver-3",
      masterResumeId: "mr-1",
      versionNumber: 3,
      content:
        "Jordan Ellis — Senior Product Manager at Stripe (Jan 2023 - Present). Led checkout conversion across 14 markets, lifting conversion by 8.4%.",
      attachedJobTitle: "Senior PM",
      attachedCompany: "Stripe",
    });
    mockAnalyzeAndSyncLinkedIn.mockResolvedValue(SAMPLE_ANALYSIS);
    mockUpsertLinkedInSyncProfile.mockImplementation(async (params: any) =>
      sanitizeLinkedInProfileForLocked(
        {
          importSource: params.importSource,
          headline: params.headline,
          about: params.about,
          experienceText: params.experienceText,
          lastScoredVersionId: params.versionId,
          lastSyncedVersionId: null,
          alignmentScore: params.alignmentScore,
          resumeScoreSnapshot: params.resumeStrengthScore,
          scoreBreakdown: params.scoreBreakdown,
          driftItems: params.driftItems,
          syncedDraft: params.syncedDraft,
          scoredAt: "2026-11-28T12:00:00Z",
          syncedAt: null,
          syncStatus: "out_of_sync",
        },
        params.isUnlocked
      )
    );
  });

  it("rejects short LinkedIn text (<80 chars)", async () => {
    const req = new NextRequest("http://localhost:3000/api/my-resume/linkedin/sync", {
      method: "POST",
      body: JSON.stringify({ versionId: "ver-3", rawText: "too short" }),
    });
    const res = await POST_SYNC(req);
    expect(res.status).toBe(400);
  });

  it("returns free alignment score + headline and strictly redacts paid copy for unpaid users", async () => {
    mockGetAccessInfoServer.mockResolvedValueOnce({ hasAccess: false, isExpired: true });

    const req = new NextRequest("http://localhost:3000/api/my-resume/linkedin/sync", {
      method: "POST",
      body: JSON.stringify({
        versionId: "ver-3",
        importSource: "paste",
        headline: "Product Manager at Square",
        about: "Product manager building SMB tools for invoicing and payments across North America.",
      }),
    });

    const res = await POST_SYNC(req);
    const data = await res.json();
    const raw = JSON.stringify(data);

    expect(res.status).toBe(200);
    expect(data.isUnlocked).toBe(false);
    expect(data.linkedinProfile.alignmentScore).toBe(68);
    expect(data.linkedinProfile.syncedDraft.headline).toContain("Stripe");
    expect(data.linkedinProfile.syncedDraft.isLocked).toBe(true);
    expect(raw).not.toContain("SECRET_PAID_LINKEDIN_ABOUT_COPY");
    expect(raw).not.toContain("SECRET_PAID_EXPERIENCE_DESCRIPTION");
    expect(raw).not.toContain("SECRET_PAID_MISSING_WIN");
  });

  it("returns full unlocked About, Experience descriptions, and missingResumeWins for All-Access Pass users", async () => {
    mockGetAccessInfoServer.mockResolvedValueOnce({ hasAccess: true, isExpired: false });

    const req = new NextRequest("http://localhost:3000/api/my-resume/linkedin/sync", {
      method: "POST",
      body: JSON.stringify({
        versionId: "ver-3",
        importSource: "pdf",
        rawText:
          "Jordan Ellis | Product Manager at Square | About: Building SMB invoicing tools and merchant analytics.",
      }),
    });

    const res = await POST_SYNC(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.isUnlocked).toBe(true);
    expect(data.linkedinProfile.syncedDraft.isLocked).toBe(false);
    expect(data.linkedinProfile.syncedDraft.aboutParagraph).toBe(
      "SECRET_PAID_LINKEDIN_ABOUT_COPY"
    );
    expect(
      data.linkedinProfile.syncedDraft.experienceDescriptions[0].linkedinDescription
    ).toBe("SECRET_PAID_EXPERIENCE_DESCRIPTION");
  });

  it("marks LinkedIn profile as synced with active version", async () => {
    mockGetAccessInfoServer.mockResolvedValueOnce({ hasAccess: true, isExpired: false });
    mockMarkLinkedInSynced.mockResolvedValueOnce({
      syncStatus: "synced",
      lastSyncedVersionId: "ver-3",
    });

    const req = new NextRequest(
      "http://localhost:3000/api/my-resume/linkedin/mark-synced",
      {
        method: "POST",
        body: JSON.stringify({ versionId: "ver-3" }),
      }
    );
    const res = await POST_MARK_SYNCED(req);
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.linkedinProfile.syncStatus).toBe("synced");
  });
});
