/**
 * Guided elicitation ("A few things your resume didn't say").
 *
 * Ask 3 targeted plain-English questions that surface TRUE specifics the candidate
 * already knows but didn't write down (scale, outcomes, size). The answers are
 * user-supplied facts and are the ONLY place new numbers may come from.
 *
 * Anti-fabrication contract (PRODUCT-DIRECTION.md §3.2c):
 *  - The USER is the source of every number. We never invent, round, scale up
 *    or "improve" a figure they gave.
 *  - We never paraphrase an answer into a stronger claim than the user made.
 *  - A skipped question leaves the pipeline behaving exactly as before.
 */
import type { ElicitationFact, ElicitationQuestion } from "@/app/types/elicitation";
import {
  ELICITATION_MAX_QUESTIONS,
  ELICITATION_MIN_QUESTIONS,
} from "@/app/types/elicitation";

/** Vocabulary that must never leak into a question shown to a non-technical user. */
const FORBIDDEN_TERMS = [
  "token",
  "temperature",
  "prompt",
  "parsed",
  "parse",
  "model",
  "embedding",
  "vector",
  "ats score",
  "json",
];

const MAX_QUESTION_LENGTH = 180;
const MAX_FACT_LENGTH = 400;

/**
 * Neutralize an untrusted string before it reaches a prompt governing block.
 * Collapses whitespace and strips quote/backtick/backslash characters that could
 * break out of the surrounding slot. Weakening-only: it can never strengthen a
 * user's claim. Returns "" for non-strings/whitespace so callers treat it as absent.
 */
