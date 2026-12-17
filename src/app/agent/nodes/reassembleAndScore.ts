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
import { evaluateResumeAlignmentWithJev } from "@/app/services/jev";
import {
  enforceCandidateHonestyGate,
  stripUnresolvedPlaceholders,
} from "@/app/utils/honestyGrounding";
import {
  RUBRIC_VERSION,
  computeKeywordPanel,
  scoreResumeDeterministically,
} from "@/app/utils/deterministicScorer";
import { emitAgentProgress } from "@/app/utils/agentProgressEmitter";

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
        reason: "Keyword alignment and leadership scope",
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
              reason: "Targeted keyword and achievement enhancement",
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

  // 2. Deterministic ATS formatting hygiene & unresolved placeholder strip (ART-067)
  finalResume = lightSanitizeForATS(finalResume);
  finalResume = rewriteParentheticalKeywords(finalResume);
  finalResume = stripUnresolvedPlaceholders(finalResume).cleaned;

  // 3. Compute final keyword gap (fallback to deterministic panel if JD provided without keywordResult)
  const jd = state.selectedJobDescription?.trim();
  const detKeywordPanel = jd ? computeKeywordPanel(finalResume, jd) : null;
  const keywordGap =
    keywordResult && (keywordResult.criticalKeywords?.length || keywordResult.keywords?.technical?.length)
      ? computeKeywordGap(keywordResult, finalResume)
      : detKeywordPanel
        ? {
            foundInResume: detKeywordPanel.foundInResume,
            missingKeywords: detKeywordPanel.missingKeywords,
          }
        : computeKeywordGap(keywordResult, finalResume);

  // 4. Deterministic rubric scoring + floor guarantee (ART-007 / ART-041 — no synthetic +5 inflation)
  let beforeScore = baselineScore;
  let afterScore = baselineScore;

  if (jd && rawResume) {
    const detBefore = scoreResumeDeterministically({ resumeText: rawResume, jobDescription: jd });
    const detAfter = scoreResumeDeterministically({ resumeText: finalResume, jobDescription: jd });
    beforeScore = state.baselineScore ? baselineScore : detBefore.score;
    afterScore = Math.max(beforeScore, detAfter.score);

    emitAgentProgress({
      step: "finalizing",
      tool: "Jev Alignment Scorer",
      message: "Scoring your before-and-after ATS job match alignment...",
      progress: 94,
    });
    try {
      const apiKey = state.sessionApiKeys?.['TYPESAFE_API_KEY'];
      const [beforeEval, afterEval] = await Promise.all([
        evaluateResumeAlignmentWithJev(rawResume, jd, apiKey),
        evaluateResumeAlignmentWithJev(finalResume, jd, apiKey),
      ]);
      if (
        beforeEval &&
        Number.isFinite(beforeEval.matchScore) &&
        afterEval &&
        Number.isFinite(afterEval.matchScore)
      ) {
        beforeScore = beforeEval.matchScore;
        afterScore = Math.min(98, Math.max(beforeScore, afterEval.matchScore));
      }
    } catch (err) {
      console.warn("[reassembleAndScore] Jev alignment evaluation failed, using deterministic rubric:", err);
      afterScore = Math.max(beforeScore, detAfter.score);
    }
  } else if (detKeywordPanel) {
    beforeScore = baselineScore;
    afterScore = Math.max(beforeScore, detKeywordPanel.matchPercent);
  }

  // 5. Count metrics from what was ACTUALLY applied.
  const placeholderCount = (finalResume.match(/\[[^\]]+\]/g) || []).length;
  const bulletsRewritten = vettedSuggestions.filter((s) => !(s as { honestyReverted?: boolean }).honestyReverted).length;

  const beforeKeywordGap = computeKeywordGap(keywordResult, rawResume);
  const keywordsAdded = keywordGap.foundInResume.filter(
    (kw) => !beforeKeywordGap.foundInResume.includes(kw)
  ).length;

  const improvementMetrics: ImprovementMetrics = {
    bulletsRewritten,
    keywordsAdded,
    scoreImprovement: afterScore - beforeScore,
    intensityApplied: preferences.intensity,
    metricsInjected: placeholderCount,
    rubricVersion: RUBRIC_VERSION,
  } as ImprovementMetrics;

  return {
    finalResumeText: finalResume,
    beforeScore,
    afterScore,
    keywordGap,
    suggestions: vettedSuggestions,
    improvementMetrics,
    logs: [
      `[reassembleAndScore] Reassembled resume | Match score: ${beforeScore}% -> ${afterScore}% (+${afterScore - beforeScore}%) | Suggestions: ${vettedSuggestions.length} | Rubric: ${RUBRIC_VERSION}`,
    ],
  };
}
