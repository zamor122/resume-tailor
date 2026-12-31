import type { AgentState, ImprovementMetrics } from "../state";
import {
  applySuggestionsToOriginal,
  reassembleResumeFromSections,
  buildContactFromOriginal,
  getBulletsList,
  isSubstantiveChange,
  isolatePreciseOriginalChange,
} from "@/app/utils/resumeReassemble";
import { lightSanitizeForATS } from "@/app/utils/atsSanitizer";
import { deduplicateResumeSections } from "@/app/utils/resumeSectionDedupe";
import { rewriteParentheticalKeywords } from "@/app/utils/keywordParenthesesCleaner";
import { validateOrFixEducationBlock } from "@/app/utils/educationValidator";
import {
  sanitizeContactBlock,
  replaceContactBlock,
} from "@/app/utils/contactBlockSanitizer";
import { computeKeywordGap } from "../utils/keywordGap";
import {
  enforceCandidateHonestyGate,
  enforceFullResumeHonestyGuard,
  stripUnresolvedPlaceholders,
} from "@/app/utils/honestyGrounding";
import {
  RUBRIC_VERSION,
  computeKeywordPanel,
  scoreResumeDeterministically,
} from "@/app/utils/deterministicScorer";
import { emitAgentProgress } from "@/app/utils/agentProgressEmitter";
import {
  allocateScoreDeltas,
  isTrivialRewrite,
  sortSuggestionsRecentFirst,
  specificChangeReason,
  weaveEvidenceFacts,
} from "@/app/utils/changeQuality";