export function sanitizeElicitationValue(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  const collapsed = value.replace(/\s+/g, " ").replace(/["'`\\]/g, "").trim();
  if (!collapsed) return "";
  return collapsed.length > maxLength ? collapsed.slice(0, maxLength).trim() : collapsed;
}

/** Remove leading numbering/bullets ("1. ", "- ", "• ") a model may add. */
function stripListMarker(question: string): string {
  return question.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim();
}

/**
 * Line-based rescue for models that ignore the "Output ONLY a JSON array" instruction and
 * reply with a numbered/bulleted list of questions in prose. Keeps only lines that read as
 * a question to a person, so ordinary prose in the reply is not mistaken for one.
 */
function extractLineQuestions(rawText: string): string[] {
  const out: string[] = [];
  for (const rawLine of rawText.split(/\r?\n/)) {
    const line = stripListMarker(rawLine).replace(/^["'`]|["'`]$/g, "").trim();
    if (line.length < 15 || line.length > MAX_QUESTION_LENGTH) continue;
    const looksLikeQuestion =
      line.endsWith("?") ||
      /^(what|how|which|who|when|where|why|can you|could you|did you|do you|describe|tell me|roughly|think of)\b/i.test(
        line
      );
    if (!looksLikeQuestion) continue;
    out.push(line);
    if (out.length >= ELICITATION_MAX_QUESTIONS) break;
  }
  return out;
}

function isPlainEnglish(question: string): boolean {
  const lower = question.toLowerCase();
  return !FORBIDDEN_TERMS.some((term) => lower.includes(term));
}

/**
 * Prompt asking the model to write exactly 3 targeted, plain-English questions about
 * specifics the resume is missing relative to this job. The model writes
 * QUESTIONS only — never numbers, never answers.
 */
export function buildElicitationQuestionPrompt(
  resume: string,
  jobDescription: string,
  jobTitle?: string
): string {
  const roleLine = jobTitle?.trim() ? `Target role: ${jobTitle.trim()}\n` : "";
  return `You are a warm, plain-spoken resume coach. Read the candidate's resume and the job posting, then write exactly 3 short questions that ask the candidate for TRUE SPECIFICS their resume left out — the kind of concrete detail (scale, results, size, outcomes) that makes a resume land.

${roleLine}STRICT RULES:
- Write QUESTIONS ONLY. Never write example numbers, never suggest a value, never answer the question.
- Plain English a non-technical person can answer on the spot. No jargon at all. Never use these words: token, model, prompt, temperature, parsed, ATS, JSON.
- Target THIS resume and THIS job: reference the candidate's actual work and the things this job cares about.
- Ask about things a person already knows but may not have written down, e.g. how many people something affected, what changed for the business, how big or long something was, how many of something there were.
- Each question must be answerable with a sentence or a number the candidate supplies.
- If you cannot find anything specific, ask a general but still concrete question about their most relevant work.

Resume:
"""
${resume.slice(0, 6000)}
"""

Job posting:
"""
${jobDescription.slice(0, 3000)}
"""

Output ONLY a JSON array of 3 to 5 strings, e.g. ["Question one?", "Question two?"]. No other text.`;
}

function bigrams(s: string): Set<string> {
  const clean = s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const out = new Set<string>();
  for (let i = 0; i < clean.length - 1; i++) {
    out.add(clean.slice(i, i + 2));
  }
  return out;
}

function diceSimilarity(a: string, b: string): number {
  const ba = bigrams(a);
  const bb = bigrams(b);
  if (ba.size === 0 || bb.size === 0) return 0;
  let overlap = 0;
  for (const g of ba) if (bb.has(g)) overlap += 1;
  return (2 * overlap) / (ba.size + bb.size);
}

function toTitleCaseEntity(s: string): string {
  return s
    .split(/\s+/)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1).toLowerCase()))
    .join(" ");
}

/**
 * Prevents entity hallucination in generated elicitation questions (ART-130):
 * if a question invents a multi-word proper noun (e.g. "Brighthouse Retail" when the resume
 * says "BRIGHTHOME RETAIL"), snap to the closest verbatim entity from the resume/JD or strip it.
 */
export function sanitizeElicitationEntities(
  question: string,
  sourceResume: string,
  jobDescription: string
): string {
  const combinedSource = `${sourceResume || ""}\n${jobDescription || ""}`;
  const lowerCombined = combinedSource.toLowerCase();
  if (!lowerCombined.trim()) return question;

  // Collect candidate 2-4 word organization/product phrases from source (e.g. "BRIGHTHOME RETAIL", "Acme Corp")
  const sourceEntityMatches =
    combinedSource.match(/\b[A-Z][A-Za-z0-9&'.-]{1,}(?:[ \t]+[A-Z][A-Za-z0-9&'.-]{1,}){1,3}\b/g) || [];
  const sourceEntities = Array.from(new Set(sourceEntityMatches.map((e) => e.trim())));

  const IGNORE_LEAD_WORDS = new Set([
    "What", "How", "When", "Where", "Which", "Who", "Why", "Did", "Do", "Does",
    "Can", "Could", "Would", "Tell", "Think", "During", "Across", "Between", "Roughly",
  ]);

  return question.replace(
    /\b([A-Z][a-z]{2,}(?:[ \t]+(?:[A-Z][a-z]{2,}|[A-Z]{2,})){1,3})\b/g,
    (fullMatch) => {
      const words = fullMatch.split(/\s+/);
      if (IGNORE_LEAD_WORDS.has(words[0])) {
        const rest = words.slice(1).join(" ");
        if (!rest.includes(" ")) return fullMatch;
        if (lowerCombined.includes(rest.toLowerCase())) return fullMatch;
      }
      if (lowerCombined.includes(fullMatch.toLowerCase())) {
        return fullMatch;
      }
      let bestMatch: string | null = null;
      let bestScore = 0;
      for (const src of sourceEntities) {
        const sim = diceSimilarity(fullMatch, src);
        if (sim > bestScore) {
          bestScore = sim;
          bestMatch = src;
        }
      }
      if (bestMatch && bestScore >= 0.58) {
        return bestMatch === bestMatch.toUpperCase() ? toTitleCaseEntity(bestMatch) : bestMatch;
      }
      return "that role";
    }
  );
}

/**
 * Parse a model response into 3 clean, jargon-free questions.
 * Returns [] when the model produced nothing usable, so the caller can fall back to the
 * generic questions AND label them as such — padding here used to make a silent model
 * miss indistinguishable from a real generation (the route labelled both "generated").
 */
