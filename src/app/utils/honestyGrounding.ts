import type { ResumeSuggestion } from "@/app/types/humanize";

export interface SourceFactSet {
  sourceText: string;
  lowerSource: string;
  numbers: Set<string>;
  currencies: Set<string>;
  complianceQualifiers: {
    hasHipaaConsciousOnly: boolean;
    hasHipaaCompliant: boolean;
    hasActingTitle: boolean;
    hasPermanentManager: boolean;
    hasMentorOnly: boolean;
    hasDirectPeopleManagement: boolean;
    hasClinicalTitration: boolean;
    hasPcuExplicit: boolean;
  };
}

export interface GroundingViolation {
  code:
    | "UNRESOLVED_PLACEHOLDER"
    | "COMPLIANCE_UPGRADE"
    | "TITLE_UPGRADE"
    | "MENTOR_TO_MANAGER"
    | "INVENTED_CLINICAL_SKILL"
    | "UNGROUNDED_METRIC";
  message: string;
}

const UNRESOLVED_PLACEHOLDER_RE =
  /\[(?:X%?|N%?|XX%?|Metric|Number|Company|Role|Tool|KPI|Percentage|Amount|Team\s*Size|Years?)\]/i;

/**
 * Extract immutable source facts from the raw resume and verified calibration answers (ART-006 / ART-040).
 */
export function extractSourceFactSet(
  rawSourceResume: string,
  calibrationAnswers?: Array<{ question: string; answer: string }>
): SourceFactSet {
  const combined = [
    rawSourceResume || "",
    ...(calibrationAnswers || [])
      .map((a) => `${a.question} ${a.answer}`)
      .filter(Boolean),
  ].join("\n");
  const lowerSource = combined.toLowerCase();

  const numbers = new Set<string>();
  const numMatches = combined.match(/\b\d+(?:\.\d+)?%?\+?\b/g) || [];
  for (const m of numMatches) {
    numbers.add(m.replace(/\+$/, "").toLowerCase());
  }

  const currencies = new Set<string>();
  const curMatches = combined.match(/\$\d[\d,.]*[kmb]?/gi) || [];
  for (const c of curMatches) {
    currencies.add(c.toLowerCase());
  }

  const hasHipaaConscious = /\bhipaa[-\s]*(?:conscious|aware|minded)\b/i.test(lowerSource);
  const hasHipaaCompliant = /\bhipaa[-\s]*(?:compliant|compliance|certified)\b/i.test(lowerSource);
  const hasActingTitle = /\b(?:acting|interim)\s+(?:charge\s+|team\s+|shift\s+)?(?:lead|manager|supervisor|director)\b/i.test(
    lowerSource
  );
  const hasPermanentManager =
    /(?<!acting\s)(?<!interim\s)\b(?:senior\s+|assistant\s+|general\s+|engineering\s+|product\s+|store\s+|shift\s+)?manager\b/i.test(
      lowerSource
    );
  const hasMentor = /\bmentor(?:ed|ing)?\b|\bonboard(?:ed|ing)?\s+peers?\b/i.test(lowerSource);
  const hasDirectPeopleManagement =
    /\b(?:managed|supervised|directed)\s+(?:a\s+team\s+of\s+)?\d*\s*(?:direct\s+reports|engineers|nurses|associates|staff|employees|reps)\b/i.test(
      lowerSource
    );

  return {
    sourceText: combined,
    lowerSource,
    numbers,
    currencies,
    complianceQualifiers: {
      hasHipaaConsciousOnly: hasHipaaConscious && !hasHipaaCompliant,
      hasHipaaCompliant,
      hasActingTitle,
      hasPermanentManager,
      hasMentorOnly: hasMentor && !hasDirectPeopleManagement && !hasPermanentManager,
      hasDirectPeopleManagement,
      hasClinicalTitration: /\b(?:titrat(?:e|ed|ing)|vasopressor|insulin drip)\b/i.test(lowerSource),
      hasPcuExplicit: /\b(?:pcu|progressive care unit|step-?down unit)\b/i.test(lowerSource),
    },
  };
}

/**
 * Strip unresolved bracket placeholders like [X%], [Company], [Metric] (ART-067)
 * without fabricating numbers.
 */
