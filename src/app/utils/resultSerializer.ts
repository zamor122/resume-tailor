import type { ResumeSuggestion, ResumeSectionGroup } from "@/app/agent/state";
import type { ContentMapEntry } from "@/app/utils/resumeObfuscator";
import {
  LOCKED_SUGGESTION_PLACEHOLDER,
  selectSafePrefillResume,
} from "@/app/utils/gatingSanitizer";
import { isTrivialRewrite, sortSuggestionsRecentFirst } from "@/app/utils/changeQuality";

export type ResultSegment =
  | { type: "text"; text: string; section?: string }
  | { type: "locked"; count: number; section?: string };

export const LOCKED_INLINE_MARKER_REGEX =
  /🔒\s*AI-optimized content locked[^\n]*/gi;

export interface SerializableSectionGroup {
  id?: string;
  title?: string;
  sectionType?: string;
  tailoredContent?: string;
  suggestions?: ResumeSuggestion[];
  [key: string]: unknown;
}

export interface SerializableResumeInput {
  originalResume?: string;
  tailoredResume?: string;
  obfuscatedResume?: string;
  contentMap?: ContentMapEntry[] | null;
  suggestions?: ResumeSuggestion[];
  sectionGroups?: Array<SerializableSectionGroup | ResumeSectionGroup>;
  resumeAST?: Record<string, unknown> | null;
  freeReveal?: {
    section: string;
    originalText: string;
    improvedText: string;
  } | null;
}

export interface SerializedResultPayload {
  tailoredResume: string;
  obfuscatedResume: string;
  segments: ResultSegment[];
  contentMap: ContentMapEntry[] | null;
  suggestions: ResumeSuggestion[];
  sectionGroups: Array<SerializableSectionGroup | ResumeSectionGroup>;
  resumeAST: Record<string, unknown> | null;
  freeReveal: {
    section: string;
    originalText: string;
    improvedText: string;
  } | null;
  sampleBullets: Array<{
    id?: string;
    section: string;
    originalText: string;
    improvedText: string;
  }>;
}

/**
 * Leak matching beyond exact strings (ART-127 residual): locked text can
 * resurface paraphrased, re-cased, re-punctuated, or quoted inside rationale /
 * unknown fields. Matching is normalized (case/punctuation/whitespace),
 * substring-containment both ways, contiguous word-shingle overlap, and
 * distinctive-token overlap (letter+digit tokens like canaries/IDs).
 * This is a containment net, not a semantic paraphrase detector: a rewrite
 * sharing no 5-word shingle and no distinctive token with the locked bullet
 * can still survive in free-text fields we intentionally retain (rationale).
 * Fields we do not need are dropped by allowlist instead of scrubbed.
 */