export function parseElicitationQuestions(
  rawText: string,
  context?: { resume?: string; jobDescription?: string }
): ElicitationQuestion[] {
  const candidates: string[] = [];

  try {
    const match = rawText.match(/\[[\s\S]*\]/);
    if (match) {
      const parsed = JSON.parse(match[0]);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const q =
            typeof item === "string"
              ? item
              : item && typeof item === "object" && typeof (item as { question?: unknown }).question === "string"
              ? (item as { question: string }).question
              : "";
          const cleaned = sanitizeElicitationValue(stripListMarker(q), MAX_QUESTION_LENGTH);
          if (cleaned) candidates.push(cleaned);
        }
      }
    }
  } catch {
    // ignore — fall through to line-based parsing / fallback
  }

  // The model does not always honour "Output ONLY a JSON array" — it may reply with a
  // numbered or bulleted list of questions in prose.
  if (candidates.length === 0) {
    candidates.push(...extractLineQuestions(rawText));
  }

  const unique: string[] = [];
  for (const rawQ of candidates) {
    const q = context?.resume
      ? sanitizeElicitationEntities(rawQ, context.resume, context.jobDescription || "")
      : rawQ;
    if (!isPlainEnglish(q)) continue;
    if (unique.some((existing) => existing.toLowerCase() === q.toLowerCase())) continue;
    unique.push(q);
    if (unique.length >= ELICITATION_MAX_QUESTIONS) break;
  }

  // Nothing usable from the model -> hand the caller an empty list so it can supply the
  // honest fallback and label it accordingly. Padding here is what made a silent model
  // miss indistinguishable from a real generation.
  if (unique.length === 0) return [];

  const padded = [...unique];
  if (padded.length < ELICITATION_MIN_QUESTIONS) {
    for (const fallback of fallbackElicitationQuestions(context)) {
      if (padded.length >= ELICITATION_MIN_QUESTIONS) break;
      if (padded.some((existing) => existing.toLowerCase() === fallback.question.toLowerCase())) continue;
      padded.push(fallback.question);
    }
  }

  return padded
    .slice(0, ELICITATION_MAX_QUESTIONS)
    .map((question, index) => ({ id: `q${index + 1}`, question }));
}

/**
 * Fallback questions when the model is unavailable. Grounded in THIS resume
 * and job when context is supplied: they name the candidate's actual recent
 * role/company and a real bullet, and the job's own requirement language —
 * never generic filler. Without context they stay generic and safe.
 */