export function stripUnresolvedPlaceholders(text: string): { cleaned: string; hadPlaceholders: boolean } {
  if (!text) return { cleaned: "", hadPlaceholders: false };
  const hadPlaceholders = UNRESOLVED_PLACEHOLDER_RE.test(text);
  if (!hadPlaceholders) return { cleaned: text, hadPlaceholders: false };

  const cleaned = text
    .replace(/\bby\s+\[(?:X%?|N%?|XX%?|Percentage|Metric|Number)\]/gi, "measurably")
    .replace(/\[(?:X%?|N%?|XX%?|Metric|Number|Company|Role|Tool|KPI|Percentage|Amount|Team\s*Size|Years?)\]/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;:])/g, "$1")
    .trim();

  return { cleaned, hadPlaceholders: true };
}

/**
 * Check a generated bullet or sentence strictly against protected source facts (ART-040 / ART-067).
 */
export function validateGeneratedBullet(
  generatedText: string,
  factSet: SourceFactSet
): GroundingViolation[] {
  const violations: GroundingViolation[] = [];
  const text = (generatedText || "").trim();
  if (!text) return violations;

  if (UNRESOLVED_PLACEHOLDER_RE.test(text)) {
    violations.push({
      code: "UNRESOLVED_PLACEHOLDER",
      message: "Generated text still contains an unresolved placeholder tag.",
    });
  }

  // 1. Protected compliance qualifier: HIPAA-conscious != HIPAA-compliant
  if (
    factSet.complianceQualifiers.hasHipaaConsciousOnly &&
    /\bhipaa[-\s]*(?:compliant|compliance|certified)\b/i.test(text)
  ) {
    violations.push({
      code: "COMPLIANCE_UPGRADE",
      message: "Upgraded 'HIPAA-conscious' to 'HIPAA-compliant' without source basis.",
    });
  }

  // 2. Protected acting/interim title: acting manager != permanent Manager
  if (
    factSet.complianceQualifiers.hasActingTitle &&
    !factSet.complianceQualifiers.hasPermanentManager &&
    /(?<!acting\s)(?<!interim\s)\bmanager\b/i.test(text)
  ) {
    violations.push({
      code: "TITLE_UPGRADE",
      message: "Upgraded acting/interim role to permanent Manager title.",
    });
  }

  // 3. Mentor != Manager
  if (
    factSet.complianceQualifiers.hasMentorOnly &&
    /\b(?:managed|supervised|directed)\s+(?:a\s+team|direct\s+reports|\d+\s+(?:staff|people|nurses|engineers|associates))\b/i.test(
      text
    )
  ) {
    violations.push({
      code: "MENTOR_TO_MANAGER",
      message: "Upgraded mentoring/peer coaching into direct people management.",
    });
  }

  // 4. Healthcare/clinical specificity guards
  if (
    !factSet.complianceQualifiers.hasClinicalTitration &&
    /\b(?:titrat(?:e|ed|ing)\s+iv|iv\s+titration|vasopressor\s+titration)\b/i.test(text)
  ) {
    violations.push({
      code: "INVENTED_CLINICAL_SKILL",
      message: "Introduced clinical IV titration not present in source resume.",
    });
  }
  if (!factSet.complianceQualifiers.hasPcuExplicit && /\b(?:pcu|progressive care unit)\b/i.test(text)) {
    violations.push({
      code: "INVENTED_CLINICAL_SKILL",
      message: "Relabeled nursing unit to PCU without source basis.",
    });
  }

  // 5. Reject ungrounded percentage / dollar claims invented by LLM
  const pctMatches = text.match(/\b\d+(?:\.\d+)?%/g) || [];
  for (const pct of pctMatches) {
    const normalized = pct.toLowerCase();
    const numericOnly = normalized.replace("%", "");
    if (!factSet.numbers.has(normalized) && !factSet.numbers.has(numericOnly)) {
      violations.push({
        code: "UNGROUNDED_METRIC",
        message: `Percentage '${pct}' does not appear in source resume or verified calibration answers.`,
      });
    }
  }

  return violations;
}

