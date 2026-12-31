import type { ResumeSuggestion } from "@/app/types/humanize";
import {
  enforceCandidateHonestyGate,
  enforceFullResumeHonestyGuard,
  type SourceFactSet,
} from "@/app/utils/honestyGrounding";

export const RUBRIC_VERSION = "2026-12-30.v6";
export const RUBRIC_CHANGELOG = [
  "2026-12-30.v6: Concrete-evidence credit counts quantified scope in substantive bullets (12 stores, 300 tickets weekly, 3 days to 1 day), not only %, $, and N+; distinct quantified facts capped, dates/years excluded, so evidence-interview answers move the score honestly instead of 56->56.",
  "2026-12-26.v5: Bare keyword lists (comma list, split short lines, verb-prefixed dense list) earn only partial list credit (0.35) instead of full credit when unrelated action bullets exist; unheaded dense lists flag stuffing (ART-129). Skills-header lists keep partial credit without a stuffing flag.",
  "2026-12-17.v4: Contextual keyword-evidence weighting + keyword-stuffing detection (ART-129), English -e/-ed/-ing verb stem normalization, and expanded Spanish possessive stoplist (ART-088).",
  "2026-12-17.v3: Unicode-preserving tokenization for Spanish accents, expanded English/Spanish filler stoplists, clinical priority tokens, and removal of bare 'lead'->'leadership' overmatch.",
  "2026-12-17.v2: Expanded filler/function-word stoplist (requires/to/grow/drive/staff/capability), calibrated 100-pt band (removed +10 double-dip bonus), and enforced full-resume line honesty guard.",
  "2026-12-17.v1: Deterministic rubric scoring (45 keyword alignment / 20 concrete impact / 20 role & section fit / 15 ATS cleanliness), filler-word stoplist, synonym normalization, floor guarantee & honesty gate.",
];

export const SCORE_FILLER_STOPLIST = new Set<string>([
  "ability", "able", "about", "above", "accelerate", "accelerating", "across", "all", "also", "an", "and", "another", "any", "are",
  "as", "at", "available", "based", "be", "been", "best", "between", "book", "both", "build", "building", "business", "by",
  "can", "candidate", "candidates", "capability", "capabilities", "company", "core", "cost", "daily", "demonstrated", "desired",
  "diverse", "do", "drive", "driven", "driving", "duties", "dynamic", "effective", "efficient", "employer", "ensure", "ensuring",
  "environment", "equal", "etc", "every", "excellent", "expected", "experience", "experienced", "fast",
  "for", "from", "full", "good", "great", "grow", "growing", "growth", "have", "help", "high", "hiring",
  "ideal", "if", "impact", "in", "include", "includes", "including", "individual", "industry", "interpersonal", "into", "is", "it",
  "job", "join", "key", "knowledge", "large", "level", "like", "looking", "maintain",
  "make", "manage", "managing", "minimum", "monitor", "monitoring", "more", "most", "multiple", "must", "need", "needed", "needs", "new", "no", "not",
  "of", "on", "opportunity", "or", "other", "our", "out", "over", "own", "part", "paced", "passion",
  "people", "perform", "plus", "position", "posted", "posting", "preferred", "prior", "provide", "provides",
  "responsibilities", "responsibility", "specialist",
  "proven", "qualified", "qualifications", "quality", "range", "reduce", "reduced", "reducing", "related", "relevant",
  "require", "required", "requirements", "requires", "requiring", "results", "role", "salary", "seeking",
  "several", "should", "similar", "skill", "skills", "so", "some", "staff", "strong", "success",
  "successful", "such", "support", "supporting", "team", "teams", "that", "the", "their", "them",
  "this", "those", "through", "time", "to", "tools", "under", "up", "us", "use", "used", "using", "various", "verbal", "very",
  "want", "we", "well", "what", "when", "where", "which", "while", "who", "will", "with",
  "within", "work", "worked", "working", "works", "written", "year", "years", "you", "your",
  // Spanish function words & job-posting filler verbs/nouns (ART-088)
  "de", "del", "la", "el", "los", "las", "un", "una", "unos", "unas", "en", "con", "por", "para", "sin", "sobre",
  "entre", "hacia", "desde", "hasta", "que", "como", "más", "mas", "menos", "este", "esta", "estos", "estas",
  "su", "sus", "nos", "al", "lo", "se", "buscamos", "requisito", "requisitos", "empresa", "experiencia", "trabajo",
  "equipo", "cliente", "clientes", "puesto", "cargo", "área", "area", "año", "años", "ano", "anos", "buen",
  "buena", "alta", "alto", "nivel", "uso", "manejo", "conocimiento", "conocimientos", "capacidad", "habilidades",
  "funciones", "responsabilidades", "disponibilidad", "jornada", "tiempo", "completo", "oferta", "salario", "perfil",
  "nuestra", "nuestro", "nuestras", "nuestros", "también", "tambien", "además", "ademas", "todos", "todas", "cada",
]);