export function fallbackElicitationQuestions(context?: {
  resume?: string;
  jobDescription?: string;
  jobTitle?: string;
}): ElicitationQuestion[] {
  const resume = context?.resume || "";
  const jd = context?.jobDescription || "";
  if (resume.trim().length < 50) {
    return [
      { id: "q1", question: "Think of the work you're most proud of in this area — roughly how many people or customers did it affect?" },
      { id: "q2", question: "What changed for the business because of that work? (for example: fewer support calls, faster turnaround, more sales)" },
      { id: "q3", question: "How big was that project — how long did it take, or how many people were involved?" },
    ];
  }
  const lines = resume.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const bullets = lines.filter((l) => /^[-*•]/.test(l)).map((l) => l.replace(/^[-*•]\s*/, ""));
  const firstBullet = bullets.find((b) => b.length >= 25) || bullets[0] || "";
  const bulletSnippet = firstBullet ? firstBullet.replace(/\.$/, "").slice(0, 90) : "";
  // Most recent role header: first non-bullet line containing a date range or |
  const roleLine = lines.find((l) => !/^[-*•#]/.test(l) && (/\b(19|20)\d{2}\b/.test(l) || l.includes("|")) && l.length < 120) || "";
  const roleName = roleLine.split(/[|–—-]/).map((s) => s.trim()).filter(Boolean)[0] || "";
  const hasNumbers = /\d/.test(bullets.join(" "));
  // A requirement phrase from the JD that the resume does not already claim.
  const jdPhrases = jd.split(/[\n.;]/).map((s) => s.replace(/^[-*•]\s*/, "").trim())
    .filter((s) => s.length >= 25 && s.length <= 110 && !/^(about|we are|join|the company)/i.test(s));
  const missingPhrase = jdPhrases.find((s) => {
    const words = s.toLowerCase().match(/[a-z]{5,}/g) || [];
    return words.length >= 3 && words.filter((w) => resume.toLowerCase().includes(w)).length / words.length < 0.5;
  }) || jdPhrases[0] || "";
  const jobName = (context?.jobTitle || "").trim();

  const questions: string[] = [];
  if (bulletSnippet) {
    questions.push(`You mention "${bulletSnippet}" — roughly how many people, customers, or requests did that cover, and over what period?`);
  }
  if (missingPhrase) {
    questions.push(`This job asks for: "${missingPhrase.replace(/\.$/, "")}". What is the closest real example from your work${roleName ? ` at ${roleName}` : ""}, even if it was smaller in scale?`);
  }
  questions.push(hasNumbers
    ? `What changed because of that work${roleName ? ` at ${roleName}` : ""} — for example faster turnaround, fewer errors, or happier customers? Any before-and-after numbers you remember?`
    : `Your resume does not give many numbers yet. For your strongest result${roleName ? ` at ${roleName}` : ""}, what was the scale — team size, volume, time saved, or money involved?`);
  if (questions.length < 3) {
    questions.push(jobName
      ? `For a ${jobName} role, what is one result you are most proud of that is not already on your resume?`
      : "What is one result you are most proud of that is not already on your resume?");
  }
  return questions.slice(0, 3).map((question, index) => ({ id: `q${index + 1}`, question: sanitizeElicitationValue(question, MAX_QUESTION_LENGTH) }));
}

/**
 * Build the governing prompt block carrying the candidate's OWN words.
 *
 * Hard rules are stated so the writer can only USE these facts, never inflate
 * them. Where a fact does not fit a bullet, it is omitted — never replaced with
 * an invented number. If the block is empty (everything skipped), this returns
 * "" so the prompt is byte-identical to today's output.
 */
export function buildUserSuppliedFactsBlock(facts?: ElicitationFact[]): string {
  if (!facts || facts.length === 0) return "";

  const lines: string[] = [];
  for (const fact of facts) {
    const question = sanitizeElicitationValue(fact?.question, MAX_QUESTION_LENGTH);
    const answer = sanitizeElicitationValue(fact?.answer, MAX_FACT_LENGTH);
    if (!answer || /^(no|nope|never|none|not really|n\/a)\b/i.test(answer) || /\b(never (used|did|have)|have not|haven't|did not|didn't|no experience)\b/i.test(answer)) continue;
    lines.push(question ? `- Asked: "${question}"\n  Candidate answered: "${answer}"` : `- Candidate supplied: "${answer}"`);
  }
  if (lines.length === 0) return "";

  return `CANDIDATE-SUPPLIED FACTS (TRUE — these came directly from the candidate, in their own words):
${lines.join("\n")}

FACT-HANDLING RULES (absolute):
- These facts are TRUE and MAY be used to make a bullet or the summary concrete where one of them naturally applies. This is the ONLY source of any new number or scope beyond the original resume text.
- USE THE CANDIDATE'S OWN WORDS for every number and every unit of scale. NEVER round, add "+", scale up, change units, or replace their wording with words like "dozens", "many", or "numerous".
  * If they said "maybe 20 people", write "maybe 20 people" or "roughly 20 people" at most — NEVER "20+ users" or "dozens of users".
  * If they gave no number, do NOT supply one.
- NEVER invent, estimate, or infer a number, percentage, headcount, budget, volume or outcome that is not present in the facts above or the original text.
- Use a fact ONLY where it fits the bullet it belongs to. If a fact does not fit, IGNORE it — do not force it, and do not substitute an invented figure.
- Never combine facts to imply a larger claim than the candidate made.`;
}

export const ELICITATION_STORAGE_KEY = "airesumetailor_elicitation_history";

/** Normalize question string for consistent storage lookup across minor phrasing variants */
export function normalizeElicitationKey(question: string): string {
  return question
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

/** Get all previously saved answers from localStorage */
export function getSavedElicitationAnswers(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(ELICITATION_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

/** Save or update elicitation answers in localStorage */
export function saveElicitationAnswers(
  items: Array<{ question: string; answer: string }> | Record<string, string>
): void {
  if (typeof window === "undefined") return;
  try {
    const existing = getSavedElicitationAnswers();
    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item.question || !item.answer?.trim()) continue;
        const key = normalizeElicitationKey(item.question);
        existing[key] = item.answer.trim();
      }
    } else {
      for (const [q, a] of Object.entries(items)) {
        if (!q || !a?.trim()) continue;
        const key = normalizeElicitationKey(q);
        existing[key] = a.trim();
      }
    }
    localStorage.setItem(ELICITATION_STORAGE_KEY, JSON.stringify(existing));
  } catch {
    // quota exceeded or private mode, gracefully ignore
  }
}

