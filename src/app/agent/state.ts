import type { TailoringPreferences } from "@/app/types/tailoringPreferences";
import type { ElicitationFact } from "@/app/types/elicitation";
import type { ParsedResumeForReassemble } from "@/app/utils/resumeReassemble";
import type { JDInterpreterResult } from "@/app/utils/keyword-extraction";
import type { SeniorityTier } from "@/app/utils/seniorityClassifier";
import type { JevJudgeResult } from "@/app/services/jev";
import type { IndustryCategory } from "@/app/config/domainTaxonomy";
import type { JobRoleKnowledge } from "@/app/services/jobKnowledge";

export interface CandidateProfile {
  primaryTitle: string;
  canonicalRole?: string;
  industryCategory?: IndustryCategory;
  seniorityLevel: string;
  topSkills: string[];
  domain: string;
  searchQuery: string;
  seniorityTier?: SeniorityTier;
  successPillars?: string[];
  careerArc?: string;
  jobKnowledge?: JobRoleKnowledge;
}

export interface DiscoveredJob {
  title: string;
  company: string;
  location: string;
  url: string;
  snippet: string;
}

export type RecencyTier = "recent_deep" | "mid_career" | "foundational";

export interface JobAudit {
  jobIndex: number;
  hasChanges: boolean;
  bulletIndices: number[] | 'all';
  auditRationale: string;
  recencyTier?: RecencyTier;
}

export interface JobBulletChange {
  jobIndex: number;
  bulletIndices: number[] | 'all';
  reason: string;
  recencyTier?: RecencyTier;
}

export interface BulletPlan {
  summaryChange: boolean;
  jobBulletChanges: JobBulletChange[];
  jobAudits?: JobAudit[];
  skillsChange: boolean;
}


export interface ImprovementMetrics {
  bulletsRewritten: number;
  keywordsAdded: number;
  scoreImprovement: number;
  intensityApplied: string;
  metricsInjected: number;
}

export interface ResumeSuggestion {
  id: string;
  section: string;
  originalText: string;
  suggestedText: string;
  reason: string;
  keywords: string[];
  category?: "keyword" | "metric" | "summary" | "action_verb" | "streamline";
  status?: "pending" | "accepted" | "rejected";
  jobIndex?: number;
  bulletIndex?: number;
  jevJudge?: JevJudgeResult;
  /** Missing JD keywords not in the original resume that were introduced in this change */
  addedMissingKeywords?: string[];
  /** Candidate reaction capturing whether the keyword addition/change was helpful */
  reaction?: "helpful" | "not_helpful";
  /** User-supplied interview facts visibly woven into this bullet (traceability). */
  evidenceFacts?: ElicitationFact[];
  /** Reconciled share of the overall score delta; all changes sum to it exactly. */
  scoreDeltaPoints?: number;
  isLocked?: boolean;
  isFreeReveal?: boolean;
  isFreeSample?: boolean;
}

export type SectionGroupType = "experience" | "skills" | "summary" | "other";
export type SectionTailorStatus = "pending" | "tailoring" | "ready" | "reviewed" | "unchanged";

export interface ResumeSectionGroup {
  id: string;
  sectionType: SectionGroupType;
  title: string;
  subtitle?: string;
  jobIndex?: number;
  orderIndex: number;
  status: SectionTailorStatus;
  auditRationale: string;
  suggestions: ResumeSuggestion[];
  originalContent: string;
  tailoredContent?: string;
  hasChanges: boolean;
}

export interface AgentLog {
  step: string;
  message: string;
  timestamp: string;
}

export interface AgentState {
  // Inputs
  rawResume: string;
  rawJobDescription?: string;
  sessionId?: string;
  userId?: string;
  parentResumeId?: string;
  preferences: TailoringPreferences;
  modelKey?: string;
  sessionApiKeys?: Record<string, string>;
  /**
   * TRUE specifics the candidate supplied during guided elicitation. The user is
   * the source of every number here; the tailoring node may USE these facts but
   * must never inflate them (see src/app/utils/elicitation.ts).
   */
  userSuppliedFacts?: ElicitationFact[];

  // Parsed Structures
  resumeAST?: ParsedResumeForReassemble;
  candidateProfile?: CandidateProfile;
  careerArc?: string;
  seniorityTier?: SeniorityTier;
  successPillars?: string[];

  // Job Target
  selectedJobDescription?: string;
  discoveredJobs?: DiscoveredJob[];
  companyResearch?: any;
  jobTitle?: string;
  canonicalRole?: string;
  industryCategory?: IndustryCategory;
  jobKnowledge?: JobRoleKnowledge;

  // Keyword Analysis
  keywordResult?: JDInterpreterResult;
  sortedMissingKeywords?: string[];
  baselineScore?: number;

  // Bullet Planning
  bulletPlan?: BulletPlan;

  // Section Orchestration
  sectionGroups?: ResumeSectionGroup[];
  activeSectionId?: string;
  sectionCache?: Record<string, ResumeSectionGroup>;

  // Generation Results
  tailoredSummary?: string;
  tailoredBulletsByJob?: string[];
  tailoredSkills?: string;
  suggestions?: ResumeSuggestion[];

  // Final Output
  finalResumeText?: string;
  beforeScore?: number;
  afterScore?: number;
  keywordGap?: { foundInResume: string[]; missingKeywords: string[] };
  improvementMetrics?: ImprovementMetrics;

  // Tracking
  logs: string[];
  errors: string[];
}
