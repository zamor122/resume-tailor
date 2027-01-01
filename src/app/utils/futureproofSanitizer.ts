import type { AiToolEntry, ComfortLevel, ToolTier } from "@/app/config/aiToolRegistry";
import type { IndustryCategory } from "@/app/config/domainTaxonomy";
import { containsLockedOverlap } from "@/app/utils/resultSerializer";

export interface DetectedRole {
  id: string;
  title: string;
  company: string;
  dateRange: string;
  isRecentForAi: boolean;
}

export interface AttestedToolInput {
  id: string;
  name?: string;
  status: "used" | "want_to_learn";
  evidenceNote?: string;
  sinceYear?: number;
  customTool?: boolean;
}

export interface LearningGoalItem {
  toolId: string;
  toolName: string;
  goalNote: string;
}

export interface RecommendedToolView {
  id: string;
  name: string;
  vendor: string;
  isIndustryStandard: boolean;
  comfortTier: ComfortLevel;
  tier: ToolTier;
  preselected: boolean;
  mentionedInResume?: boolean;
  complianceBadges: string[];
  fitReason: string;
  shortDescription: string;
}

export interface MentionedToolContext {
  id: string;
  name: string;
  tier: ToolTier;
  matchedText: string;
  confidenceNote?: string;
}

export interface TimelineWarningItem {
  toolId: string;
  toolName: string;
  claimedYear: number;
  introducedYear: number;
  message: string;
}

export interface FutureproofAnalyzeResponse {
  industry: IndustryCategory;
  industryDisplayName: string;
  subRoleLabel: string;
  detectedRoles: DetectedRole[];
  hasRecentRoles: boolean;
  mentionedTools?: MentionedToolContext[];
  /** ART-014: niche tools named verbatim in the resume but absent from the registry */
  customToolMentions?: Array<{ id: string; name: string; matchedText: string }>;
  aspirationalTools?: Array<{ id: string; name: string; matchedText: string }>;
  timelineWarnings?: TimelineWarningItem[];
  detectedLanguage?: "en" | "es" | "other";
  languageNotice?: string;
  classificationConfidence?: "high" | "medium" | "low";
  recommendedTools: RecommendedToolView[];
}

export interface BulletUpgrade {
  id: string;
  roleTitle: string;
  company: string;
  dateRange: string;
  placementType: "role_experience" | "modern_workflows_section";
  toolId: string;
  toolName: string;
  originalBullet: string;
  upgradedBullet: string;
  addedHighlight?: string;
  rationale: string;
  isLocked: boolean;
}

export interface InterviewTalkingPoint {
  toolId: string;
  toolName: string;
  complianceBadges: string[];
  plainEnglishSummary: string;
  thirtySecondAnswer: string;
  framing?: "attested_experience" | "learning_goal_example";
  isLocked: boolean;
}

export interface FutureproofGenerateResponse {
  industry: IndustryCategory;
  industryDisplayName: string;
  selectedTools: Array<{
    id: string;
    name: string;
    vendor: string;
    complianceBadges: string[];
    status?: "used" | "want_to_learn";
  }>;
  attestedToolIds?: string[];
  learningGoals?: LearningGoalItem[];
  placementMode: "inline_roles" | "modern_workflows_section" | "learning_goals_only";
  bulletUpgrades: BulletUpgrade[];
  skillsBlock: string[];
  interviewTalkingPoints: InterviewTalkingPoint[];
  mergedResume: string | null;
  isUnlocked: boolean;
  totalUpgrades: number;
  unlockedCount: number;
  cached?: boolean;
  rubricVersion?: string;
  timelineWarnings?: TimelineWarningItem[];
  remainingGenerations?: number | null;
}

export const FREE_PREVIEW_UPGRADE_COUNT = 2;

export const LOCKED_BULLET_PLACEHOLDER =
  "🔒 AI-integrated bullet locked — unlock with an AI Resume Tailor pass to view, copy, and export your full Futureproof resume.";

const LOCKED_TALKING_POINT_PLACEHOLDER =
  "🔒 Unlock with an AI Resume Tailor pass to access your personalized 30-second interview script for this tool.";

/**
 * Derive free-tier skills STRICTLY from unlocked + attested bullets (ART-016).
 * Locked bullet claims NEVER leak into free skillsBlock. Zero attested tools -> empty skillsBlock.
 */
