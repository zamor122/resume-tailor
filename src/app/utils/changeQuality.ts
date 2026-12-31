import type { ResumeSuggestion } from "@/app/agent/state";
import type { ElicitationFact } from "@/app/types/elicitation";
import { sanitizeElicitationValue } from "@/app/utils/elicitation";
import { isNegatedCalibrationAnswer } from "@/app/utils/honestyGrounding";

/**
 * Deterministic quality reconciliation (Dec 30 guest run).
 * Pure functions only: same suggestions + facts + total delta in,
 * byte-identical ordering, reasons, and per-change deltas out.
 */

const STOP = new Set("the a an and or of to for with in on at by from as is was were are be been responsible duties included tasked".split(" "));
const SYNONYMS: Record<string, string> = {
  managed: "lead", oversaw: "lead", led: "lead", supervised: "lead", directed: "lead",
  helped: "help", assisted: "help", supported: "help",
  stocked: "stock", stocking: "stock", prepared: "prepare", preparing: "prepare",
  coordinated: "coordinate", coordinating: "coordinate",
  improved: "improve", enhanced: "improve", optimized: "improve",
  built: "build", developed: "build", created: "build", engineered: "build",
  utilized: "use", used: "use", using: "use",
};

export function contentTokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}+#.-]*/gu) || [])
    .map((t) => SYNONYMS[t] || t.replace(/(ing|ed|es|s)$/, ""))
    .filter((t) => t.length > 2 && !STOP.has(t));
}

function numbers(text: string): string[] {
  return text.match(/\b\d[\d,.]*\b/g) || [];
}

function addedKeywords(s: ResumeSuggestion): string[] {
  const orig = (s.originalText || "").toLowerCase();
  const sugg = (s.suggestedText || "").toLowerCase();
  return [...(s.keywords || []), ...(s.addedMissingKeywords || [])]
    .filter((k, i, a) => k && a.indexOf(k) === i)
    .filter((k) => sugg.includes(k.toLowerCase()) && !orig.includes(k.toLowerCase()));
}

/** Trivial = wording shuffle with no new evidence, number, or job term. */
export function isTrivialRewrite(s: ResumeSuggestion): boolean {
  const orig = (s.originalText || "").trim();
  const sugg = (s.suggestedText || "").trim();
  if (!sugg || sugg === orig) return true;
  if ((s as { honestyReverted?: boolean }).honestyReverted) return true;
  const newNumbers = numbers(sugg).filter((n) => !numbers(orig).includes(n));
  if (newNumbers.length > 0) return false;
  if (addedKeywords(s).length > 0) return false;
  if (s.evidenceFacts?.length) return false;
  const a = new Set(contentTokens(orig));
  const b = new Set(contentTokens(sugg));
  if (a.size === 0 || b.size === 0) return false;
  const overlap = [...b].filter((t) => a.has(t)).length;
  const jaccard = overlap / new Set([...a, ...b]).size;
  const newContent = [...b].filter((t) => !a.has(t));
  // Synonym/filler-only edits keep (nearly) the same content vocabulary.
  return jaccard >= 0.62 && newContent.length <= 1;
}

