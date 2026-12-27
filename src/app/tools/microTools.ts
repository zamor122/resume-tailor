/**
 * Micro-tools (ART-153–157): deterministic, client-side, zero inference.
 *
 * Every function here is pure: same input → same output, no network, no
 * model calls, no randomness. Inputs are hard-capped before analysis and
 * resume/job content is never included in share URLs or analytics payloads
 * (only the tool id and a coarse score band leave the page).
 */
import {
  computeKeywordPanel,
  normalizeKeywordTerm,
  SCORE_FILLER_STOPLIST,
} from "@/app/utils/deterministicScorer";

export const MICRO_TOOL_IDS = [
  "bullet-xray",
  "keyword-gap",
  "job-post-decoder",
  "lie-detector",
] as const;
export type MicroToolId = (typeof MICRO_TOOL_IDS)[number];

export const MICRO_TOOLS: Record<
  MicroToolId,
  { name: string; tagline: string; path: string }
> = {
  "bullet-xray": {
    name: "Bullet X-Ray",
    tagline: "Paste one resume bullet. Get an instant score and one fix per miss.",
    path: "/tools/bullet-xray",
  },
  "keyword-gap": {
    name: "Keyword Gap",
    tagline: "Paste your resume and a job post. See matched vs. missing keywords.",
    path: "/tools/keyword-gap",
  },
  "job-post-decoder": {
    name: "Job Post Decoder",
    tagline: "Paste a job description. Get must-haves, nice-to-haves, and red flags in plain English.",
    path: "/tools/job-post-decoder",
  },
  "lie-detector": {
    name: "Lie Detector",
    tagline: "Paste a keyword-stuffed resume. Watch the score refuse to inflate — with a receipt.",
    path: "/tools/lie-detector",
  },
};

/** Hard input caps (chars). Anything longer is truncated before analysis. */
export const INPUT_CAPS = {
  bullet: 600,
  resume: 20_000,
  jobPost: 20_000,
} as const;

export function capInput(
  text: string,
  cap: number
): { text: string; truncated: boolean } {
  const raw = text ?? "";
  if (raw.length <= cap) return { text: raw, truncated: false };
  return { text: raw.slice(0, cap), truncated: true };
}

const clampScore = (n: number) => Math.max(0, Math.min(100, Math.round(n)));

/* ------------------------------------------------------------------ */
/* ART-153 Bullet X-Ray                                                */
/* ------------------------------------------------------------------ */

const STRONG_VERBS = new Set([
  "accelerated", "achieved", "architected", "automated", "built", "cut",
  "delivered", "designed", "developed", "drove", "eliminated", "engineered",
  "expanded", "generated", "grew", "implemented", "improved", "increased",
  "launched", "led", "managed", "mentored", "migrated", "negotiated",
  "optimized", "owned", "reduced", "refactored", "resolved", "saved",
  "scaled", "shipped", "spearheaded", "streamlined", "trained", "won",
]);

const WEAK_PHRASES = [
  "responsible for", "helped with", "helped to", "worked on", "assisted with",
  "various", "duties included", "tasked with", "in charge of", "participated in",
];

const OUTCOME_WORDS = [
  "resulting", "reducing", "increasing", "saving", "improving", "cutting",
  "growing", "boosting", "decreasing", "eliminating", "accelerating",
  "revenue", "retention", "conversion", "uptime", "accuracy", "satisfaction",
];

export interface BulletCheck {
  id: string;
  label: string;
  pass: boolean;
  points: number;
  maxPoints: number;
  /** One concrete fix, present only when the check fails. */
  fix?: string;
}

export interface BulletXrayResult {
  score: number;
  grade: string;
  checks: BulletCheck[];
  wordCount: number;
  truncated: boolean;
}