function deriveFreeSkillsFromUnlocked(
  unlockedBullets: BulletUpgrade[],
  attestedToolIds?: string[]
): string[] {
  const attestedSet = attestedToolIds ? new Set(attestedToolIds) : null;
  const seen = new Set<string>();
  const skills: string[] = [];

  for (const b of unlockedBullets) {
    if (b.isLocked) continue;
    if (attestedSet && attestedSet.size > 0 && !attestedSet.has(b.toolId)) continue;
    if (attestedSet && attestedSet.size === 0) continue;
    const name = (b.toolName || "").trim();
    if (name && !seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      skills.push(name);
    }
  }
  return skills;
}

/**
 * Server-side freemium sanitizer (ART-016, ART-021, ART-022).
 * - Guarantees locked bullets, mergedResume, and locked interview scripts never leave the server.
 * - Derives free skills ONLY from unlocked, attested bullets (ART-016).
 * - Unlocks 1 complete sample interview script tied to an attested unlocked bullet (or illustrative learning example) (ART-021).
 */
export function sanitizeFutureproofForLocked(
  response: FutureproofGenerateResponse
): FutureproofGenerateResponse {
  if (response.isUnlocked) {
    return response;
  }

  const lockedBulletTexts = [
    ...response.bulletUpgrades
      .slice(FREE_PREVIEW_UPGRADE_COUNT)
      .map((b) => b.upgradedBullet),
    // mergedResume is fully locked; its lines are locked text too.
    ...(response.mergedResume ? response.mergedResume.split("\n") : []),
  ].filter(
    (text) =>
      Boolean(text) &&
      !response.bulletUpgrades
        .slice(0, FREE_PREVIEW_UPGRADE_COUNT)
        .some((b) => b.upgradedBullet === text)
  );

  const sanitizedUpgrades: BulletUpgrade[] = response.bulletUpgrades.map(
    (item, idx) => {
      // Allowlist-rebuild every bullet: unknown fields never pass through.
      const base: BulletUpgrade = {
        id: item.id,
        roleTitle: item.roleTitle,
        company: item.company,
        dateRange: item.dateRange,
        placementType: item.placementType,
        toolId: item.toolId,
        toolName: item.toolName,
        originalBullet: item.originalBullet,
        upgradedBullet: item.upgradedBullet,
        rationale: item.rationale,
        isLocked: item.isLocked,
      };
      if (idx < FREE_PREVIEW_UPGRADE_COUNT) {
        return { ...base, isLocked: false };
      }
      return {
        ...base,
        upgradedBullet: LOCKED_BULLET_PLACEHOLDER,
        addedHighlight: undefined,
        rationale: "Unlock your pass to view this tailored AI upgrade.",
        isLocked: true,
      };
    }
  );

  const unlockedUpgrades = sanitizedUpgrades.filter((b) => !b.isLocked);
  const unlockedToolIds = new Set(unlockedUpgrades.map((b) => b.toolId));

  // ART-021: Unlock 1 complete sample interview script tied to an attested unlocked bullet
  // (or the illustrative learning-goal tip if user attested zero tools), lock all remaining scripts.
  // A script that quotes/paraphrases a locked bullet is never the free sample.
  let freeScriptAssigned = false;
  const sanitizedTalkingPoints: InterviewTalkingPoint[] =
    response.interviewTalkingPoints.map((tp, idx) => {
      const scriptLeaksLocked = containsLockedOverlap(
        tp.thirtySecondAnswer || "",
        lockedBulletTexts
      );
      const canBeFreeSample =
        !freeScriptAssigned &&
        !scriptLeaksLocked &&
        (tp.framing === "learning_goal_example" ||
          unlockedToolIds.has(tp.toolId) ||
          (unlockedUpgrades.length === 0 && idx === 0));

      if (canBeFreeSample) {
        freeScriptAssigned = true;
        return {
          toolId: tp.toolId,
          toolName: tp.toolName,
          complianceBadges: tp.complianceBadges,
          plainEnglishSummary: tp.plainEnglishSummary,
          thirtySecondAnswer: tp.thirtySecondAnswer,
          framing: tp.framing,
          isLocked: false,
        };
      }

      return {
        toolId: tp.toolId,
        toolName: tp.toolName,
        complianceBadges: tp.complianceBadges,
        plainEnglishSummary: containsLockedOverlap(
          tp.plainEnglishSummary || "",
          lockedBulletTexts
        )
          ? "Unlock with an AI Resume Tailor pass to view this interview prep."
          : tp.plainEnglishSummary,
        thirtySecondAnswer: LOCKED_TALKING_POINT_PLACEHOLDER,
        framing: tp.framing,
        isLocked: true,
      };
    });

  // ART-016: Free Skills derived strictly from attested + unlocked claims only
  const safeFreeSkills = deriveFreeSkillsFromUnlocked(
    unlockedUpgrades,
    response.attestedToolIds
  );

  const unlockedCount = Math.min(
    FREE_PREVIEW_UPGRADE_COUNT,
    response.bulletUpgrades.length
  );

  // Allowlist-rebuild the whole payload (ART-127): unknown top-level fields
  // from cached/generated responses must not pass through unexamined.
  return {
    industry: response.industry,
    industryDisplayName: response.industryDisplayName,
    selectedTools: (response.selectedTools || []).map((t) => ({
      id: t.id,
      name: t.name,
      vendor: t.vendor,
      complianceBadges: t.complianceBadges,
      ...(t.status ? { status: t.status } : {}),
    })),
    attestedToolIds: response.attestedToolIds,
    learningGoals: (response.learningGoals || []).map((g) => ({
      toolId: g.toolId,
      toolName: g.toolName,
      goalNote: containsLockedOverlap(g.goalNote || "", lockedBulletTexts)
        ? ""
        : g.goalNote,
    })),
    placementMode: response.placementMode,
    bulletUpgrades: sanitizedUpgrades,
    skillsBlock: safeFreeSkills,
    interviewTalkingPoints: sanitizedTalkingPoints,
    mergedResume: null,
    isUnlocked: false,
    totalUpgrades: response.bulletUpgrades.length,
    unlockedCount,
    ...(response.cached !== undefined ? { cached: response.cached } : {}),
    ...(response.rubricVersion ? { rubricVersion: response.rubricVersion } : {}),
    ...(response.timelineWarnings
      ? { timelineWarnings: response.timelineWarnings }
      : {}),
    ...(response.remainingGenerations !== undefined
      ? { remainingGenerations: response.remainingGenerations }
      : {}),
  };
}