export function specificChangeReason(
  s: ResumeSuggestion,
  jobKeywords: string[] = []
): string {
  const parts: string[] = [];
  for (const fact of s.evidenceFacts || []) {
    parts.push(`added what you told us: “${fact.answer}”`);
  }
  const origNumbers = numbers(s.originalText || "");
  const newNumbers = numbers(s.suggestedText || "").filter((n) => !origNumbers.includes(n));
  if (!s.evidenceFacts?.length && newNumbers.length) {
    parts.push(`added the concrete number ${newNumbers.slice(0, 2).join(" and ")} from your own evidence`);
  }
  const kw = addedKeywords(s).filter(
    (k) => !jobKeywords.length || jobKeywords.some((j) => j.toLowerCase() === k.toLowerCase())
  );
  const kwShown = (kw.length ? kw : addedKeywords(s)).slice(0, 2);
  if (kwShown.length) {
    parts.push(`shows the job's ${kwShown.map((k) => `“${k}”`).join(" and ")} requirement in this bullet`);
  }
  if (!parts.length) {
    const section = (s.section || "this role").split("–")[0].trim();
    parts.push(`rewrote your ${section} bullet to name the work itself instead of involvement in it`);
  }
  const reason = parts.join("; ");
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

function factAlreadyVisible(fact: ElicitationFact, suggestions: ResumeSuggestion[]): ResumeSuggestion | undefined {
  const answerTokens = contentTokens(fact.answer);
  const answerNumbers = numbers(fact.answer);
  return suggestions.find((s) => {
    const text = (s.suggestedText || "").toLowerCase();
    if (text.includes(fact.answer.toLowerCase())) return true;
    const numsVisible = answerNumbers.length > 0 && answerNumbers.every((n) => numbers(s.suggestedText || "").includes(n));
    const tokenHits = answerTokens.filter((t) => contentTokens(s.suggestedText || "").includes(t)).length;
    return numsVisible && tokenHits >= Math.min(2, answerTokens.length);
  });
}

function weaveClause(answer: string): string {
  const clean = answer.trim().replace(/\.$/, "");
  // Short scope answers read as a scope clause; full answers stand as evidence.
  return clean.length <= 60 ? ` (${clean})` : ` — ${clean}.`;
}

/**
 * Guarantee interview answers are visible. The model is asked to use facts,
 * but "asked" is not a contract: any answer not already in a bullet is woven
 * verbatim (user's own words, never strengthened) into the best-matching
 * recent-role bullet and tagged for traceability in the rationale.
 */
export function weaveEvidenceFacts(
  suggestions: ResumeSuggestion[],
  facts: ElicitationFact[] = [],
  experience: Array<{ company?: string | null; title?: string | null; dates?: string | null; description?: string | null }> = []
): ResumeSuggestion[] {
  const cleanFacts = facts
    .map((f) => ({
      question: sanitizeElicitationValue(f?.question, 180),
      answer: sanitizeElicitationValue(f?.answer, 400),
    }))
    .filter((f) => f.answer && !isNegatedCalibrationAnswer(f.answer));
  if (!cleanFacts.length) return suggestions;

  const out: ResumeSuggestion[] = suggestions.map((s) => ({ ...s, evidenceFacts: s.evidenceFacts ? [...s.evidenceFacts] : undefined }));

  // No rewrites at all: anchor facts on the most recent role's first bullet.
  if (out.length === 0 && experience.length) {
    const exp = experience[0];
    const firstBullet = (exp.description || "").split(/\r?\n/).map((l) => l.replace(/^[-*•]\s*/, "").trim()).filter(Boolean)[0];
    if (firstBullet) {
      out.push({
        id: "sug-evidence-0",
        section: exp.company ? `${exp.company} – ${exp.title || "Role"}` : "Experience",
        originalText: firstBullet,
        suggestedText: firstBullet.replace(/\.$/, ""),
        reason: "",
        keywords: [],
        status: "accepted",
        jobIndex: 0,
        bulletIndex: 0,
      });
    }
  }

  const usedTargets = new Set<string>();
  for (const fact of cleanFacts) {
    const visible = factAlreadyVisible(fact, out);
    if (visible) {
      visible.evidenceFacts = [...(visible.evidenceFacts || []), fact];
      continue;
    }
    if (!out.length) break;
    const factTokens = new Set(contentTokens(`${fact.question} ${fact.answer}`));
    const ranked = out
      .map((s, idx) => {
        const overlap = contentTokens(`${s.section} ${s.originalText}`).filter((t) => factTokens.has(t)).length;
        const recency = s.jobIndex === undefined ? 2 : Math.max(0, 6 - s.jobIndex * 3);
        const reusePenalty = usedTargets.has(s.id) ? 4 : 0;
        return { s, idx, score: overlap * 3 + recency - reusePenalty };
      })
      .sort((a, b) => b.score - a.score || a.idx - b.idx);
    const target = ranked[0].s;
    target.suggestedText = `${target.suggestedText.trim().replace(/\.$/, "")}${weaveClause(fact.answer)}`;
    target.evidenceFacts = [...(target.evidenceFacts || []), fact];
    usedTargets.add(target.id);
  }

  return out.map((s) =>
    s.evidenceFacts?.length ? { ...s, reason: specificChangeReason(s) } : s
  );
}

/** Most recent role first; summary/skills after experience. Stable + deterministic. */
export function sortSuggestionsRecentFirst(suggestions: ResumeSuggestion[]): ResumeSuggestion[] {
  return suggestions
    .map((s, idx) => ({ s, idx }))
    .sort((a, b) => {
      const rank = (s: ResumeSuggestion) =>
        s.jobIndex !== undefined ? s.jobIndex : s.category === "summary" ? 100 : 90;
      return rank(a.s) - rank(b.s) || (a.s.bulletIndex ?? 0) - (b.s.bulletIndex ?? 0) || a.idx - b.idx;
    })
    .map(({ s }) => s);
}

function deltaWeight(s: ResumeSuggestion): number {
  let w = 1;
  if (s.evidenceFacts?.length) w += 3 * s.evidenceFacts.length;
  const newNumbers = numbers(s.suggestedText || "").filter((n) => !numbers(s.originalText || "").includes(n));
  w += Math.min(3, newNumbers.length);
  w += Math.min(3, addedKeywords(s).length);
  if (s.jobIndex === 0) w += 1;
  return w;
}

/**
 * Integer per-change points that sum EXACTLY to the overall score delta
 * (largest-remainder allocation, deterministic tie-break by order).
 * Replaces the invented Jev "+16% Match" that contradicted a 56->56 total.
 */
export function allocateScoreDeltas(
  suggestions: ResumeSuggestion[],
  totalDelta: number
): ResumeSuggestion[] {
  const total = Math.max(0, Math.round(totalDelta));
  if (!suggestions.length) return suggestions;
  if (total === 0) return suggestions.map((s) => ({ ...s, scoreDeltaPoints: 0 }));
  const weights = suggestions.map(deltaWeight);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (w / weightSum) * total);
  const points = exact.map(Math.floor);
  let remainder = total - points.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, idx) => ({ idx, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.idx - b.idx);
  for (const { idx } of order) {
    if (remainder <= 0) break;
    points[idx] += 1;
    remainder -= 1;
  }
  return suggestions.map((s, i) => ({ ...s, scoreDeltaPoints: points[i] }));
}

/** End-date rank for ordering roles: Present/current newest, then latest year. */
export function roleEndRank(dates?: string | null): number {
  if (!dates) return 0;
  if (/present|current|now/i.test(dates)) return 9999;
  const years = dates.match(/\b(19|20)\d{2}\b/g);
  return years?.length ? Math.max(...years.map(Number)) : 0;
}
