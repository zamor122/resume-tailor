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
  let score = 0;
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

  if (freeReveal?.improvedText) {
    const matchIdx = suggestions.findIndex(
      (s) =>
        s.suggestedText &&
        (s.suggestedText === freeReveal.improvedText ||
          s.suggestedText.includes(freeReveal.improvedText || ""))
    );
    if (matchIdx >= 0) {
      selected.add(suggestions[matchIdx].id || `idx:${matchIdx}`);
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

  // Deterministic 2-3 sample bullets (ART-004)
  const unlockedKeys = selectDeterministicSampleIds(suggestions, input.freeReveal);
  const unlockedTexts = new Set<string>();

  if (input.freeReveal?.improvedText) {
    unlockedTexts.add(input.freeReveal.improvedText);
  }
  if (contentMap) {
    for (const entry of contentMap) {
      if (entry.isFreeReveal && entry.realText) {
        unlockedTexts.add(entry.realText);
      }
    }
  }

  suggestions.forEach((s, idx) => {
    const key = s.id || `idx:${idx}`;
    if (unlockedKeys.has(key) && s.suggestedText) {
      unlockedTexts.add(s.suggestedText);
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

  const safeContentMap: ContentMapEntry[] | null = contentMap
    ? contentMap.map((entry) => {
        const keep =
          Boolean(entry.isFreeReveal) ||
          Boolean(entry.realText && unlockedTexts.has(entry.realText));
        if (keep) {
          return { ...entry, isFreeReveal: true };
        }
        return {
          obfuscatedText: entry.obfuscatedText,
          position: { start: 0, end: 0 },
          section: entry.section,
          isFreeReveal: false,
        } as unknown as ContentMapEntry;
      })
    : null;

  const safeSectionGroups: SerializableSectionGroup[] = sectionGroups.map((group) => {
    const groupSug = Array.isArray(group.suggestions)
      ? group.suggestions.map((s, idx) => {
          const globalMatch = safeSuggestions.find(
            (safe) => Boolean(s.id && safe.id === s.id)
          );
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

  const lockedCount = safeSuggestions.filter((s) => s.isLocked).length;
  const rawPreviewSource =
    input.obfuscatedResume || selectSafePrefillResume({ originalResume, isUnlocked: false });

  const { cleanText, segments } = buildCleanSegmentsAndText({
    sourceText: rawPreviewSource,
    sampleTexts: unlockedTexts,
    lockedCountFallback: lockedCount,
  });

  return {
    tailoredResume: cleanText,
    obfuscatedResume: cleanText,
    segments,
    contentMap: safeContentMap,
    suggestions: safeSuggestions,
    sectionGroups: safeSectionGroups,
    resumeAST: redactResumeAST(input.resumeAST, unlockedTexts),
    freeReveal:
      input.freeReveal ??
      (sampleBullets[0]
        ? {
            section: sampleBullets[0].section,
            originalText: sampleBullets[0].originalText,
            improvedText: sampleBullets[0].improvedText,
          }
        : null),
    sampleBullets,
  };
}
