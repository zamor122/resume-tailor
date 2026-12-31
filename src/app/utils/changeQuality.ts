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

export function dedupeFacts(facts: ElicitationFact[] = []): ElicitationFact[] {
  const seen = new Set<string>();
  return facts.filter((f) => {
    const key = (f.answer || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function specificChangeReason(
  s: ResumeSuggestion,
  jobKeywords: string[] = []
): string {
  const parts: string[] = [];
  for (const fact of dedupeFacts(s.evidenceFacts)) {
    parts.push(`added what you told us: “${fact.answer}”`);
  }
  const origNumbers = numbers(s.originalText || "");
  const newNumbers = numbers(s.suggestedText || "").filter((n) => !origNumbers.includes(n));
  if (!dedupeFacts(s.evidenceFacts).length && newNumbers.length) {
    parts.push(`surfaced the concrete number ${newNumbers.slice(0, 2).join(" and ")} already in your resume`);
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

const CONCEPTS: Record<string, string[]> = {
  people: ["manager","managers","team","teams","people","staff","employee","employees","report","reports","lead","led","supervis","direct","hire","train","mentor","stakeholder"],
  volume: ["record","records","request","requests","ticket","tickets","case","cases","order","orders","customer","customers","client","clients","user","users","queue","volume","weekly","daily","month"],
  speed: ["minute","minutes","hour","hours","day","days","week","weeks","time","turnaround","faster","cut","reduced","reduce","saved","saving","wait","cycle","process","workflow"],
  data: ["data","record","records","database","spreadsheet","report","reports","dashboard","cleanup","clean","audit","accuracy","error","errors","system","systems","tool","tools","automation","automated"],
  money: ["cost","costs","budget","revenue","sales","dollar","dollars","saved","saving","expense","price","contract"],
  quality: ["quality","accuracy","error","errors","compliance","audit","standard","standards","satisfaction","complaint","complaints","defect"],
};
function conceptSet(text: string): Set<string> {
  const lower = text.toLowerCase();
  const out = new Set<string>();
  for (const [concept, words] of Object.entries(CONCEPTS)) {
    if (words.some((w) => new RegExp(`\\b${w}`).test(lower))) out.add(concept);
  }
  return out;
}
/** Semantic relevance: answer concepts/tokens >> question; recency is only a tiebreak. */
export function factRelevance(fact: ElicitationFact, candidateText: string): number {
  const candTokens = new Set(contentTokens(candidateText));
  const answerTokens = [...new Set(contentTokens(fact.answer))].filter((tok) => !/^\d/.test(tok));
  const questionTokens = [...new Set(contentTokens(fact.question || ""))].filter((tok) => !/^\d/.test(tok));
  let score = 0;
  for (const tok of answerTokens) if (candTokens.has(tok)) score += 4;
  for (const tok of questionTokens) if (candTokens.has(tok)) score += 1;
  const factConcepts = conceptSet(`${fact.answer} ${fact.question || ""}`);
  const candConcepts = conceptSet(candidateText);
  for (const c of factConcepts) if (candConcepts.has(c)) score += 6;
  return score;
}

const GERUNDS: Record<string,string> = { reduced:"reducing", cut:"cutting", improved:"improving", increased:"increasing", built:"building", led:"leading", managed:"managing", handled:"handling", supported:"supporting", trained:"training", cleaned:"cleaning", automated:"automating", saved:"saving", delivered:"delivering", created:"creating", designed:"designing", coordinated:"coordinating", processed:"processing", resolved:"resolving", served:"serving", worked:"working", helped:"helping", ran:"running", oversaw:"overseeing", supervised:"supervising", maintained:"maintaining", developed:"developing", implemented:"implementing", launched:"launching", grew:"growing", dropped:"dropping", shortened:"shortening", sped:"speeding" };

/**
 * Integrate the answer into the bullet as a natural clause, keeping every
 * number/fact in the user's own words — no parenthetical append, no
 * strengthening. "6 managers, cut from 60 to 35 minutes" becomes
 * ", covering 6 managers, cut from 60 to 35 minutes".
 */
export function integrateFactClause(bullet: string, answer: string): string {
  const base = bullet.trim().replace(/\.$/, "");
  let a = answer.trim().replace(/\.$/, "");
  a = a.replace(/^(about|around|roughly|approximately|maybe)\s+/i, (m) => m.toLowerCase());
  // "I reduced X" -> "reducing X"
  const pronounVerb = a.match(/^(?:i|we)\s+(\w+)\s+(.*)$/i);
  if (pronounVerb && GERUNDS[pronounVerb[1].toLowerCase()]) {
    return `${base}, ${GERUNDS[pronounVerb[1].toLowerCase()]} ${pronounVerb[2]}.`;
  }
  // Leading quantity fragment: choose a governing verb from the noun.
  if (/^\d/.test(a)) {
    const lower = a.toLowerCase();
    const verb = /manager|people|staff|employee|team|report/.test(lower) ? "covering"
      : /request|ticket|case|order|call/.test(lower) ? "handling"
      : /record|account|file|document/.test(lower) ? "covering"
      : "covering";
    return `${base}, ${verb} ${a}.`;
  }
  // Full sentence: semicolon clause, lowercased opener (facts unchanged).
  if (/^(the|this|that|it|they|he|she)\b/i.test(a) || a.split(/\s+/).length >= 9) {
    return `${base}; ${a.charAt(0).toLowerCase()}${a.slice(1)}.`;
  }
  // Short fragment: comma clause.
  return `${base}, ${a.charAt(0).toLowerCase()}${a.slice(1)}.`;
}

/**
 * Guarantee interview answers are visible AND placed on the semantically
 * relevant bullet/role. If no existing suggestion is relevant but an
 * experience bullet is, anchor a new suggestion on that bullet instead of
 * forcing the fact into a mismatched change. Facts are integrated as a
 * natural clause in the user's own words, never strengthened.
 */
export function weaveEvidenceFacts(
  suggestions: ResumeSuggestion[],
  facts: ElicitationFact[] = [],
  experience: Array<{ company?: string | null; title?: string | null; dates?: string | null; description?: string | null }> = []
): ResumeSuggestion[] {
  const cleanFacts = dedupeFacts(facts
    .map((f) => ({
      question: sanitizeElicitationValue(f?.question, 180),
      answer: sanitizeElicitationValue(f?.answer, 400),
    }))
    .filter((f) => f.answer && !isNegatedCalibrationAnswer(f.answer)));
  if (!cleanFacts.length) return suggestions;

  const out: ResumeSuggestion[] = suggestions.map((s) => ({ ...s, evidenceFacts: s.evidenceFacts ? dedupeFacts([...s.evidenceFacts]) : undefined }));

  const experienceBullets = experience.flatMap((exp, jobIndex) =>
    (exp.description || "").split(/\r?\n/).map((l) => l.replace(/^[-*•]\s*/, "").trim()).filter(Boolean)
      .map((bullet, bulletIndex) => ({ exp, jobIndex, bullet, bulletIndex }))
  );

  const usedTargets = new Set<string>();
  for (const fact of cleanFacts) {
    const visible = factAlreadyVisible(fact, out);
    if (visible) {
      visible.evidenceFacts = dedupeFacts([...(visible.evidenceFacts || []), fact]);
      continue;
    }
    const ranked = out
      .map((s, idx) => ({
        s, idx,
        score: factRelevance(fact, `${s.section} ${s.originalText} ${s.suggestedText}`) - (usedTargets.has(s.id) ? 5 : 0),
        recency: s.jobIndex ?? 9,
      }))
      .sort((a, b) => b.score - a.score || a.recency - b.recency || a.idx - b.idx);
    const bestSuggestion = ranked[0];
    const rankedBullets = experienceBullets
      .map((b) => ({ ...b, score: factRelevance(fact, `${b.exp.company || ""} ${b.exp.title || ""} ${b.bullet}`) }))
      .sort((a, b) => b.score - a.score || a.jobIndex - b.jobIndex || a.bulletIndex - b.bulletIndex);
    const bestBullet = rankedBullets[0];

    // Prefer anchoring on the truly relevant experience bullet when existing
    // suggestions are weak matches for this fact.
    if (bestBullet && bestBullet.score > 0 && (!bestSuggestion || bestSuggestion.score < bestBullet.score)) {
      const already = out.find((s) => s.originalText.trim() === bestBullet.bullet.trim());
      const target = already ?? {
        id: `sug-evidence-${bestBullet.jobIndex}-${bestBullet.bulletIndex}`,
        section: bestBullet.exp.company ? `${bestBullet.exp.company} – ${bestBullet.exp.title || "Role"}` : "Experience",
        originalText: bestBullet.bullet,
        suggestedText: bestBullet.bullet.replace(/\.$/, ""),
        reason: "",
        keywords: [],
        status: "accepted" as const,
        jobIndex: bestBullet.jobIndex,
        bulletIndex: bestBullet.bulletIndex,
      };
      if (!already) out.push(target);
      target.suggestedText = integrateFactClause(target.suggestedText, fact.answer);
      target.evidenceFacts = dedupeFacts([...(target.evidenceFacts || []), fact]);
      usedTargets.add(target.id);
      continue;
    }
    if (!bestSuggestion) continue;
    const target = bestSuggestion.s;
    target.suggestedText = integrateFactClause(target.suggestedText, fact.answer);
    target.evidenceFacts = dedupeFacts([...(target.evidenceFacts || []), fact]);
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