export async function reassembleAndScoreNode(
  state: AgentState
): Promise<Partial<AgentState>> {
  const {
    resumeAST,
    tailoredSummary = "",
    tailoredBulletsByJob = [],
    suggestions = [],
    rawResume,
    keywordResult,
    baselineScore = 50,
    preferences,
  } = state;

  if (!rawResume || rawResume.trim().length === 0) {
    return {
      finalResumeText: rawResume,
      afterScore: baselineScore,
      suggestions: [],
    };
  }

  // 1. Surgical in-place application: preserves 100% of original headers, custom sections, and formatting
  const activeSuggestions = [...(suggestions || [])];
  if (activeSuggestions.length === 0) {
    if (tailoredSummary && resumeAST?.summary && tailoredSummary.trim() !== resumeAST.summary.trim()) {
      activeSuggestions.push({
        id: "sug-summary-auto",
        section: "Summary",
        originalText: resumeAST.summary.trim(),
        suggestedText: tailoredSummary.trim(),
        reason: "Summary rewritten from your tailored bullets",
        keywords: [],
        status: "accepted",
      });
    }
    if (tailoredBulletsByJob && tailoredBulletsByJob.length > 0 && resumeAST?.experience) {
      const expList = resumeAST.experience;
      tailoredBulletsByJob.forEach((newBullets, jobIdx) => {
        const origExp = expList[jobIdx];
        if (!origExp || !newBullets) return;

        const origList = getBulletsList(origExp.description);
        const newList = getBulletsList(newBullets);

        newList.forEach((nb, bulletIdx) => {
          const cleanN = nb.replace(/^([-*•–—]|\d+\.)\s*/, "").trim();
          const cleanO = (origList[bulletIdx] || "").replace(/^([-*•–—]|\d+\.)\s*/, "").trim();

          if (cleanN && isSubstantiveChange(cleanO, cleanN)) {
            activeSuggestions.push({
              id: `sug-job-${jobIdx}-b-${bulletIdx}-auto`,
              section: origExp.company ? `${origExp.company} – ${origExp.title || "Role"}` : "Experience",
              originalText: cleanO,
              suggestedText: cleanN,
              reason: "Bullet rewritten with your own evidence",
              keywords: [],
              status: "accepted",
              jobIndex: jobIdx,
              bulletIndex: bulletIdx,
            });
          }
        });
      });
    }
  }

  // 1a. Interview answers visible + trivial shuffles suppressed (Dec 30)
  const wovenSuggestions = weaveEvidenceFacts(
    activeSuggestions,
    state.userSuppliedFacts || [],
    resumeAST?.experience || []
  ).filter((sug) => !isTrivialRewrite(sug));
  // Templated repetition guard: the same appended clause on multiple bullets
  // reads as keyword stuffing and tanks the deterministic score. Keep the
  // first occurrence, revert later duplicates to their original bullet.
  const seenAddedClauses = new Set<string>();
  const dedupedSuggestions = wovenSuggestions.filter((sug) => {
    const orig = (sug.originalText || "").trim().toLowerCase();
    const sugg = (sug.suggestedText || "").trim().toLowerCase();
    const added = sugg.startsWith(orig.replace(/\.$/, "")) ? sugg.slice(orig.replace(/\.$/, "").length).trim() : "";
    if (added.length < 20) return true;
    if (seenAddedClauses.has(added)) return false;
    seenAddedClauses.add(added);
    return true;
  });
  activeSuggestions.length = 0;
  activeSuggestions.push(...dedupedSuggestions);

  // 1b. Honesty & Grounding Gate (ART-040 / ART-067): strip unverified claims & placeholders
  const gated = enforceCandidateHonestyGate({
    suggestions: activeSuggestions,
    rawSourceResume: rawResume,
    calibrationAnswers: state.userSuppliedFacts,
  });
  const vettedSuggestions = gated.suggestions;

  let finalResume: string;
  if (vettedSuggestions.length > 0) {
    finalResume = applySuggestionsToOriginal(rawResume, vettedSuggestions);
  } else {
    finalResume = rawResume;
  }

  // 2. Deterministic ATS formatting hygiene & unresolved placeholder strip + full-resume honesty guard (ART-040 / ART-067)
  finalResume = lightSanitizeForATS(finalResume);
  finalResume = rewriteParentheticalKeywords(finalResume);
  finalResume = stripUnresolvedPlaceholders(finalResume).cleaned;
  const fullGuard = enforceFullResumeHonestyGuard({
    rawSourceResume: rawResume,
    tailoredResume: finalResume,
    calibrationAnswers: state.userSuppliedFacts,
  });
  finalResume = fullGuard.resumeText;

  // 3. Compute keyword gap strictly against raw source resume (ART-042 / ART-088: never claim ungrounded injections as already in resume)
  const jd = state.selectedJobDescription?.trim();
  const detKeywordPanel = jd ? computeKeywordPanel(rawResume, jd) : null;
  const keywordGap =
    keywordResult && (keywordResult.criticalKeywords?.length || keywordResult.keywords?.technical?.length)
      ? computeKeywordGap(keywordResult, rawResume)
      : detKeywordPanel
        ? {
            foundInResume: detKeywordPanel.foundInResume,
            missingKeywords: detKeywordPanel.missingKeywords,
          }
        : computeKeywordGap(keywordResult, rawResume);

  // 4. Deterministic rubric scoring only (Dec 30): the coarse Jev 0-4
  // alignment rating used to override this and bucket real improvements
  // into 56->56, and it is not reproducible. Same input, same score.
  let beforeScore = baselineScore;
  let afterScore = baselineScore;

  if (jd && rawResume) {
    const detBefore = scoreResumeDeterministically({ resumeText: rawResume, jobDescription: jd });
    const detAfter = scoreResumeDeterministically({ resumeText: finalResume, jobDescription: jd });
    beforeScore = detBefore.score;
    afterScore = detAfter.score; // report truth; floor guarantee is candidate selection, not score masking
    emitAgentProgress({
      step: "finalizing",
      tool: "Deterministic Scorer",
      message: "Scoring your before-and-after job match with the published rubric...",
      progress: 94,
    });
  } else if (detKeywordPanel) {
    beforeScore = baselineScore;
    afterScore = detKeywordPanel.matchPercent;
  }

  // 5. Count metrics from what was ACTUALLY applied.
  const placeholderCount = 0; // placeholders are stripped above; none are injected metrics
  const bulletsRewritten = vettedSuggestions.filter((s) => !(s as { honestyReverted?: boolean }).honestyReverted).length;

  const finalKeywordGap = jd ? computeKeywordPanel(finalResume, jd) : keywordGap;
  const keywordsAdded = finalKeywordGap.foundInResume.filter(
    (kw) => !keywordGap.foundInResume.includes(kw)
  ).length;

  const improvementMetrics: ImprovementMetrics = {
    bulletsRewritten,
    keywordsAdded,
    scoreImprovement: afterScore - beforeScore,
    intensityApplied: preferences.intensity,
    metricsInjected: placeholderCount,
    rubricVersion: RUBRIC_VERSION,
  } as ImprovementMetrics;

  const reconciledSuggestions = allocateScoreDeltas(
    sortSuggestionsRecentFirst(
      vettedSuggestions.map((sug) => ({
        ...sug,
        reason: specificChangeReason(sug, state.sortedMissingKeywords || []),
      }))
    ),
    afterScore - beforeScore
  );

  return {
    finalResumeText: finalResume,
    beforeScore,
    afterScore,
    keywordGap,
    suggestions: reconciledSuggestions,
    improvementMetrics,
    logs: [
      `[reassembleAndScore] Reassembled resume | Match score: ${beforeScore}% -> ${afterScore}% (+${afterScore - beforeScore}%) | Suggestions: ${vettedSuggestions.length} | Rubric: ${RUBRIC_VERSION}`,
    ],
  };
}
