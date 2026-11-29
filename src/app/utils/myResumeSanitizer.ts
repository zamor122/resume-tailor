export type ResumeSourceType =
  | "upload"
  | "manual_edit"
  | "tailor"
  | "futureproof"
  | "linkedin_sync";

export interface MasterResumeVersionView {
  id: string;
  masterResumeId: string;
  versionNumber: number;
  label: string | null;
  content: string;
  sourceType: ResumeSourceType;
  attachedResumeId: string | null;
  attachedJobTitle: string | null;
  attachedCompany: string | null;
  attachedMatchScore: number | null;
  resumeStrengthScore: number | null;
  createdAt: string;
}

export interface MasterResumeView {
  id: string;
  title: string;
  isDefault: boolean;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
  versions: MasterResumeVersionView[];
}

export interface LinkedInScoreBreakdown {
  headlineFit: number; // 0..20
  aboutSummaryAlignment: number; // 0..20
  experienceDescriptions: number; // 0..25
  titleDateParity: number; // 0..20
  skillsAndAiOverlap: number; // 0..15
}

export interface LinkedInDriftItem {
  severity: "high" | "medium" | "low";
  section: "headline" | "about" | "experience" | "dates_titles" | "skills";
  issue: string;
}

export interface LinkedInExperienceDraft {
  roleTitle: string;
  company: string;
  dateRange: string;
  linkedinDescription: string;
  isLocked?: boolean;
}

export interface LinkedInSyncedDraft {
  headline: string;
  aboutParagraph: string;
  experienceDescriptions: LinkedInExperienceDraft[];
  missingResumeWins: string[];
  missingResumeWinsCount: number;
  isLocked?: boolean;
}

export type LinkedInSyncStatus =
  | "not_connected"
  | "needs_score"
  | "synced"
  | "out_of_sync";

export interface LinkedInProfileView {
  importSource: "pdf" | "paste";
  headline: string | null;
  about: string | null;
  experienceText: string | null;
  lastScoredVersionId: string | null;
  lastSyncedVersionId: string | null;
  alignmentScore: number | null;
  resumeScoreSnapshot: number | null;
  scoreBreakdown: LinkedInScoreBreakdown | null;
  driftItems: LinkedInDriftItem[];
  syncedDraft: LinkedInSyncedDraft | null;
  scoredAt: string | null;
  syncedAt: string | null;
  syncStatus: LinkedInSyncStatus;
}

export interface MyResumeWorkspaceResponse {
  masterResumes: MasterResumeView[];
  defaultMasterResumeId: string | null;
  linkedinProfile: LinkedInProfileView | null;
  isUnlocked: boolean;
}

export interface DefaultResumePayload {
  masterResumeId: string;
  title: string;
  isDefault: boolean;
  versionId: string;
  versionNumber: number;
  label: string | null;
  content: string;
  sourceType: ResumeSourceType;
  attachedResumeId: string | null;
  attachedJobTitle: string | null;
  attachedCompany: string | null;
  attachedMatchScore: number | null;
}

const LOCKED_ABOUT_PLACEHOLDER =
  "🔒 Synced LinkedIn About paragraph locked — activate any All-Access Pass to unlock your full first-person LinkedIn About rewrite, role descriptions, and reverse-sync.";

const LOCKED_EXPERIENCE_PLACEHOLDER =
  "🔒 Synced LinkedIn role description locked — unlock with any All-Access Pass to copy aligned descriptions for every role.";

function clampInt(val: unknown, min: number, max: number): number {
  const num = typeof val === "number" && Number.isFinite(val) ? Math.round(val) : min;
  return Math.max(min, Math.min(max, num));
}

/**
 * Clamp each of the 5 LinkedIn alignment pillars to its strict bounds
 * and compute the exact deterministic 0..100 composite score.
 */
export function clampLinkedInBreakdown(
  raw: Partial<Record<keyof LinkedInScoreBreakdown, unknown>> | null | undefined
): { breakdown: LinkedInScoreBreakdown; total: number } {
  const breakdown: LinkedInScoreBreakdown = {
    headlineFit: clampInt(raw?.headlineFit, 0, 20),
    aboutSummaryAlignment: clampInt(raw?.aboutSummaryAlignment, 0, 20),
    experienceDescriptions: clampInt(raw?.experienceDescriptions, 0, 25),
    titleDateParity: clampInt(raw?.titleDateParity, 0, 20),
    skillsAndAiOverlap: clampInt(raw?.skillsAndAiOverlap, 0, 15),
  };

  const total =
    breakdown.headlineFit +
    breakdown.aboutSummaryAlignment +
    breakdown.experienceDescriptions +
    breakdown.titleDateParity +
    breakdown.skillsAndAiOverlap;

  return { breakdown, total };
}

/**
 * Compute whether the user's LinkedIn profile is connected, synced with the
 * active resume version, or out of sync because a newer version is active.
 */
export function computeLinkedInSyncStatus(params: {
  hasLinkedInData: boolean;
  activeVersionId: string | null;
  lastScoredVersionId: string | null;
  lastSyncedVersionId: string | null;
}): LinkedInSyncStatus {
  const {
    hasLinkedInData,
    activeVersionId,
    lastScoredVersionId,
    lastSyncedVersionId,
  } = params;

  if (!hasLinkedInData) return "not_connected";
  if (!lastScoredVersionId && !lastSyncedVersionId) return "needs_score";
  if (activeVersionId && lastSyncedVersionId === activeVersionId) {
    return "synced";
  }
  return "out_of_sync";
}

/**
 * Server-side freemium sanitizer for LinkedIn Sync drafts.
 * Free signed-in users see full alignment score, 5-pillar breakdown, all drift
 * items, and the synced Headline; paid About paragraph, per-role Experience
 * descriptions, and missingResumeWins are strictly redacted unless unlocked.
 */
export function sanitizeLinkedInProfileForLocked(
  profile: LinkedInProfileView,
  isUnlocked: boolean
): LinkedInProfileView {
  if (!profile.syncedDraft) {
    return profile;
  }

  if (isUnlocked) {
    return {
      ...profile,
      syncedDraft: {
        ...profile.syncedDraft,
        experienceDescriptions: profile.syncedDraft.experienceDescriptions.map((exp) => ({
          ...exp,
          isLocked: false,
        })),
        missingResumeWinsCount:
          profile.syncedDraft.missingResumeWinsCount ??
          profile.syncedDraft.missingResumeWins.length,
        isLocked: false,
      },
    };
  }

  const winsCount =
    profile.syncedDraft.missingResumeWinsCount ??
    profile.syncedDraft.missingResumeWins.length;

  return {
    ...profile,
    syncedDraft: {
      headline: profile.syncedDraft.headline,
      aboutParagraph: LOCKED_ABOUT_PLACEHOLDER,
      experienceDescriptions: profile.syncedDraft.experienceDescriptions.map((exp) => ({
        roleTitle: exp.roleTitle,
        company: exp.company,
        dateRange: exp.dateRange,
        linkedinDescription: LOCKED_EXPERIENCE_PLACEHOLDER,
        isLocked: true,
      })),
      missingResumeWins: [],
      missingResumeWinsCount: winsCount,
      isLocked: true,
    },
  };
}