export function normalizeForLeakCheck(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function wordShingles(words: string[], size: number): Set<string> {
  const out = new Set<string>();
  if (words.length === 0) return out;
  if (words.length < size) {
    out.add(words.join(" "));
    return out;
  }
  for (let i = 0; i + size <= words.length; i++) {
    out.add(words.slice(i, i + size).join(" "));
  }
  return out;
}

function isDistinctiveToken(token: string): boolean {
  return token.length >= 6 && /[a-z]/.test(token) && /\d/.test(token);
}

export function containsLockedOverlap(
  text: string,
  lockedTexts: Iterable<string>,
  options?: { shingleSize?: number; distinctiveTokens?: boolean }
): boolean {
  if (!text) return false;
  const shingleSize = options?.shingleSize ?? 5;
  const useDistinctive = options?.distinctiveTokens ?? true;
  const normalizedText = normalizeForLeakCheck(text);
  if (!normalizedText) return false;
  const textWords = normalizedText.split(" ");
  const textShingles = wordShingles(textWords, shingleSize);
  const textTokenSet = new Set(textWords);

  for (const locked of lockedTexts) {
    const normalizedLocked = normalizeForLeakCheck(locked);
    if (normalizedLocked.length < 12) continue;
    if (
      normalizedText.includes(normalizedLocked) ||
      (normalizedText.length >= 20 && normalizedLocked.includes(normalizedText))
    ) {
      return true;
    }
    const lockedWords = normalizedLocked.split(" ");
    for (const shingle of wordShingles(lockedWords, shingleSize)) {
      if (textShingles.has(shingle)) return true;
    }
    if (useDistinctive) {
      for (const token of lockedWords) {
        if (isDistinctiveToken(token) && textTokenSet.has(token)) return true;
      }
    }
  }
  return false;
}

const LOCKED_TEXT_REPLACEMENT = "[Locked AI improvement — unlock pass to view]";

function scrubLockedString(
  text: string,
  lockedTexts: Iterable<string>,
  options?: { shingleSize?: number; distinctiveTokens?: boolean }
): string {
  return containsLockedOverlap(text, lockedTexts, options)
    ? LOCKED_TEXT_REPLACEMENT
    : text;
}

/** Document surfaces hold the user's own original text: use a longer shingle
 *  and no distinctive-token rule so legit original lines are not nuked. */
function scrubDocumentText(text: string, lockedTexts: Iterable<string>): string {
  return text
    .split("\n")
    .map((line) =>
      containsLockedOverlap(line, lockedTexts, {
        shingleSize: 6,
        distinctiveTokens: false,
      })
        ? LOCKED_TEXT_REPLACEMENT
        : line
    )
    .join("\n");
}

const DROP_TAILORED_KEYS = new Set([
  "tailoredcontent",
  "tailoreddescription",
  "fulltext",
  "diffhunks",
  "worddiff",
  "beforeafterdiff",
  "realtext",
]);

function deepScrubLockedValue(
  value: unknown,
  lockedTexts: Set<string>,
  depth = 0
): unknown {
  if (depth > 8) return undefined;
  if (typeof value === "string") {
    return scrubLockedString(value, lockedTexts);
  }
  if (Array.isArray(value)) {
    return value.map((v) => deepScrubLockedValue(v, lockedTexts, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      if (DROP_TAILORED_KEYS.has(key.toLowerCase())) continue;
      out[key] = deepScrubLockedValue(v, lockedTexts, depth + 1);
    }
    return out;
  }
  return value;
}

function scoreBulletDelta(s: ResumeSuggestion, index: number): number {
  const sug = (s.suggestedText || "").trim();
  const orig = (s.originalText || "").trim();
  if (!sug || sug === LOCKED_SUGGESTION_PLACEHOLDER) return -1;
  // ART-004: Always prefer genuinely modified bullets ahead of honesty-reverted or unchanged bullets
  if ((s as { honestyReverted?: boolean }).honestyReverted || sug === orig) {
    return 0 - index * 0.001;
  }
  if (isTrivialRewrite(s)) return -1;
  let score = 20;
  // Evidence-interview bullets and the most recent role lead the free samples,
  // so guests see their own answers instead of a trivial older-role rewrite.
  if (s.evidenceFacts?.length) score += 50;
  if (s.jobIndex === 0) score += 25;
  else if (s.jobIndex !== undefined) score -= s.jobIndex * 5;
  if (/\d+%|\$\d+|\d+\+|\b\d+\s+(stores|tickets|customers|people|users|days|hours|cases|orders)\b/i.test(sug)) score += 30;
  if (sug.length > orig.length + 15) score += 15;
  if (/led|built|reduced|increased|launched|automated|saved|improved|streamlined/i.test(sug)) {
    score += 10;
  }
  // Stable deterministic tie-breaker favoring earlier bullets slightly
  return score - index * 0.001;
}

/**
 * Deterministically picks 2-3 sample bullets to reveal in full for free & guest users (ART-004).
 */
export function selectDeterministicSampleIds(
  suggestions: ResumeSuggestion[],
  freeReveal?: { improvedText?: string } | null
): Set<string> {
  const selected = new Set<string>();
  const targetCount =
    suggestions.length <= 1
      ? suggestions.length
      : suggestions.length === 2
        ? 1
        : suggestions.length === 3
          ? 2
          : 3;

  const hasChangedBullet = suggestions.some(
    (s) =>
      !(s as { honestyReverted?: boolean }).honestyReverted &&
      Boolean(s.suggestedText && s.suggestedText !== (s.originalText || "") && s.suggestedText !== LOCKED_SUGGESTION_PLACEHOLDER)
  );

  if (freeReveal?.improvedText) {
    const matchIdx = suggestions.findIndex(
      (s) =>
        s.suggestedText &&
        (s.suggestedText === freeReveal.improvedText ||
          s.suggestedText.includes(freeReveal.improvedText || ""))
    );
    if (matchIdx >= 0) {
      const matched = suggestions[matchIdx];
      const matchedIsChanged =
        !(matched as { honestyReverted?: boolean }).honestyReverted &&
        matched.suggestedText !== (matched.originalText || "");
      if (matchedIsChanged || !hasChangedBullet) {
        selected.add(matched.id || `idx:${matchIdx}`);
      }
    }
  }

  const ranked = suggestions
    .map((s, idx) => ({ s, idx, rank: scoreBulletDelta(s, idx) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => b.rank - a.rank);

  for (const item of ranked) {
    if (selected.size >= targetCount) break;
    const key = item.s.id || `idx:${item.idx}`;
    selected.add(key);
  }

  return selected;
}

/**
 * Strip inline lock gibberish strings from document text fields (ART-070)
 * and build clean structured text + locked-count segments.
 */
export function buildCleanSegmentsAndText(params: {
  sourceText: string;
  sampleTexts: Set<string>;
  lockedCountFallback: number;
}): { cleanText: string; segments: ResultSegment[] } {
  const { sourceText, sampleTexts, lockedCountFallback } = params;
  if (!sourceText) {
    return {
      cleanText: "",
      segments: lockedCountFallback > 0 ? [{ type: "locked", count: lockedCountFallback }] : [],
    };
  }

  const lines = sourceText.split("\n");
  const segments: ResultSegment[] = [];
  const cleanLines: string[] = [];
  let textBuf: string[] = [];
  let pendingLocked = 0;

  const flushText = () => {
    const joined = textBuf.join("\n").trim();
    if (joined) {
      segments.push({ type: "text", text: joined });
    }
    textBuf = [];
  };

  const flushLocked = () => {
    if (pendingLocked > 0) {
      segments.push({ type: "locked", count: pendingLocked });
      pendingLocked = 0;
    }
  };

  for (const line of lines) {
    if (LOCKED_INLINE_MARKER_REGEX.test(line)) {
      LOCKED_INLINE_MARKER_REGEX.lastIndex = 0;
      flushText();
      pendingLocked += 1;
      continue;
    }
    LOCKED_INLINE_MARKER_REGEX.lastIndex = 0;
    flushLocked();
    textBuf.push(line);
    cleanLines.push(line);
  }
  flushText();
  flushLocked();

  if (!segments.some((s) => s.type === "locked") && lockedCountFallback > 0) {
    segments.push({ type: "locked", count: lockedCountFallback });
  }

  return {
    cleanText: cleanLines.join("\n").replace(/\n{3,}/g, "\n\n").trim(),
    segments,
  };
}

function redactResumeAST(
  ast: Record<string, unknown> | null | undefined,
  unlockedTexts: Set<string>,
  forbiddenLockedStrings: Set<string> = new Set()
): Record<string, unknown> | null {
  if (!ast || typeof ast !== "object") return null;
  const clone: Record<string, unknown> = { ...ast };

  if (Array.isArray(clone.experience)) {
    clone.experience = clone.experience.map((exp: unknown) => {
      if (!exp || typeof exp !== "object") return exp;
      const e = { ...(exp as Record<string, unknown>) };
      if (Array.isArray(e.bullets)) {
        e.bullets = e.bullets.map((b: unknown) => {
          const text = typeof b === "string" ? b : (b as { text?: string })?.text || "";
          if (text && unlockedTexts.has(text)) return b;
          return typeof b === "string" ? LOCKED_SUGGESTION_PLACEHOLDER : { locked: true };
        });
      }
      if (typeof e.tailoredDescription === "string" && !unlockedTexts.has(e.tailoredDescription)) {
        delete e.tailoredDescription;
      }
      return e;
    });
  }

  if (Array.isArray(clone.sections)) {
    clone.sections = clone.sections.map((sec: unknown) => {
      if (!sec || typeof sec !== "object") return sec;
      const s = { ...(sec as Record<string, unknown>) };
      if (Array.isArray(s.items)) {
        s.items = s.items.map((item: unknown) => {
          if (typeof item === "string") {
            return unlockedTexts.has(item) ? item : LOCKED_SUGGESTION_PLACEHOLDER;
          }
          if (item && typeof item === "object") {
            const it = { ...(item as Record<string, unknown>) };
            if (typeof it.tailoredText === "string" && !unlockedTexts.has(it.tailoredText)) {
              delete it.tailoredText;
            }
            if (typeof it.suggestedText === "string" && !unlockedTexts.has(it.suggestedText)) {
              it.suggestedText = LOCKED_SUGGESTION_PLACEHOLDER;
              it.isLocked = true;
            }
            return it;
          }
          return item;
        });
      }
      return s;
    });
  }

  // Unknown/nested AST fields (summary, highlights, deeper objects) must not
  // pass through unexamined (ART-127 residual).
  return deepScrubLockedValue(clone, forbiddenLockedStrings) as Record<
    string,
    unknown
  >;
}

/**
 * ONE shared server-side serializer used across /api/humanize/stream, /api/tailor,
 * /api/resume/retrieve, and exports (ART-004, ART-022, ART-070).
 * Strips all locked tailored bullets, diff hunks, AST descriptions, and gibberish markers
 * before JSON/SSE serialization whenever entitlement is not unlocked.
 */
export function serializeResumeResult(
  input: SerializableResumeInput,
  isUnlocked: boolean
): SerializedResultPayload {
  const originalResume = input.originalResume || "";
  const fullTailored = input.tailoredResume || "";
  const sectionGroups = Array.isArray(input.sectionGroups) ? input.sectionGroups : [];
  // ART-173: live guest runs can carry suggestions only inside sectionGroups
  // (top-level empty), which starved free-sample selection. Derive + dedupe.
  const derivedSuggestions: ResumeSuggestion[] = [];
  const seenSuggestionIds = new Set<string>();
  for (const group of sectionGroups) {
    for (const s of group.suggestions || []) {
      const key = s.id || `${s.originalText}::${s.suggestedText}`;
      if (seenSuggestionIds.has(key)) continue;
      seenSuggestionIds.add(key);
      derivedSuggestions.push(s);
    }
  }
  const suggestions =
    Array.isArray(input.suggestions) && input.suggestions.length > 0
      ? input.suggestions
      : derivedSuggestions;
  const contentMap = Array.isArray(input.contentMap) ? input.contentMap : null;

  if (isUnlocked) {
    const sampleBullets = sortSuggestionsRecentFirst(suggestions.filter((s) => !isTrivialRewrite(s))).slice(0, 3).map((s) => ({
      id: s.id,
      section: s.section || "Experience",
      originalText: s.originalText || "",
      improvedText: s.suggestedText || "",
    }));
    const cleanFull = fullTailored.replace(LOCKED_INLINE_MARKER_REGEX, "").trim();
    return {
      tailoredResume: cleanFull || fullTailored,
      obfuscatedResume: input.obfuscatedResume || cleanFull || fullTailored,
      segments: cleanFull ? [{ type: "text", text: cleanFull }] : [],
      contentMap,
      suggestions: suggestions.map((s) => ({ ...s, isLocked: false })),
      sectionGroups,
      resumeAST: input.resumeAST ?? null,
      freeReveal: input.freeReveal ?? null,
      sampleBullets,
    };
  }

  // Deterministic 2-3 sample bullets (ART-004); never allow multi-bullet freeReveal blobs (ART-022)
  const cleanSingleFreeReveal =
    input.freeReveal?.improvedText &&
    !input.freeReveal.improvedText.trim().includes("\n") &&
    input.freeReveal.improvedText.trim().length <= 320
      ? input.freeReveal
      : null;

  const unlockedKeys = selectDeterministicSampleIds(suggestions, cleanSingleFreeReveal);
  const unlockedTexts = new Set<string>();

  if (cleanSingleFreeReveal?.improvedText && suggestions.length === 0) {
    unlockedTexts.add(cleanSingleFreeReveal.improvedText);
  }

  suggestions.forEach((s, idx) => {
    const key = s.id || `idx:${idx}`;
    if (unlockedKeys.has(key) && s.suggestedText) {
      unlockedTexts.add(s.suggestedText);
    }
  });

  // Collect all locked bullet strings so an explicit leak guard can verify zero leakage (ART-022).
  // Sources: non-sample suggestions (global + section-group-only), locked
  // contentMap realText, and any rejected multi-line freeReveal blob.
  const forbiddenLockedStrings = new Set<string>();
  const addForbidden = (text: string | undefined | null, originalText?: string) => {
    if (!text || text === LOCKED_SUGGESTION_PLACEHOLDER) return;
    if (unlockedTexts.has(text)) return;
    const trimmed = text.trim();
    if (trimmed.length >= 20 && trimmed !== (originalText || "").trim()) {
      forbiddenLockedStrings.add(trimmed);
    }
  };
  suggestions.forEach((s, idx) => {
    const key = s.id || `idx:${idx}`;
    const isSample =
      unlockedKeys.has(key) ||
      Boolean(s.suggestedText && unlockedTexts.has(s.suggestedText));
    if (!isSample) addForbidden(s.suggestedText, s.originalText);
  });
  sectionGroups.forEach((group) => {
    (group.suggestions || []).forEach((s) => {
      const isSample = Boolean(
        (s.suggestedText && unlockedTexts.has(s.suggestedText)) ||
          (s.id && unlockedKeys.has(s.id))
      );
      if (!isSample) addForbidden(s.suggestedText, s.originalText);
    });
  });
  (contentMap || []).forEach((entry) => {
    // With no suggestions, a single free-reveal contentMap entry is the
    // intended reveal, not locked content.
    if (entry.isFreeReveal && suggestions.length === 0) return;
    addForbidden(entry.realText);
  });
  if (input.freeReveal?.improvedText && !cleanSingleFreeReveal) {
    input.freeReveal.improvedText
      .split("\n")
      .forEach((line) => addForbidden(line));
  }

  // Locked suggestions are rebuilt from an allowlist (ART-127 residual):
  // unknown fields, diff hunks, judge notes, and added-keyword lists never
  // pass through; retained rationale/keywords are scrubbed for locked overlap.
  const buildSafeSuggestion = (
    s: ResumeSuggestion,
    isSample: boolean
  ): ResumeSuggestion => {
    if (isSample) {
      const scrubbed = deepScrubLockedValue(
        { ...s },
        forbiddenLockedStrings
      ) as Record<string, unknown>;
      // The sample bullet itself is intentionally revealed.
      scrubbed.suggestedText = s.suggestedText;
      scrubbed.originalText = s.originalText;
      return {
        ...scrubbed,
        isLocked: false,
        isFreeReveal: true,
        isFreeSample: true,
      } as unknown as ResumeSuggestion;
    }
    const rec = s as unknown as Record<string, unknown>;
    const safe: Record<string, unknown> = {
      id: s.id,
      section: s.section,
      originalText: s.originalText,
      suggestedText: LOCKED_SUGGESTION_PLACEHOLDER,
      reason:
        typeof rec.reason === "string"
          ? scrubLockedString(rec.reason, forbiddenLockedStrings)
          : undefined,
      keywords: Array.isArray(rec.keywords)
        ? rec.keywords.filter(
            (k): k is string =>
              typeof k === "string" &&
              k.length <= 40 &&
              !containsLockedOverlap(k, forbiddenLockedStrings)
          )
        : [],
      category: rec.category,
      status: rec.status,
      jobIndex: rec.jobIndex,
      bulletIndex: rec.bulletIndex,
      ...(typeof rec.scoreDeltaPoints === "number" && Number.isFinite(rec.scoreDeltaPoints)
        ? { scoreDeltaPoints: rec.scoreDeltaPoints }
        : {}),
      isLocked: true,
      isFreeReveal: false,
      isFreeSample: false,
    };
    if (typeof rec.honestyReverted === "boolean") {
      safe.honestyReverted = rec.honestyReverted;
    }
    if (rec.reaction === "helpful" || rec.reaction === "not_helpful") {
      safe.reaction = rec.reaction;
    }
    return safe as unknown as ResumeSuggestion;
  };

  const safeSuggestions: ResumeSuggestion[] = suggestions.map((s, idx) => {
    const key = s.id || `idx:${idx}`;
    const isSample =
      unlockedKeys.has(key) ||
      Boolean(s.suggestedText && unlockedTexts.has(s.suggestedText));
    return buildSafeSuggestion(s, isSample);
  });

  const sampleBullets = safeSuggestions
    .filter((s) => !s.isLocked && s.suggestedText && s.suggestedText !== LOCKED_SUGGESTION_PLACEHOLDER)
    .slice(0, 3)
    .map((s) => ({
      id: s.id,
      section: s.section || "Experience",
      originalText: s.originalText || "",
      improvedText: s.suggestedText,
    }));

  // Strip both realText AND random character gibberish from locked contentMap entries (ART-022 / ART-070)
  const safeContentMap: ContentMapEntry[] | null = contentMap
    ? contentMap.map((entry) => {
        const keep =
          Boolean(entry.realText && unlockedTexts.has(entry.realText)) ||
          (unlockedTexts.size === 0 &&
            Boolean(entry.isFreeReveal) &&
            Boolean(entry.realText) &&
            entry.realText.length <= 320 &&
            !entry.realText.includes("\n") &&
            !containsLockedOverlap(entry.realText, forbiddenLockedStrings));
        if (keep) {
          return { ...entry, isFreeReveal: true };
        }
        return {
          obfuscatedText: "[Locked AI-tailored improvement — unlock pass to reveal]",
          position: { start: 0, end: 0 },
          section: entry.section,
          isFreeReveal: false,
        } as unknown as ContentMapEntry;
      })
    : null;

  // Section groups are also allowlist-rebuilt: tailoredContent/fullText and
  // unknown group fields are dropped; rationale is scrubbed, originalContent
  // (the user's own text) gets document-strength scrubbing.
  const safeSectionGroups: SerializableSectionGroup[] = [...sectionGroups].sort((a, b) => (Number(a.orderIndex) || 0) - (Number(b.orderIndex) || 0)).map((group) => {
    const groupSug = Array.isArray(group.suggestions)
      ? group.suggestions.map((s, idx) => {
          const globalMatch = s.id
            ? safeSuggestions.find((safe) => safe.id === s.id)
            : undefined;
          if (globalMatch) return globalMatch;
          const isSample = Boolean(
            (s.suggestedText && unlockedTexts.has(s.suggestedText)) ||
              (s.id && unlockedKeys.has(s.id)) ||
              (!s.id && unlockedKeys.has(`idx:${idx}`))
          );
          return buildSafeSuggestion(s, isSample);
        })
      : undefined;

    const g = group as unknown as Record<string, unknown>;
    const cleanGroup: SerializableSectionGroup = {
      id: group.id,
      title: group.title,
      sectionType: group.sectionType,
      ...(typeof g.subtitle === "string"
        ? { subtitle: scrubLockedString(g.subtitle, forbiddenLockedStrings) }
        : {}),
      ...(typeof g.jobIndex === "number" ? { jobIndex: g.jobIndex } : {}),
      ...(typeof g.orderIndex === "number" ? { orderIndex: g.orderIndex } : {}),
      ...(typeof g.status === "string" ? { status: g.status } : {}),
      ...(typeof g.auditRationale === "string"
        ? {
            auditRationale: scrubLockedString(
              g.auditRationale,
              forbiddenLockedStrings
            ),
          }
        : {}),
      ...(typeof g.originalContent === "string"
        ? {
            originalContent: scrubDocumentText(
              g.originalContent,
              forbiddenLockedStrings
            ),
          }
        : {}),
      ...(typeof g.hasChanges === "boolean"
        ? { hasChanges: g.hasChanges }
        : {}),
      ...(groupSug ? { suggestions: groupSug } : {}),
    };
    return cleanGroup;
  });

  // Build full document skeleton (ART-089) from originalResume + sampleBullets + locked placeholders
  // NEVER trust unredacted obfuscatedResume blobs (ART-022) and NEVER truncate to header + 1 bullet (ART-089).
  const lockedCount = safeSuggestions.filter((s) => s.isLocked).length;
  const baseDocument = selectSafePrefillResume({ originalResume, isUnlocked: false });
  const normalizedBase = baseDocument.trim()
    ? buildFreePreviewSkeleton({
        originalResume: baseDocument,
        safeSuggestions,
        unlockedTexts,
        forbiddenLockedStrings,
      })
    : "";

  const { cleanText, segments } = buildCleanSegmentsAndText({
    sourceText: normalizedBase,
    sampleTexts: unlockedTexts,
    lockedCountFallback: lockedCount,
  });

  // Final strict invariant check: no locked line (exact, normalized, or
  // shingle-paraphrased) survives in document text or segments.
  const finalCleanText = scrubDocumentText(cleanText, forbiddenLockedStrings);
  const finalSegments: ResultSegment[] = segments.map((seg) =>
    seg.type !== "text"
      ? seg
      : { ...seg, text: scrubDocumentText(seg.text, forbiddenLockedStrings) }
  );

  const safeFreeReveal = sampleBullets[0]
    ? {
        section: sampleBullets[0].section,
        originalText: sampleBullets[0].originalText,
        improvedText: sampleBullets[0].improvedText,
      }
    : cleanSingleFreeReveal
      ? {
          section: cleanSingleFreeReveal.section,
          originalText: cleanSingleFreeReveal.originalText,
          improvedText: cleanSingleFreeReveal.improvedText,
        }
      : null;

  return {
    tailoredResume: finalCleanText,
    obfuscatedResume: finalCleanText,
    segments: finalSegments,
    contentMap: safeContentMap,
    suggestions: safeSuggestions,
    sectionGroups: safeSectionGroups,
    resumeAST: redactResumeAST(input.resumeAST, unlockedTexts, forbiddenLockedStrings),
    freeReveal: safeFreeReveal,
    sampleBullets,
  };
}

/**
 * Reconstructs a full-document skeleton for free/guest views (ART-089 + ART-022):
 * preserves all headings, roles, education, and skills from originalResume, applies unlocked
 * sample bullets inline, and inserts a clean placeholder for every locked tailored bullet.
 */
function buildFreePreviewSkeleton(params: {
  originalResume: string;
  safeSuggestions: ResumeSuggestion[];
  unlockedTexts: Set<string>;
  forbiddenLockedStrings: Set<string>;
}): string {
  const { originalResume, safeSuggestions, forbiddenLockedStrings } = params;
  const lines = originalResume.split("\n");
  const out: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    const cleanedLine = trimmed.replace(/^[-•*]\s*/, "");
    let replaced = line;

    if (cleanedLine.length >= 12) {
      const matchedSug = safeSuggestions.find((s) => {
        const orig = (s.originalText || "").trim().replace(/^[-•*]\s*/, "");
        return orig.length >= 12 && (orig === cleanedLine || cleanedLine.includes(orig) || orig.includes(cleanedLine));
      });
      if (matchedSug) {
        const bulletPrefix = /^[-•*]\s*/.test(trimmed) ? "• " : "";
        replaced = matchedSug.isLocked
          ? `${bulletPrefix}[Locked AI improvement — unlock pass to view]`
          : `${bulletPrefix}${matchedSug.suggestedText}`;
      }
    }

    if (
      containsLockedOverlap(replaced, forbiddenLockedStrings, {
        shingleSize: 6,
        distinctiveTokens: false,
      })
    ) {
      replaced = "[Locked AI improvement — unlock pass to view]";
    }
    out.push(replaced);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Allowlisted scalar improvement-metric keys (ART-127 residual): unknown keys
 * in stored `improvement_metrics` JSON must NOT pass through unexamined to
 * free/guest payloads — a future/legacy field carrying tailored text would
 * otherwise leak verbatim. Known keys are type-checked scalars only.
 */
const NUMERIC_METRIC_KEYS = [
  "bulletsRewritten",
  "keywordsAdded",
  "scoreImprovement",
  "metricsInjected",
  "quantifiedBulletsAdded",
  "atsKeywordsMatched",
  "activeVoiceConversions",
  "sectionsOptimized",
  "beforeScore",
  "afterScore",
  "matchScore",
] as const;
const BOOLEAN_METRIC_KEYS = ["floorApplied", "keywordStuffingDetected"] as const;
/** Short enum/version strings only — never free text. */
const TOKEN_METRIC_KEYS = ["intensityApplied", "rubricVersion", "modelVersion"] as const;

function pickAllowlistedMetrics(
  base: Record<string, unknown>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of NUMERIC_METRIC_KEYS) {
    if (typeof base[key] === "number" && Number.isFinite(base[key])) {
      out[key] = base[key];
    }
  }
  for (const key of BOOLEAN_METRIC_KEYS) {
    if (typeof base[key] === "boolean") out[key] = base[key];
  }
  for (const key of TOKEN_METRIC_KEYS) {
    const v = base[key];
    if (typeof v === "string" && v.length <= 80 && !/\s/.test(v)) out[key] = v;
  }
  const warning = base.stuffedKeywordWarning;
  if (typeof warning === "string" && warning.length <= 200) {
    out.stuffedKeywordWarning = warning;
  }
  return out;
}

/**
 * Shared data-layer redactor for `improvement_metrics` JSON payloads across all endpoints
 * (`/api/resume/list`, `/api/resume/retrieve`, `/api/humanize/stream`) — ART-127 / Rule 4.
 * When `isUnlocked` is false, only allowlisted scalar metrics survive, plus
 * serialized paywall-safe suggestions/sectionGroups. Unknown keys are dropped.
 */
export function redactImprovementMetrics(
  rawMetrics: unknown,
  serialized: Pick<SerializedResultPayload, "suggestions" | "sectionGroups" | "resumeAST">,
  isUnlocked: boolean
): Record<string, unknown> {
  const base: Record<string, unknown> =
    rawMetrics && typeof rawMetrics === "object"
      ? { ...(rawMetrics as Record<string, unknown>) }
      : {};

  if (isUnlocked) {
    return base;
  }

  return {
    ...pickAllowlistedMetrics(base),
    suggestions: serialized.suggestions,
    sectionGroups: serialized.sectionGroups,
  };
}

const FORMAT_LAYOUTS = new Set(["single-column", "two-column-skills"]);
const FORMAT_STYLES = new Set(["traditional", "modern", "minimal"]);
const FORMAT_COLOR_SCHEMES = new Set(["black-white", "subtle-accent"]);

function pickNumericRecord(
  value: unknown,
  keys: readonly string[]
): Record<string, number> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const rec = value as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const key of keys) {
    if (typeof rec[key] === "number" && Number.isFinite(rec[key])) {
      out[key] = rec[key] as number;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Shared data-layer redactor for `format_spec` JSON payloads (ART-127 / Rule 4).
 * Locked payloads keep only typed FormatSpec presentation fields (allowlist);
 * unknown keys and tailored-content fields are dropped.
 */
export function redactFormatSpec(
  rawFormatSpec: unknown,
  serialized: Pick<SerializedResultPayload, "suggestions" | "sectionGroups" | "resumeAST">,
  isUnlocked: boolean
): Record<string, unknown> | null {
  if (!rawFormatSpec || typeof rawFormatSpec !== "object") {
    return null;
  }
  const base = { ...(rawFormatSpec as Record<string, unknown>) };
  if (isUnlocked) {
    return base;
  }

  const out: Record<string, unknown> = {};
  if (
    typeof base.fontFamily === "string" &&
    base.fontFamily.length <= 80 &&
    !base.fontFamily.includes("\n")
  ) {
    out.fontFamily = base.fontFamily;
  }
  const fontSize = pickNumericRecord(base.fontSize, ["base", "heading", "subheading"]);
  if (fontSize) out.fontSize = fontSize;
  const margins = pickNumericRecord(base.margins, ["top", "right", "bottom", "left"]);
  if (margins) out.margins = margins;
  if (typeof base.lineHeight === "number" && Number.isFinite(base.lineHeight)) {
    out.lineHeight = base.lineHeight;
  }
  if (typeof base.layout === "string" && FORMAT_LAYOUTS.has(base.layout)) {
    out.layout = base.layout;
  }
  if (Array.isArray(base.sectionOrder)) {
    out.sectionOrder = base.sectionOrder
      .filter((s): s is string => typeof s === "string" && s.length <= 40)
      .slice(0, 12);
  }
  if (typeof base.style === "string" && FORMAT_STYLES.has(base.style)) {
    out.style = base.style;
  }
  if (
    typeof base.colorScheme === "string" &&
    FORMAT_COLOR_SCHEMES.has(base.colorScheme)
  ) {
    out.colorScheme = base.colorScheme;
  }

  return {
    ...out,
    suggestions: serialized.suggestions,
    sectionGroups: serialized.sectionGroups,
    resumeAST: serialized.resumeAST ?? undefined,
  };
}
