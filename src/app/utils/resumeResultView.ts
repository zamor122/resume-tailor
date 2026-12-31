import type {
  ResumeMetricsSnapshot,
  KeywordGapSnapshot,
  ResumeSuggestion,
} from "@/app/types/humanize";
import type { ResumeSectionGroup } from "@/app/agent/state";
import {
  groupSuggestionsBySection,
  type ParsedResumeForReassemble,
} from "@/app/utils/resumeReassemble";

export type ResultViewMode = "changes" | "resume" | "diff" | "compare";
export type ResultMobileTab = "resume" | "stats";

/**
 * Panel visibility for /resume/[id] (ART-008 recurrence).
 *
 * The previous inline classes combined a view-mode term and a mobile-tab
 * term that could both emit display utilities for the same breakpoint
 * (e.g. stats column: "hidden" from viewMode + "block" from the active
 * Match & Keywords tab). Tailwind resolves same-breakpoint display
 * conflicts by stylesheet order, not class order, and `hidden` wins — so
 * tapping Match & Keywords on mobile showed an empty panel, while on
 * desktop "hidden" + "md:block" leaked the stats column into
 * changes/resume modes at the wrong width.
 *
 * These helpers emit exactly one display utility per breakpoint:
 * - Mobile: the active tab's panel shows, the other is hidden, regardless
 *   of viewMode.
 * - Desktop (md+): main column always shows (full width in changes/resume,
 *   8/12 in diff/compare); stats column shows only in diff/compare.
 */
export function mainPanelClassName(
  viewMode: ResultViewMode,
  mobileTab: ResultMobileTab
): string {
  const span =
    viewMode === "resume" || viewMode === "changes" ? "col-span-12" : "md:col-span-8";
  const display = mobileTab === "resume" ? "block" : "hidden md:block";
  return `${span} space-y-6 min-w-0 ${display}`;
}

export function statsPanelClassName(
  viewMode: ResultViewMode,
  mobileTab: ResultMobileTab
): string {
  const mobileDisplay = mobileTab === "stats" ? "block" : "hidden";
  const desktopDisplay =
    viewMode === "diff" || viewMode === "compare" ? "md:block md:col-span-4" : "md:hidden";
  return `space-y-6 ${mobileDisplay} ${desktopDisplay}`;
}

export interface ResumeResultData {
  originalResume: string;
  tailoredResume: string;
  obfuscatedResume: string;
  contentMap?: Record<string, string> | null;
  jobDescription?: string;
  jobTitle?: string | null;
  beforeScore?: number | null;
  matchScore?: number;
  metrics?: ResumeMetricsSnapshot;
  suggestions?: ResumeSuggestion[];
  sectionGroups?: ResumeSectionGroup[];
  resumeAST?: ParsedResumeForReassemble;
  improvementMetrics?: {
    quantifiedBulletsAdded?: number;
    atsKeywordsMatched?: number;
    activeVoiceConversions?: number;
    sectionsOptimized?: number;
    rubricVersion?: string;
    modelVersion?: string;
  };
  rubricVersion?: string | null;
  modelVersion?: string | null;
  inputHash?: string | null;
  reproducibilityReceipt?: { inputHash?: string; rubricVersion?: string; modelVersion?: string; cached?: boolean } | null;
  freeReveal?: { section: string; originalText: string; improvedText: string } | null;
  resumeId?: string;
  isUnlocked: boolean;
  appliedWithResume?: boolean | null;
  feedbackComment?: string | null;
  accessInfo?: {
    tier: string;
    tierLabel: string;
    expiresAt: string | null;
    remainingTime: number | null;
    isExpired: boolean;
  } | null;
  keywordGap?: KeywordGapSnapshot;
  optionalIfTrueKeywords?: string[];
  segments?: Array<
    | { type: "text" | "unlocked"; text?: string; section?: string }
    | { type: "locked"; count?: number; placeholderLines?: number; section?: string }
  >;
  isGuestRun?: boolean;
  guestExpiresAt?: string | null;
}

/**
 * Map the /api/resume/retrieve payload into page state.
 *
 * ART-001/ART-002: `isGuestRun`/`guestExpiresAt` (and `segments`) must be
 * carried through — dropping them meant the guest claim banner never
 * rendered, so a guest who finished a run had no visible path to save the
 * result before its 24h expiry.
 */
export function mapResumeRetrieveResponse(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  json: any,
  id: string
): ResumeResultData {
  return {
    originalResume: json.originalResume ?? "",
    tailoredResume: json.tailoredResume ?? "",
    obfuscatedResume: json.obfuscatedResume ?? "",
    contentMap: json.contentMap,
    jobDescription: json.jobDescription,
    jobTitle: json.jobTitle ?? null,
    beforeScore: typeof json.beforeScore === "number" ? json.beforeScore : null,
    matchScore: typeof json.matchScore === "number" ? json.matchScore : 0,
    metrics: json.metrics as ResumeResultData["metrics"],
    improvementMetrics: (json.improvementMetrics as ResumeResultData["improvementMetrics"]) ?? {},
    freeReveal: json.freeReveal ?? null,
    resumeId: json.resumeId ?? id,
    isUnlocked: json.isUnlocked ?? false,
    accessInfo: (json.accessInfo as ResumeResultData["accessInfo"]) ?? null,
    appliedWithResume: json.appliedWithResume ?? null,
    feedbackComment: json.feedbackComment ?? null,
    keywordGap: (json.keywordGap as ResumeResultData["keywordGap"]) ?? undefined,
    optionalIfTrueKeywords: Array.isArray(json.optionalIfTrueKeywords)
      ? json.optionalIfTrueKeywords
      : undefined,
    segments: Array.isArray(json.segments) ? json.segments : undefined,
    isGuestRun: json.isGuestRun === true,
    guestExpiresAt: typeof json.guestExpiresAt === "string" ? json.guestExpiresAt : null,
    rubricVersion: json.rubricVersion ?? json.improvementMetrics?.rubricVersion ?? null,
    modelVersion: json.modelVersion ?? json.improvementMetrics?.modelVersion ?? null,
    inputHash: json.inputHash ?? json.reproducibilityReceipt?.inputHash ?? null,
    reproducibilityReceipt: json.reproducibilityReceipt ?? null,
    suggestions: (json.suggestions || json.improvementMetrics?.suggestions || json.formatSpec?.suggestions || []) as ResumeSuggestion[],
    sectionGroups: (json.sectionGroups || json.formatSpec?.sectionGroups || json.improvementMetrics?.sectionGroups || ((json.suggestions || json.formatSpec?.suggestions) && json.originalResume ? groupSuggestionsBySection((json.suggestions || json.formatSpec?.suggestions), json.resumeAST || json.formatSpec?.resumeAST, json.originalResume) : undefined)) as ResumeSectionGroup[] | undefined,
    resumeAST: (json.resumeAST || json.formatSpec?.resumeAST || json.improvementMetrics?.resumeAST || undefined) as ParsedResumeForReassemble | undefined,
  };
}