/**
 * Build deterministic interview talking points directly from the verified registry,
 * framed strictly around honest experience ("how to talk about work you actually did")
 * or active learning goals ("how to talk about what you're learning") (ART-021).
 */
export function buildTalkingPointsFromRegistry(
  tools: AiToolEntry[],
  learningGoals?: LearningGoalItem[]
): InterviewTalkingPoint[] {
  const experienceScripts: InterviewTalkingPoint[] = tools.map((t) => ({
    toolId: t.id,
    toolName: t.name,
    complianceBadges: t.complianceBadges,
    plainEnglishSummary: `${t.shortDescription} (How to talk about work you actually did)`,
    thirtySecondAnswer: t.interviewTalkingPoint,
    framing: "attested_experience",
    isLocked: false,
  }));

  if (experienceScripts.length > 0) {
    return experienceScripts;
  }

  // Honest learning-goal sample when user attested zero prior AI tool use (ART-013 / ART-021)
  const firstGoal = learningGoals?.[0];
  return [
    {
      toolId: firstGoal?.toolId || "learning-goal-sample",
      toolName: firstGoal?.toolName || "Learning Goal Prep",
      complianceBadges: ["Learning Goal (Not Prior Work)"],
      plainEnglishSummary:
        "Illustrative example: how to talk honestly in an interview about tools you're actively learning.",
      thirtySecondAnswer: firstGoal
        ? `I haven't used ${firstGoal.toolName} in a prior job yet, so I don't list it as past work experience. Right now I'm actively learning how ${firstGoal.toolName} supports day-to-day workflows so I can adopt it safely under company guidelines.`
        : "I don't claim prior workplace AI usage on my resume—I'm actively building familiarity with domain-appropriate tools so I can contribute responsibly where team policy allows.",
      framing: "learning_goal_example",
      isLocked: false,
    },
  ];
}