export function analyzeBullet(input: string): BulletXrayResult {
  const { text, truncated } = capInput(input, INPUT_CAPS.bullet);
  const bullet = text.trim().replace(/^[•\-*·\s]+/, "");
  const lower = bullet.toLowerCase();
  const words = bullet.split(/\s+/).filter(Boolean);
  const firstWord = (words[0] ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const hasMetric = /(\d+(?:\.\d+)?\s?%|\$\s?\d|\d+\s?(?:x|k|m|hours?|days?|users?|customers?|clients?|people|team|reports?)\b|\b\d{2,}\b)/i.test(bullet);
  const weakHit = WEAK_PHRASES.find((p) => lower.includes(p));
  const hasOutcome = OUTCOME_WORDS.some((w) => lower.includes(w));
  const hasPronoun = /\b(i|my|we|our)\b/i.test(bullet);
  const hasSpecific =
    /\b[A-Z][a-z]+(?:\.[a-z]+)?\b/.test(bullet.slice(words[0]?.length ?? 0)) ||
    /\b[A-Z]{2,}\b/.test(bullet) ||
    /\b(?:sql|python|excel|salesforce|aws|react|typescript|javascript|kubernetes|docker|tableau|zendesk|hubspot|sap|epic|hipaa)\b/i.test(bullet);
  const lengthOk = words.length >= 10 && words.length <= 32;

  const checks: BulletCheck[] = [
    {
      id: "strong-verb",
      label: "Starts with a strong action verb",
      pass: STRONG_VERBS.has(firstWord),
      points: STRONG_VERBS.has(firstWord) ? 25 : 0,
      maxPoints: 25,
      fix: STRONG_VERBS.has(firstWord)
        ? undefined
        : `Open with a verb that owns the result — "Led", "Cut", "Shipped", "Grew" — not "${words[0] ?? "…"}".`,
    },
    {
      id: "quantified",
      label: "Quantified result (number, %, or $)",
      pass: hasMetric,
      points: hasMetric ? 30 : 0,
      maxPoints: 30,
      fix: hasMetric
        ? undefined
        : "Add one true number: %, $, time saved, people, or volume. No number = no proof.",
    },
    {
      id: "outcome",
      label: "Names the outcome, not just the task",
      pass: hasOutcome,
      points: hasOutcome ? 20 : 0,
      maxPoints: 20,
      fix: hasOutcome
        ? undefined
        : "End with what changed because of you — “…reducing churn”, “…saving 6 hours/week”.",
    },
    {
      id: "specific",
      label: "Specific tool, system, or domain named",
      pass: hasSpecific,
      points: hasSpecific ? 15 : 0,
      maxPoints: 15,
      fix: hasSpecific
        ? undefined
        : "Name the actual tool/system/domain (SQL, Salesforce, HIPAA…) so it matches real searches.",
    },
    {
      id: "clean",
      label: "No weak filler or first-person pronouns",
      pass: !weakHit && !hasPronoun,
      points: !weakHit && !hasPronoun ? 5 : 0,
      maxPoints: 5,
      fix:
        !weakHit && !hasPronoun
          ? undefined
          : weakHit
            ? `Cut "${weakHit}" — it describes attendance, not impact.`
            : "Drop I/my/we — bullets are implied first person.",
    },
    {
      id: "length",
      label: "Readable length (10–32 words)",
      pass: lengthOk,
      points: lengthOk ? 5 : 0,
      maxPoints: 5,
      fix: lengthOk
        ? undefined
        : words.length < 10
          ? "Too thin — add scope (team size, volume, timeframe)."
          : "Too long — split it or cut to one result per bullet.",
    },
  ];

  const score = clampScore(checks.reduce((sum, c) => sum + c.points, 0));
  const grade =
    score >= 85 ? "Interview-grade" :
    score >= 65 ? "Strong, one fix away" :
    score >= 40 ? "Needs work" : "Rebuild it";
  return { score, grade, checks, wordCount: words.length, truncated };
}

/* ------------------------------------------------------------------ */
/* ART-154 Keyword Gap                                                 */
/* ------------------------------------------------------------------ */

export interface KeywordGapResult {
  matchPercent: number;
  matched: string[];
  missing: string[];
  totalKeywords: number;
  truncated: boolean;
  /** Honesty guardrail shown with every missing keyword. */
  honestyNote: string;
}

export function analyzeKeywordGap(
  resumeInput: string,
  jobPostInput: string
): KeywordGapResult {
  const resume = capInput(resumeInput, INPUT_CAPS.resume);
  const job = capInput(jobPostInput, INPUT_CAPS.jobPost);
  const panel = computeKeywordPanel(resume.text, job.text);
  return {
    matchPercent: panel.matchPercent,
    matched: panel.foundInResume,
    missing: panel.missingKeywords,
    totalKeywords: panel.totalKeywords,
    truncated: resume.truncated || job.truncated,
    honestyNote:
      "Only add a missing keyword if it is true of your work. Stuffing terms you cannot defend in an interview is exactly what the Lie Detector catches.",
  };
}

/* ------------------------------------------------------------------ */
/* ART-155 Job Post Decoder                                            */
/* ------------------------------------------------------------------ */

const RED_FLAG_LEXICON: Array<{ pattern: RegExp; flag: string; plain: string }> = [
  { pattern: /wear (many|multiple) hats/i, flag: "“Wear many hats”", plain: "One salary, several jobs. Ask which role you are actually hired for." },
  { pattern: /fast[- ]paced/i, flag: "“Fast-paced environment”", plain: "Often means understaffed. Ask about team size and turnover." },
  { pattern: /\b(rockstar|ninja|guru|wizard)\b/i, flag: "“Rockstar / ninja”", plain: "Culture-speak instead of a real job spec. Ask for concrete success criteria." },
  { pattern: /work hard,? play hard/i, flag: "“Work hard, play hard”", plain: "Long hours are normalized. Ask about actual weekly hours." },
  { pattern: /like a family|we'?re a family/i, flag: "“We’re like a family”", plain: "Boundaries may be fuzzy. Ask about PTO usage and on-call." },
  { pattern: /unlimited pto/i, flag: "“Unlimited PTO”", plain: "No accrued payout and often less time taken. Ask the team average days used." },
  { pattern: /competitive (salary|pay|compensation)/i, flag: "“Competitive salary” (no range)", plain: "No number usually means below market. Ask for the band before investing hours." },
  { pattern: /urgent(ly)? (hiring|need)|immediate start/i, flag: "“Urgent hire”", plain: "Someone left or a deadline is burning. Ask why the seat is empty." },
  { pattern: /self[- ]starter/i, flag: "“Self-starter”", plain: "Little onboarding or management. Fine if true for you — confirm support exists." },
  { pattern: /other duties as assigned/i, flag: "“Other duties as assigned”", plain: "Scope can expand without pay change. Ask how often that happens." },
];

const MUST_HINT = /\b(must|required|requirement|minimum|at least|essential|proven|demonstrated)\b/i;
const NICE_HINT = /\b(preferred|nice to have|bonus|plus|ideally|a plus)\b/i;
// Anchored: a heading is the whole line (optional colon), so a requirement
// sentence like "Must have SQL and Excel" is never mistaken for a header.
const SECTION_MUST = /^(requirements|qualifications|must[- ]haves?|what you('| wi)ll need|who you are|required skills)\s*:?$/i;
const SECTION_NICE = /^(nice[- ]to[- ]haves?|preferred( qualifications)?|bonus points|pluses)\s*:?$/i;
const SECTION_OTHER = /^(responsibilities|about (us|the role|the company)|benefits|perks|what we offer|how to apply|the role)\s*:?$/i;

export interface JobPostDecodeResult {
  mustHaves: string[];
  niceToHaves: string[];
  redFlags: Array<{ flag: string; plain: string }>;
  yearsRequired: number | null;
  salaryMentioned: boolean;
  truncated: boolean;
}

function cleanLine(line: string): string {
  // Strip bullet markers / list numbering, but never a leading quantity
  // ("5+ years of experience" must keep its 5).
  return line.replace(/^[•\-*·]\s*/, "").replace(/^\d{1,2}[.)]\s+/, "").trim();
}

export function decodeJobPost(input: string): JobPostDecodeResult {
  const { text, truncated } = capInput(input, INPUT_CAPS.jobPost);
  const lines = text
    .split(/\n+/)
    .map(cleanLine)
    .filter((l) => l.length >= 8 && l.length <= 220);

  let section: "must" | "nice" | "other" | null = null;
  const must: string[] = [];
  const nice: string[] = [];
  const seen = new Set<string>();

  for (const line of lines) {
    if (line.length <= 60 && SECTION_MUST.test(line)) { section = "must"; continue; }
    if (line.length <= 60 && SECTION_NICE.test(line)) { section = "nice"; continue; }
    if (line.length <= 60 && SECTION_OTHER.test(line)) { section = "other"; continue; }
    const key = line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (NICE_HINT.test(line) || section === "nice") {
      if (nice.length < 8) nice.push(line);
    } else if (MUST_HINT.test(line) || section === "must" || /\b\d+\+?\s*(years?|yrs?)\b/i.test(line)) {
      if (must.length < 10) must.push(line);
    }
  }

  const yearsMatch = text.match(/(\d{1,2})\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:experience|exp)/i);
  const yearsRequired = yearsMatch ? parseInt(yearsMatch[1], 10) : null;
  const salaryMentioned = /(\$\s?\d|salary range|compensation range|pay range|\b\d{2,3}k\b)/i.test(text);

  const redFlags = RED_FLAG_LEXICON.filter((r) => r.pattern.test(text)).map(
    ({ flag, plain }) => ({ flag, plain })
  );
  if (/entry[- ]level/i.test(text) && yearsRequired !== null && yearsRequired >= 3) {
    redFlags.push({
      flag: `“Entry level” but ${yearsRequired}+ years required`,
      plain: "Contradiction: entry-level pay expectations with mid-level demands. Clarify level and band.",
    });
  }
  if (!salaryMentioned) {
    redFlags.push({
      flag: "No salary or range anywhere",
      plain: "You cannot judge the offer. Ask for the band in the first call.",
    });
  }

  return { mustHaves: must, niceToHaves: nice, redFlags, yearsRequired, salaryMentioned, truncated };
}

/* ------------------------------------------------------------------ */
/* ART-156 Lie Detector                                                */
/* ------------------------------------------------------------------ */

const BUZZWORDS = [
  "synergy", "leverage", "paradigm", "disrupt", "world-class", "best-in-class",
  "results-driven", "detail-oriented", "team player", "go-getter", "thought leader",
  "cutting-edge", "dynamic", "proactive", "strategic thinker", "guru", "ninja",
];

export interface LieDetectorResult {
  /** Keyword match before honesty caps (0–100); null when no job post given. */
  rawMatchPercent: number | null;
  /** Score after stuffing caps — refuses to inflate. */
  honestScore: number;
  verdict: string;
  /** Receipt lines: every signal that capped the score, with counts. */
  receipt: string[];
  stuffedTerms: Array<{ term: string; count: number }>;
  truncated: boolean;
}

export function runLieDetector(
  resumeInput: string,
  jobPostInput = ""
): LieDetectorResult {
  const resume = capInput(resumeInput, INPUT_CAPS.resume);
  const job = capInput(jobPostInput, INPUT_CAPS.jobPost);
  const text = resume.text;
  const receipt: string[] = [];

  // Repeated-term density (non-stopwords appearing 7+ times).
  const tokens = normalizeKeywordTerm(text).split(/\s+/).filter(Boolean);
  const freq = new Map<string, number>();
  for (const tok of tokens) {
    // >=3 chars so stuffed acronyms (SQL, AWS) count; stopwords excluded.
    if (tok.length < 3 || SCORE_FILLER_STOPLIST.has(tok) || /^\d+$/.test(tok)) continue;
    freq.set(tok, (freq.get(tok) ?? 0) + 1);
  }
  const stuffedTerms = [...freq.entries()]
    .filter(([, count]) => count >= 7)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([term, count]) => ({ term, count }));
  for (const { term, count } of stuffedTerms) {
    receipt.push(`“${term}” appears ${count} times — repetition is not evidence.`);
  }

  // Keyword-list lines: comma-dense, verb-free lines.
  const listLines = text
    .split(/\n+/)
    .filter((l) => (l.match(/,/g) ?? []).length >= 6 && !/\b(led|built|managed|delivered|reduced|increased|shipped|designed)\b/i.test(l));
  if (listLines.length > 0) {
    receipt.push(
      `${listLines.length} comma-dense keyword-list line${listLines.length === 1 ? "" : "s"} with no action verb — a list is not experience.`
    );
  }

  // Buzzwords without numbers anywhere near them.
  const lower = text.toLowerCase();
  const buzzHits = BUZZWORDS.filter((b) => lower.includes(b));
  if (buzzHits.length >= 3) {
    receipt.push(`${buzzHits.length} buzzwords (${buzzHits.slice(0, 4).join(", ")}…) with no numbers attached.`);
  }

  // Superlatives with zero quantified results in the whole document.
  const metricCount = (text.match(/(\d+(?:\.\d+)?\s?%|\$\s?\d|\b\d{2,}\b)/g) ?? []).length;
  if (/\b(best|top|#1|number one|expert|world-class)\b/i.test(text) && metricCount === 0) {
    receipt.push("Superlatives (“best / expert / #1”) but zero quantified results in the document.");
  }

  const rawMatchPercent = job.text.trim()
    ? computeKeywordPanel(text, job.text).matchPercent
    : null;

  // Honesty cap: each signal class lowers the ceiling the score may reach.
  let cap = 100;
  cap -= Math.min(30, stuffedTerms.length * 10);
  cap -= Math.min(20, listLines.length * 10);
  cap -= buzzHits.length >= 3 ? 10 : 0;
  cap -= metricCount === 0 && text.trim().length > 200 ? 15 : 0;
  cap = Math.max(15, cap);

  const base = rawMatchPercent ?? Math.min(85, 40 + metricCount * 8);
  const honestScore = clampScore(Math.min(base, cap));
  if (rawMatchPercent !== null && rawMatchPercent > honestScore) {
    receipt.unshift(
      `Raw keyword match ${rawMatchPercent}% → honest score capped at ${honestScore}. Stuffing cannot buy points here.`
    );
  } else if (receipt.length === 0) {
    receipt.push("No stuffing signals found. Every claim still needs to survive an interview question.");
  }

  const verdict =
    receipt.length <= 1 && stuffedTerms.length === 0 && listLines.length === 0
      ? "Clean — nothing inflated"
      : honestScore >= 60
        ? "Mostly honest, some padding"
        : "Stuffed — score held down on purpose";

  return {
    rawMatchPercent,
    honestScore,
    verdict,
    receipt,
    stuffedTerms,
    truncated: resume.truncated || job.truncated,
  };
}

/* ------------------------------------------------------------------ */
/* ART-157 Embed + share layer                                         */
/* ------------------------------------------------------------------ */

/** Attribution/affiliate codes: short, URL-safe, never resume content. */
export function sanitizeAttributionCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  return cleaned.length >= 2 ? cleaned : null;
}

/** Co-brand display name for embeds: plain text only, length-capped. */
export function sanitizeBrandName(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[<>"'`]/g, "").trim().slice(0, 40);
  return cleaned.length >= 2 ? cleaned : null;
}

export function scoreBand(score: number): string {
  return score >= 85 ? "85-100" : score >= 65 ? "65-84" : score >= 40 ? "40-64" : "0-39";
}

/** CTA into the free audit, tagged by tool; preserves a valid ?ref= code. */
export function buildCtaHref(tool: MicroToolId, ref?: string | null): string {
  const params = new URLSearchParams({
    utm_source: "micro-tool",
    utm_medium: tool,
    utm_campaign: "art-153-157",
  });
  const code = sanitizeAttributionCode(ref);
  if (code) params.set("ref", code);
  return `/free-audit?${params.toString()}`;
}

/** Share URL carries only tool + score band + attribution — never content. */
export function buildShareUrl(
  tool: MicroToolId,
  score: number,
  ref?: string | null,
  origin = "https://airesumetailor.com"
): string {
  const params = new URLSearchParams({
    utm_source: "share-card",
    utm_medium: tool,
    band: scoreBand(score),
  });
  const code = sanitizeAttributionCode(ref);
  if (code) params.set("ref", code);
  return `${origin}${MICRO_TOOLS[tool].path}?${params.toString()}`;
}

export function buildShareText(tool: MicroToolId, score: number): string {
  const name = MICRO_TOOLS[tool].name;
  return `I scored ${clampScore(score)}/100 on the free ${name} from AI Resume Tailor — instant, no signup, and it refuses to inflate stuffed resumes.`;
}

/** Copy-paste iframe snippet for coaches/blogs (ART-157). */
export function buildEmbedSnippet(
  tool: MicroToolId,
  opts: { ref?: string | null; brand?: string | null; origin?: string } = {}
): string {
  const origin = opts.origin ?? "https://airesumetailor.com";
  const params = new URLSearchParams();
  const code = sanitizeAttributionCode(opts.ref);
  if (code) params.set("ref", code);
  const brand = sanitizeBrandName(opts.brand);
  if (brand) params.set("brand", brand);
  const qs = params.toString();
  const src = `${origin}/tools/embed/${tool}${qs ? `?${qs}` : ""}`;
  return `<iframe src="${src}" title="${MICRO_TOOLS[tool].name} by AI Resume Tailor" width="100%" height="560" style="border:0;max-width:720px" loading="lazy"></iframe>`;
}

export function isMicroToolId(value: string): value is MicroToolId {
  return (MICRO_TOOL_IDS as readonly string[]).includes(value);
}