const SYNONYM_EQUIVALENCE: Record<string, string[]> = {
  "node.js": ["nodejs", "node js"],
  "react.js": ["reactjs", "react js", "react"],
  "next.js": ["nextjs", "next js"],
  "typescript": ["ts"],
  "javascript": ["js", "ecmascript"],
  "postgresql": ["postgres", "psql"],
  "ci/cd": ["cicd", "ci cd", "continuous integration"],
  "kubernetes": ["k8s"],
  "amazon web services": ["aws"],
  "google cloud": ["gcp"],
  "customer service": ["client service", "customer support", "client support"],
  "project management": ["program management", "project coordination"],
  "data analysis": ["data analytics", "analytics"],
  "patient care": ["bedside care", "direct patient care"],
  "inventory management": ["inventory control", "stock management"],
  "team leadership": ["leadership"],
  "classroom management": ["behavior management", "instructional leadership"],
  "engineering": ["software engineering", "systems engineering"],
  "reliability": ["reliable", "sla adherence", "uptime"],
};

export function normalizeKeywordTerm(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[^\p{L}\p{N}.+/#\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function termAppearsInText(term: string, normalizedText: string): boolean {
  const normTerm = normalizeKeywordTerm(term);
  if (!normTerm) return false;

  const variants = new Set<string>([
    normTerm,
    normTerm.replace(/\./g, ""),
    normTerm.replace(/-/g, " "),
  ]);

  // Handle single-word English inflection around silent-e verbs & -ed/-ing forms
  // e.g. "supervise" <-> "supervised"/"supervising", "schedule" <-> "scheduled"/"scheduling"
  if (!normTerm.includes(" ") && normTerm.length >= 4) {
    if (normTerm.endsWith("e") && !normTerm.endsWith("ee")) {
      const stem = normTerm.slice(0, -1);
      variants.add(`${stem}ed`);
      variants.add(`${stem}ing`);
      variants.add(`${stem}es`);
      variants.add(`${stem}s`);
    } else if (normTerm.endsWith("ed") && normTerm.length >= 5) {
      variants.add(normTerm.slice(0, -2));
      variants.add(`${normTerm.slice(0, -2)}e`);
      variants.add(`${normTerm.slice(0, -2)}ing`);
    } else if (normTerm.endsWith("ing") && normTerm.length >= 6) {
      variants.add(normTerm.slice(0, -3));
      variants.add(`${normTerm.slice(0, -3)}e`);
      variants.add(`${normTerm.slice(0, -3)}ed`);
    }
  }

  for (const [canonical, aliases] of Object.entries(SYNONYM_EQUIVALENCE)) {
    if (normTerm === canonical || aliases.includes(normTerm)) {
      variants.add(canonical);
      aliases.forEach((a) => variants.add(a));
    }
  }

  const techTerms = new Set([...Object.keys(SYNONYM_EQUIVALENCE), ...Object.values(SYNONYM_EQUIVALENCE).flat()]);
  for (const v of variants) {
    if (!v) continue;
    const suffix = techTerms.has(v) || v.includes(".") ? "" : "(?:s|es|ed|ing)?";
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegex(v)}${suffix}(?![\\p{L}\\p{N}_])`,
      "iu"
    );
    if (pattern.test(normalizedText)) return true;
  }
  return false;
}

const KNOWN_MULTIWORD_PHRASES = [
  "react.js", "next.js", "node.js", "ci/cd", "rest api", "restful apis", "graphql",
  "project management", "product management", "data analysis", "machine learning",
  "distributed systems", "cloud architecture", "customer service", "patient care",
  "lesson planning", "curriculum design", "Classroom Management", "special education",
  "differentiated instruction", "student assessment",
  "inventory management", "supply chain", "loss prevention", "point of sale",
  "hipaa", "ehr", "electronic health records", "vital signs", "medication administration",
  "heparin", "insulin", "step-down", "ventilator", "telemetry", "icu", "bcls", "acls",
  "atención al cliente", "gestión de inventario", "análisis de datos",
  "sql", "python", "typescript", "javascript", "aws", "kubernetes", "docker", "terraform",
  "salesforce", "zendesk", "excel", "tableau", "agile", "scrum", "osha", "forklift",
];

/**
 * Deterministic keyword extraction & match panel computation (ART-042).
 * Eliminates filler stoplist words, deduplicates variants case-insensitively,
 * and never reports a term as "missing" if present verbatim or via normalized synonym.
 */
export function computeKeywordPanel(
  resumeText: string,
  jobDescription: string
): {
  foundInResume: string[];
  missingKeywords: string[];
  totalKeywords: number;
  matchedCount: number;
  matchPercent: number;
} {
  const normResume = normalizeKeywordTerm(resumeText || "");
  const jdClean = (jobDescription || "").trim();
  const normJd = normalizeKeywordTerm(jdClean);

  const candidates = new Map<string, string>(); // lowerKey -> display label

  // 1. Capture high-signal technical & domain multi-word phrases
  for (const phrase of KNOWN_MULTIWORD_PHRASES) {
    if (termAppearsInText(phrase, normJd)) {
      const k = normalizeKeywordTerm(phrase);
      if (!candidates.has(k)) {
        candidates.set(k, phrase);
      }
    }
  }

  // 2. Capture capitalized / acronym / hyphenated domain tokens in JD (Unicode-safe for Spanish & accents)
  const rawTokens = jdClean.match(/\p{L}[\p{L}\p{N}.+#/-]{1,28}/gu) || [];
  const freq = new Map<string, { display: string; count: number; isSpecial: boolean }>();

  for (const tok of rawTokens) {
    const clean = tok.replace(/[.,;:!?]+$/, "");
    const lower = clean.toLowerCase();
    if (lower.length < 2 || SCORE_FILLER_STOPLIST.has(lower)) continue;
    if (/^\d+$/.test(clean)) continue;
    const isSpecial =
      /^[A-Z0-9]{2,8}$/.test(clean) || /[A-Z][a-z]+[A-Z]|[.+#/]/.test(clean);
    const existing = freq.get(lower);
    if (existing) {
      existing.count += 1;
    } else {
      freq.set(lower, { display: clean, count: 1, isSpecial });
    }
  }

  const rankedTokens = Array.from(freq.entries())
    .filter(([, meta]) => meta.isSpecial || meta.count >= 2)
    .sort((a, b) => {
      if (a[1].isSpecial !== b[1].isSpecial) return a[1].isSpecial ? -1 : 1;
      return b[1].count - a[1].count;
    });

  for (const [lower, meta] of rankedTokens) {
    if (candidates.size >= 18) break;
    if (!candidates.has(lower)) {
      candidates.set(lower, meta.display);
    }
  }

  // 3. Ensure at least meaningful domain nouns when JD is short/plain
  if (candidates.size < 6) {
    for (const [lower, meta] of Array.from(freq.entries())) {
      if (candidates.size >= 12) break;
      if (!candidates.has(lower) && lower.length >= 4) {
        candidates.set(lower, meta.display);
      }
    }
  }

  // Drop single-word components of a multi-word candidate already in the panel
  // ("lesson" + "planning" alongside "lesson planning" double-counts one skill
  // and skews cross-profession calibration, ART-041/042).
  const multiwordParts = new Set<string>();
  for (const key of candidates.keys()) {
    if (key.includes(" ")) key.split(" ").forEach((part) => multiwordParts.add(part));
  }
  for (const key of Array.from(candidates.keys())) {
    if (!key.includes(" ") && multiwordParts.has(key)) candidates.delete(key);
  }

  const foundInResume: string[] = [];
  const missingKeywords: string[] = [];

  for (const [, display] of candidates.entries()) {
    if (termAppearsInText(display, normResume)) {
      foundInResume.push(display);
    } else {
      missingKeywords.push(display);
    }
  }

  const totalKeywords = foundInResume.length + missingKeywords.length;
  const matchPercent =
    totalKeywords > 0 ? Math.round((foundInResume.length / totalKeywords) * 100) : 0;

  return {
    foundInResume,
    missingKeywords,
    totalKeywords,
    matchedCount: foundInResume.length,
    matchPercent,
  };
}

export interface DeterministicScoreBreakdown {
  score: number;
  rubricVersion: string;
  keywordScore: number;
  evidenceScore: number;
  structureScore: number;
  cleanlinessScore: number;
  keywordStuffingDetected?: boolean;
  stuffedKeywordWarning?: string;
  keywordPanel: ReturnType<typeof computeKeywordPanel>;
}

const CONTEXT_ACTION_LINE_RE =
  /\b(led|built|developed|architected|managed|coordinated|reduced|increased|improved|taught|delivered|administered|resolved|trained|automated|streamlined|saved|operated|oversaw|supervised|scheduled|implemented|designed|launched|maintained|analyzed|prepared|conducted|drove|created|established|picked|packed|audited|monitored|processed|sorted|loaded|unloaded|verified|reconciled|optimized)\b/i;

function analyzeContextualKeywordGrounding(
  resume: string,
  foundKeywords: string[]
): {
  weightedMatchedCount: number;
  keywordStuffingDetected: boolean;
  stuffedKeywordWarning?: string;
  substantiveText: string;
} {
  const rawLines = resume
    .split(/\n+/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  // Classify every line. A keyword earns full credit only inside a genuine
  // action/metric bullet; a bare list (comma list, split short lines, or a
  // verb-prefixed dense keyword string) earns partial list credit even when
  // unrelated action bullets exist elsewhere (ART-129 v5).
  const actionLines: string[] = [];
  const proseLines: string[] = [];
  const substantiveRawLines: string[] = [];
  const headedListLines: string[] = [];
  const bareListLines: string[] = [];
  const stuffedDumpLines: string[] = [];
  let hasRepetitiveDump = false;

  for (const line of rawLines) {
    const normLine = normalizeKeywordTerm(line);
    const words = line.toLowerCase().match(/[\p{L}\p{N}#+.\/-]{3,}/gu) || [];
    const wordCounts = new Map<string, number>();
    for (const w of words) {
      if (SCORE_FILLER_STOPLIST.has(w)) continue;
      wordCounts.set(w, (wordCounts.get(w) || 0) + 1);
    }
    const maxRepeatOnLine = Math.max(0, ...wordCounts.values());
    const hasActionVerb = CONTEXT_ACTION_LINE_RE.test(line);
    const hasMetric = /\b\d+(?:\.\d+)?%|\$\d+|\b\d+\+\b/.test(line);
    const isSkillsHeader = /^(?:[-*•]\s*)?(?:skills|technical skills|core competencies|core skills|technologies|tools|keywords)\b/i.test(line);

    if (
      maxRepeatOnLine >= 3 ||
      (!hasActionVerb && !hasMetric && !isSkillsHeader && words.length >= 12 && wordCounts.size <= words.length * 0.65)
    ) {
      hasRepetitiveDump = true;
      stuffedDumpLines.push(normLine);
      continue;
    }

    // How many of the JD keywords found in this resume sit on this line, and
    // how much non-keyword substance surrounds them?
    const keywordsOnLine = foundKeywords.filter((kw) => termAppearsInText(kw, normLine));
    const keywordWordCount = keywordsOnLine.reduce(
      (n, kw) => n + normalizeKeywordTerm(kw).split(" ").length,
      0
    );
    const contentWords = words.filter((w) => !SCORE_FILLER_STOPLIST.has(w)).length;
    const nonKeywordWords = Math.max(0, contentWords - keywordWordCount);
    const commaCount = (line.match(/,/g) || []).length;

    const isDenseKeywordLine =
      keywordsOnLine.length >= 3 && nonKeywordWords <= keywordsOnLine.length;
    const isShortKeywordLine =
      keywordsOnLine.length >= 2 && nonKeywordWords === 0 && words.length <= 6;
    const isCommaListLine =
      keywordsOnLine.length >= 3 && commaCount >= 2 && nonKeywordWords <= keywordsOnLine.length + 2;

    if (isSkillsHeader) {
      headedListLines.push(normLine);
    } else if (isDenseKeywordLine || isShortKeywordLine || isCommaListLine) {
      bareListLines.push(normLine);
    } else if ((hasActionVerb || hasMetric) && line.length >= 24) {
      actionLines.push(normLine);
      substantiveRawLines.push(line);
    } else {
      proseLines.push(normLine);
      substantiveRawLines.push(line);
    }
  }

  const actionText = actionLines.join("\n");
  const proseText = proseLines.join("\n");
  const headedListText = headedListLines.join("\n");
  const bareListText = bareListLines.join("\n");

  let weightedMatchedCount = 0;
  let ungroundedDumpOnlyHits = 0;
  let bareListOnlyHits = 0;

  for (const kw of foundKeywords) {
    if (actionText && termAppearsInText(kw, actionText)) {
      weightedMatchedCount += 1.0;
    } else if (proseText && termAppearsInText(kw, proseText)) {
      weightedMatchedCount += 0.7;
    } else if (headedListText && termAppearsInText(kw, headedListText)) {
      // Declared in a Skills section but never evidenced in a bullet:
      // partial credit, no stuffing flag.
      weightedMatchedCount += 0.35;
    } else if (bareListText && termAppearsInText(kw, bareListText)) {
      weightedMatchedCount += 0.35;
      bareListOnlyHits += 1;
    } else {
      // Appeared ONLY inside a stuffed/repetitive dump line -> zero credit
      ungroundedDumpOnlyHits += 1;
    }
  }

  const keywordStuffingDetected =
    hasRepetitiveDump || ungroundedDumpOnlyHits >= 2 || bareListOnlyHits >= 3;
  const stuffedKeywordWarning = keywordStuffingDetected
    ? "Repeated or uncontextualized keyword lists were detected and excluded from full match credit. Integrate target skills into authentic action bullets backed by real responsibilities."
    : undefined;

  return {
    weightedMatchedCount,
    keywordStuffingDetected,
    stuffedKeywordWarning,
    // Domain/evidence signals come only from substantive lines: a keyword
    // list must not flip the detected profession or fake evidence (ART-129).
    substantiveText: substantiveRawLines.join("\n"),
  };
}

const DOMAIN_SIGNAL_GROUPS: Array<{ name: string; terms: RegExp }> = [
  { name: "engineering", terms: /\b(software|engineer|typescript|python|api|react|kubernetes|sql|aws|distributed)\b/gi },
  { name: "education", terms: /\b(teacher|curriculum|classroom|lesson|student|instruction|pedagogy|grading|iep)\b/gi },
  { name: "healthcare", terms: /\b(nurse|rn|patient|clinical|ehr|hipaa|triage|vital|care|med-?surg|hospital)\b/gi },
  { name: "warehouse", terms: /\b(warehouse|logistics|forklift|osha|inventory|shipping|receiving|picking|packing|pallet)\b/gi },
  { name: "retail_ops", terms: /\b(retail|merchandising|store|pos|customer|sales|cashier|scheduling|shrink)\b/gi },
];

function detectPrimaryDomain(text: string): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const g of DOMAIN_SIGNAL_GROUPS) {
    const matches = (text.match(g.terms) || []).length;
    if (matches > bestCount) {
      bestCount = matches;
      best = g.name;
    }
  }
  return bestCount >= 2 ? best : null;
}

/**
 * Deterministic scoring rubric (ART-007 / ART-041 / ART-044).
 * Pure function of inputs: zero sampling randomness, calibrated across professions,
 * and directly sensitive to JD alignment quality.
 */
export function scoreResumeDeterministically(params: {
  resumeText: string;
  jobDescription: string;
}): DeterministicScoreBreakdown {
  const resume = (params.resumeText || "").trim();
  const jd = (params.jobDescription || "").trim();
  const keywordPanel = computeKeywordPanel(resume, jd);
  const { weightedMatchedCount, keywordStuffingDetected, stuffedKeywordWarning, substantiveText } =
    analyzeContextualKeywordGrounding(resume, keywordPanel.foundInResume);

  // 1. Keyword alignment (0-45 points) — gated on contextual occurrence (ART-129)
  const kwRatio =
    keywordPanel.totalKeywords > 0
      ? Math.min(1, weightedMatchedCount / keywordPanel.totalKeywords)
      : 0;
  const stuffingPenalty = keywordStuffingDetected ? 10 : 0;
  const keywordScore = Math.max(0, Math.round(kwRatio * 45) - stuffingPenalty);

  // 2. Concrete evidence & action verbs (0-20 points)
  // v6: quantified scope counts, not only %/$/N+. Distinct number+unit facts
  // in substantive lines, capped; bare years/dates earn nothing.
  const quantifiedFacts = new Set<string>();
  for (const line of substantiveText.split(/\n+/)) {
    for (const m of line.matchAll(/\b(\d[\d,.]*)\s*(%|\+)?\s*(people|customers|clients|users|students|patients|tickets|cases|orders|records|stores|locations|employees|managers|team members|hours|days|weeks|months|years|requests|transactions|units|items|projects|accounts|vendors|reports|systems|applications|services)?\b/gi)) {
      const value = m[1].replace(/,/g, "");
      const unit = (m[3] || m[2] || "").toLowerCase();
      if (!unit) continue;
      if (/^(19|20)\d{2}$/.test(value)) continue; // bare calendar years are dates, not quantities
      quantifiedFacts.add(`${value} ${unit}`);
    }
    for (const m of line.matchAll(/\$\d[\d,.]*/g)) quantifiedFacts.add(m[0]);
  }
  const metricsCount = quantifiedFacts.size;
  const actionVerbCount = (
    substantiveText.match(
      /\b(led|built|developed|architected|managed|coordinated|reduced|increased|improved|taught|delivered|administered|resolved|trained|automated|streamlined|saved|operated|designed|picked|packed|audited|supervised|scheduled|implemented|launched|maintained|analyzed|prepared|conducted|created|established|processed|verified|reconciled|optimized)\b/gi
    ) || []
  ).length;
  const evidenceScore = Math.min(20, Math.min(12, metricsCount * 2) + Math.min(8, actionVerbCount));

  // 3. Domain & structural alignment (0-20 points)
  const resumeDomain = detectPrimaryDomain(substantiveText);
  const jdDomain = detectPrimaryDomain(jd);
  const domainFit =
    resumeDomain && jdDomain
      ? resumeDomain === jdDomain
        ? 16
        : 2
      : 6;

  const sectionCount = [
    /\b(experience|work history|employment)\b/i.test(resume),
    /\b(skills|competencies|technologies)\b/i.test(resume),
    /\b(education|degree|university|college|b\.?s\.?|b\.?a\.?)\b/i.test(resume),
    /\b(summary|objective|profile)\b/i.test(resume),
  ].filter(Boolean).length;
  const structureScore = Math.min(23, domainFit + sectionCount * 2);

  // 4. Cleanliness & ATS scannability (0-15 points)
  const hasPlaceholder = /\[(?:X%?|Metric|Company|Number)\]/i.test(resume);
  const hasReasonableLength = resume.length >= 200 && resume.length <= 25000;
  const hasBullets = /(?:^|\n)\s*[-*•○●]/m.test(resume);
  const rawCleanliness =
    (hasReasonableLength ? 7 : 3) + (hasBullets ? 5 : 2) + (hasPlaceholder || keywordStuffingDetected ? 0 : 3);
  const cleanlinessScore = keywordStuffingDetected ? Math.min(6, rawCleanliness) : rawCleanliness;

  const rawTotal =
    keywordScore +
    evidenceScore +
    structureScore +
    cleanlinessScore +
    (!keywordStuffingDetected && resumeDomain && resumeDomain === jdDomain ? 8 : 0);
  // Calibrated ceiling (92 max; leaves clear room to distinguish fair vs near-exact matches)
  const boundedScore = Math.max(15, Math.min(92, rawTotal));

  return {
    score: boundedScore,
    rubricVersion: RUBRIC_VERSION,
    keywordScore,
    evidenceScore,
    structureScore,
    cleanlinessScore,
    ...(keywordStuffingDetected ? { keywordStuffingDetected, stuffedKeywordWarning } : {}),
    keywordPanel,
  };
}

export interface TailorCandidate {
  tailoredResume: string;
  suggestions: ResumeSuggestion[];
  summaryText?: string;
}

/**
 * Selects the highest-scoring honest candidate under the Best-of-N + honesty-gate + floor-guarantee pattern (ART-007 / ART-040 / ART-041).
 */
export function selectBestHonestCandidate(params: {
  candidates: TailorCandidate[];
  rawSourceResume: string;
  jobDescription: string;
  calibrationAnswers?: Array<{ question: string; answer: string }>;
}): {
  winner: TailorCandidate;
  beforeScore: number;
  afterScore: number;
  beforeBreakdown: DeterministicScoreBreakdown;
  afterBreakdown: DeterministicScoreBreakdown;
  floorApplied: boolean;
  honestyRejectedCount: number;
} {
  const beforeBreakdown = scoreResumeDeterministically({
    resumeText: params.rawSourceResume,
    jobDescription: params.jobDescription,
  });

  let honestyRejectedCount = 0;
  const evaluated = params.candidates.map((cand, index) => {
    const gated = enforceCandidateHonestyGate({
      suggestions: cand.suggestions,
      rawSourceResume: params.rawSourceResume,
      calibrationAnswers: params.calibrationAnswers,
    });
    const textGuard = enforceFullResumeHonestyGuard({
      rawSourceResume: params.rawSourceResume,
      tailoredResume: cand.tailoredResume,
      calibrationAnswers: params.calibrationAnswers,
    });
    const totalViolations = gated.violationCount + textGuard.revertedLines;
    if (totalViolations > 0) {
      honestyRejectedCount += 1;
    }

    const breakdown = scoreResumeDeterministically({
      resumeText: textGuard.resumeText,
      jobDescription: params.jobDescription,
    });

    return {
      index,
      cand: { ...cand, tailoredResume: textGuard.resumeText, suggestions: gated.suggestions },
      violationCount: totalViolations,
      breakdown,
    };
  });

  // Only clean (0-violation) candidates are eligible first; if all had violations, fallback to least violations + reverted bullets
  const cleanPool = evaluated.filter((e) => e.violationCount === 0);
  const pool = cleanPool.length > 0 ? cleanPool : evaluated;

  pool.sort((a, b) => {
    if (a.violationCount !== b.violationCount) return a.violationCount - b.violationCount;
    if (b.breakdown.score !== a.breakdown.score) return b.breakdown.score - a.breakdown.score;
    return a.index - b.index;
  });

  const chosen = pool[0];
  if (!chosen || chosen.breakdown.score < beforeBreakdown.score) {
    // Floor guarantee: never return a tailoring that scores lower than original
    return {
      winner: {
        tailoredResume: params.rawSourceResume,
        suggestions: [],
      },
      beforeScore: beforeBreakdown.score,
      afterScore: beforeBreakdown.score,
      beforeBreakdown,
      afterBreakdown: beforeBreakdown,
      floorApplied: true,
      honestyRejectedCount,
    };
  }

  return {
    winner: chosen.cand,
    beforeScore: beforeBreakdown.score,
    afterScore: chosen.breakdown.score,
    beforeBreakdown,
    afterBreakdown: chosen.breakdown,
    floorApplied: false,
    honestyRejectedCount,
  };
}