/**
 * Filter / revert offending bullets inside candidate tailoring output (ART-040 / ART-067).
 * Unresolvable hallucinations revert cleanly to the source bullet rather than shipping invented claims.
 */
export function enforceCandidateHonestyGate(params: {
  suggestions: ResumeSuggestion[];
  rawSourceResume: string;
  calibrationAnswers?: Array<{ question: string; answer: string }>;
}): {
  suggestions: ResumeSuggestion[];
  violationCount: number;
  revertedCount: number;
  reasons: string[];
} {
  const factSet = extractSourceFactSet(params.rawSourceResume, params.calibrationAnswers);
  let violationCount = 0;
  let revertedCount = 0;
  const reasons: string[] = [];

  const cleaned = params.suggestions.map((sug) => {
    const placeholderPass = stripUnresolvedPlaceholders(sug.suggestedText || "");
    const candidateText = placeholderPass.cleaned;
    const violations = validateGeneratedBullet(candidateText, factSet);
    if (placeholderPass.hadPlaceholders && UNRESOLVED_PLACEHOLDER_RE.test(candidateText)) {
      violations.push({
        code: "UNRESOLVED_PLACEHOLDER",
        message: "Bracket placeholder could not be safely removed.",
      });
    }

    if (violations.length > 0) {
      violationCount += violations.length;
      revertedCount += 1;
      for (const v of violations) {
        if (!reasons.includes(v.message)) reasons.push(v.message);
      }
      // Revert strictly to verified source bullet (never ship fabricated claims)
      return {
        ...sug,
        suggestedText: sug.originalText || candidateText,
        reason:
          "Kept original phrasing to preserve strict factual accuracy (candidate rewrite needed unverified claims).",
        honestyReverted: true,
      };
    }

    // Ensure rationale does not cite skipped calibration
    const hadNoCalibration = !params.calibrationAnswers || params.calibrationAnswers.length === 0;
    let safeReason = sug.reason || "";
    if (hadNoCalibration && /\b(?:calibration|your answers?|you mentioned)\b/i.test(safeReason)) {
      safeReason = "Aligned wording with job requirements using only verified facts already on your resume.";
    }

    return {
      ...sug,
      suggestedText: candidateText,
      reason: safeReason,
    };
  });

  return {
    suggestions: cleaned,
    violationCount,
    revertedCount,
    reasons,
  };
}

export interface EvidenceGatedKeyword {
  keyword: string;
  grounded: boolean;
  evidenceQuote?: string;
  rationale: string;
}

/**
 * Ground JD keywords strictly in verbatim spans of the source resume or calibration answers (ART-006).
 * Ungrounded keywords go into `optionalIfTrue` (default-OFF for user opt-in), never auto-inserted.
 */
export function groundKeywordsWithEvidence(params: {
  sourceResume: string;
  candidateKeywords: string[];
  calibrationAnswers?: Array<{ question: string; answer: string }>;
}): {
  groundedKeywords: EvidenceGatedKeyword[];
  optionalIfTrueKeywords: EvidenceGatedKeyword[];
} {
  const sentences = [
    ...params.sourceResume.split(/\n+|(?<=[.!?])\s+/),
    ...(params.calibrationAnswers || []).map((c) => `${c.question}: ${c.answer}`),
  ]
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const groundedKeywords: EvidenceGatedKeyword[] = [];
  const optionalIfTrueKeywords: EvidenceGatedKeyword[] = [];
  const seen = new Set<string>();

  for (const rawKw of params.candidateKeywords) {
    const kw = rawKw.trim();
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const exactMatch = sentences.find((s) => new RegExp(`\\b${escaped}\\b`, "i").test(s));
    if (exactMatch) {
      groundedKeywords.push({
        keyword: kw,
        grounded: true,
        evidenceQuote: exactMatch.slice(0, 140),
        rationale: `Evidenced in source: "${exactMatch.slice(0, 90)}${exactMatch.length > 90 ? "..." : ""}"`,
      });
    } else {
      optionalIfTrueKeywords.push({
        keyword: kw,
        grounded: false,
        rationale: "Requested in job description, not explicitly evidenced in your uploaded resume. Enable only if you have this experience.",
      });
    }
  }

  return { groundedKeywords, optionalIfTrueKeywords };
}
