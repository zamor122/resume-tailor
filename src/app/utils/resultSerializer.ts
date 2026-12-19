import type { ResumeSuggestion, ResumeSectionGroup } from "@/app/agent/state";
import type { ContentMapEntry } from "@/app/utils/resumeObfuscator";
import {
  LOCKED_SUGGESTION_PLACEHOLDER,
  selectSafePrefillResume,
} from "@/app/utils/gatingSanitizer";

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

function scoreBulletDelta(s: ResumeSuggestion, index: number): number {
  const sug = (s.suggestedText || "").trim();
  const orig = (s.originalText || "").trim();
  if (!sug || sug === LOCKED_SUGGESTION_PLACEHOLDER) return -1;
  // ART-004: Always prefer genuinely modified bullets ahead of honesty-reverted or unchanged bullets
  if ((s as { honestyReverted?: boolean }).honestyReverted || sug === orig) {
    return 0 - index * 0.001;
  }
  let score = 20;
  if (/\d+%|\$\d+|\d+\+/.test(sug)) score += 30;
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
  unlockedTexts: Set<string>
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

  return clone;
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
  const suggestions = Array.isArray(input.suggestions) ? input.suggestions : [];
  const sectionGroups = Array.isArray(input.sectionGroups) ? input.sectionGroups : [];
  const contentMap = Array.isArray(input.contentMap) ? input.contentMap : null;

  if (isUnlocked) {
    const sampleBullets = suggestions.slice(0, 3).map((s) => ({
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

  // Collect all locked bullet strings so an explicit leak guard can verify zero leakage (ART-022)
  const forbiddenLockedStrings = new Set<string>();
  suggestions.forEach((s, idx) => {
    const key = s.id || `idx:${idx}`;
    const isSample =
      unlockedKeys.has(key) ||
      Boolean(s.suggestedText && unlockedTexts.has(s.suggestedText));
    if (!isSample && s.suggestedText && s.suggestedText !== LOCKED_SUGGESTION_PLACEHOLDER) {
      const trimmed = s.suggestedText.trim();
      const origTrim = (s.originalText || "").trim();
      if (trimmed.length >= 20 && trimmed !== origTrim) {
        forbiddenLockedStrings.add(trimmed);
      }
    }
  });

  // Redact suggestions & strip diff hunks / rationale references to locked text (ART-022)
  const safeSuggestions: ResumeSuggestion[] = suggestions.map((s, idx) => {
    const key = s.id || `idx:${idx}`;
    const isSample =
      unlockedKeys.has(key) ||
      Boolean(s.suggestedText && unlockedTexts.has(s.suggestedText));

    if (isSample) {
      return {
        ...s,
        isLocked: false,
        isFreeReveal: true,
        isFreeSample: true,
      } as ResumeSuggestion;
    }

    const stripped: Record<string, unknown> = {
      ...s,
      suggestedText: LOCKED_SUGGESTION_PLACEHOLDER,
      isLocked: true,
      isFreeSample: false,
    };
    delete stripped.diffHunks;
    delete stripped.wordDiff;
    delete stripped.tailoredText;
    delete stripped.improvedText;
    delete stripped.beforeAfterDiff;
    return stripped as unknown as ResumeSuggestion;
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
            !entry.realText.includes("\n"));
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

  const safeSectionGroups: SerializableSectionGroup[] = sectionGroups.map((group) => {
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
          if (isSample) {
            return { ...s, isLocked: false };
          }
          const copy: Record<string, unknown> = {
            ...s,
            suggestedText: LOCKED_SUGGESTION_PLACEHOLDER,
            isLocked: true,
          };
          delete copy.diffHunks;
          delete copy.wordDiff;
          delete copy.tailoredText;
          delete copy.improvedText;
          delete copy.beforeAfterDiff;
          return copy as unknown as ResumeSuggestion;
        })
      : undefined;

    const cleanGroup: SerializableSectionGroup = {
      ...group,
      ...(groupSug ? { suggestions: groupSug } : {}),
    };
    delete cleanGroup.tailoredContent;
    delete cleanGroup.fullText;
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

  // Final strict invariant check: strip any accidental leak of forbiddenLockedStrings from output strings
  let finalCleanText = cleanText;
  for (const locked of forbiddenLockedStrings) {
    if (finalCleanText.includes(locked)) {
      finalCleanText = finalCleanText.split(locked).join("[Locked AI improvement — unlock pass to view]");
    }
  }
  const finalSegments: ResultSegment[] = segments.map((seg) => {
    if (seg.type !== "text") return seg;
    let txt = seg.text;
    for (const locked of forbiddenLockedStrings) {
      if (txt.includes(locked)) {
        txt = txt.split(locked).join("[Locked AI improvement — unlock pass to view]");
      }
    }
    return { ...seg, text: txt };
  });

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
    resumeAST: redactResumeAST(input.resumeAST, unlockedTexts),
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

    for (const locked of forbiddenLockedStrings) {
      if (replaced.includes(locked)) {
        replaced = "[Locked AI improvement — unlock pass to view]";
      }
    }
    out.push(replaced);
  }

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const RAW_TAILORED_METRIC_KEYS = [
  "tailoredResume",
  "tailoredContent",
  "fullText",
  "tailoredSummary",
  "tailoredBullets",
  "obfuscatedResume",
  "contentMap",
  "diffHunks",
  "segments",
  "freeReveal",
] as const;

/**
 * Shared data-layer redactor for `improvement_metrics` JSON payloads across all endpoints
 * (`/api/resume/list`, `/api/resume/retrieve`, `/api/humanize/stream`) — ART-127 / Rule 4.
 * When `isUnlocked` is false, strips every raw/nested tailored field and replaces
 * suggestions, sectionGroups, and resumeAST with serialized paywall-safe copies.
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

  for (const key of RAW_TAILORED_METRIC_KEYS) {
    delete base[key];
  }
  delete base.resumeAST;

  const redacted: Record<string, unknown> = {
    ...base,
    suggestions: serialized.suggestions,
    sectionGroups: serialized.sectionGroups,
  };
  return redacted;
}

/**
 * Shared data-layer redactor for `format_spec` JSON payloads (ART-127 / Rule 4).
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

  for (const key of RAW_TAILORED_METRIC_KEYS) {
    delete base[key];
  }

  return {
    ...base,
    suggestions: serialized.suggestions,
    sectionGroups: serialized.sectionGroups,
    resumeAST: serialized.resumeAST ?? undefined,
    tailoredContent: undefined,
  };
}
