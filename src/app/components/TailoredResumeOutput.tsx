"use client";

import React, { useMemo, useState, useEffect, useContext, useCallback, useRef } from "react";
import ReactMarkdown from "react-markdown";
import CopyButton from "./CopyButton";
import ResumeDownloadButton from "./ResumeDownloadButton";
import ResumeSuggestionReviewer from "./ResumeSuggestionReviewer";
import { isTrivialRewrite, sortSuggestionsRecentFirst } from "@/app/utils/changeQuality";

const InsideListContext = React.createContext<boolean>(false);
import { getProseFontSizeClass } from "@/app/utils/fontSize";
import { deduplicateResumeSections } from "@/app/utils/resumeSectionDedupe";
import { normalizeResumeMarkdown } from "@/app/utils/resumeMarkdownNormalizer";
import { applySuggestionsToOriginal, deriveSuggestionsFromDiff, type ParsedResumeForReassemble } from "@/app/utils/resumeReassemble";
import type { FormatSpec } from "@/app/types/format";
import type { ResumeSuggestion } from "@/app/types/humanize";
import type { ResumeSectionGroup } from "@/app/agent/state";

interface TailoredResumeOutputProps {
  newResume: string;
  originalResume?: string;
  suggestions?: ResumeSuggestion[];
  onSuggestionsChange?: (updatedSuggestions: ResumeSuggestion[]) => void;
  loading: boolean;
  detectedTitle?: string;
  error?: string;
  fontSize?: "small" | "medium" | "large";
  formatSpec?: FormatSpec | null;
  /** Show PDF / Markdown download buttons (defaults to true). */
  showDownload?: boolean;
  /** Job title for download filename. */
  downloadJobTitle?: string;
  /** Resume ID for analytics. */
  resumeId?: string;
  userId?: string;
  accessToken?: string;
  sessionId?: string | null;
  isUnlocked?: boolean;
  onUnlockRequest?: () => void;
  beforeScore?: number;
  matchScore?: number;
  activeSectionId?: string | null;
  onActiveSectionChange?: (id: string | null) => void;
  sectionGroups?: ResumeSectionGroup[];
  onSectionGroupsChange?: (groups: ResumeSectionGroup[]) => void;
  resumeAST?: ParsedResumeForReassemble;
  jobDescription?: string;
  segments?: Array<
    | { type: "text" | "unlocked"; text?: string; section?: string }
    | { type: "locked"; count?: number; placeholderLines?: number; section?: string }
  >;
}

function extractTextContent(children: React.ReactNode): string {
  if (!children) return "";
  if (typeof children === "string") return children;
  if (Array.isArray(children)) {
    return children.map(extractTextContent).join("");
  }
  if (typeof children === "object" && "props" in children && (children as any).props?.children) {
    return extractTextContent((children as any).props.children);
  }
  return "";
}

export interface DocumentSectionBlock {
  key: string;
  id?: string;
  sectionType: "header" | "summary" | "experience_header" | "experience" | "skills" | "other";
  title?: string;
  content: string;
}

function cleanHeadingText(text: string): string {
  return text.replace(/^#+\s*/, "").trim();
}

function getExperienceGroupId(
  expIndex: number,
  headingText: string,
  sectionGroups?: ResumeSectionGroup[]
): string {
  if (sectionGroups && sectionGroups.length > 0) {
    const cleanHeading = headingText.toLowerCase();

    // 1. Match by title / company name
    const byTitle = sectionGroups.find((g) => {
      if (g.sectionType !== "experience") return false;
      const cleanTitle = g.title.toLowerCase();
      const companyPart = g.title.split("–")[0]?.split("-")[0]?.trim().toLowerCase();
      return (
        cleanTitle.includes(cleanHeading) ||
        cleanHeading.includes(cleanTitle) ||
        (companyPart && companyPart.length >= 3 && cleanHeading.includes(companyPart))
      );
    });
    if (byTitle) return byTitle.id;

    // 2. Match by jobIndex
    const byJobIndex = sectionGroups.find(
      (g) => g.sectionType === "experience" && g.jobIndex === expIndex
    );
    if (byJobIndex) return byJobIndex.id;

    // 3. Match by order among experience groups
    const expGroups = sectionGroups.filter((g) => g.sectionType === "experience");
    if (expGroups[expIndex]) return expGroups[expIndex].id;
  }

  return `section-exp-${expIndex}`;
}

function getSummaryGroupId(sectionGroups?: ResumeSectionGroup[]): string {
  if (sectionGroups) {
    const summaryGroup = sectionGroups.find((g) => g.sectionType === "summary");
    if (summaryGroup) return summaryGroup.id;
  }
  return "section-summary";
}

function getSkillsGroupId(sectionGroups?: ResumeSectionGroup[]): string {
  if (sectionGroups) {
    const skillsGroup = sectionGroups.find((g) => g.sectionType === "skills");
    if (skillsGroup) return skillsGroup.id;
  }
  return "section-skills";
}

function isSectionActive(sectionId?: string, activeId?: string | null): boolean {
  if (!sectionId || !activeId) return false;
  const cleanActive = activeId.replace(/^#/, "").toLowerCase();
  const cleanSection = sectionId.replace(/^#/, "").toLowerCase();
  return cleanActive === cleanSection;
}

function parseDocumentSections(
  markdown: string,
  sectionGroups?: ResumeSectionGroup[]
): DocumentSectionBlock[] {
  if (!markdown || !markdown.trim()) return [];

  const lines = markdown.split("\n");
  const blocks: DocumentSectionBlock[] = [];

  let currentLines: string[] = [];
  let currentId: string | undefined = undefined;
  let currentType: DocumentSectionBlock["sectionType"] = "header";
  let currentTitle: string | undefined = undefined;

  let inExperienceSection = false;
  let expIndex = 0;

  const flushCurrent = () => {
    if (currentLines.length > 0) {
      const content = currentLines.join("\n");
      if (content.trim()) {
        blocks.push({
          key: `block-${blocks.length}-${currentId || currentType}`,
          id: currentId,
          sectionType: currentType,
          title: currentTitle,
          content,
        });
      }
      currentLines = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    // Check for H2 headings (## ...)
    if (/^##\s+/.test(trimmed)) {
      const headingText = cleanHeadingText(trimmed);

      // Summary section
      if (/^(summary|professional summary|executive summary|profile|about|career summary)\b/i.test(headingText)) {
        flushCurrent();
        inExperienceSection = false;
        currentId = getSummaryGroupId(sectionGroups);
        currentType = "summary";
        currentTitle = headingText;
        currentLines.push(line);
        continue;
      }

      // Experience section
      if (/^(experience|work experience|professional experience|employment history|work history)\b/i.test(headingText)) {
        flushCurrent();
        inExperienceSection = true;

        // Check if there are any ### subsections under experience before the next ## heading
        let hasSubsections = false;
        for (let j = i + 1; j < lines.length; j++) {
          const ahead = lines[j].trim();
          if (/^##\s+/.test(ahead)) break;
          if (/^###\s+/.test(ahead)) {
            hasSubsections = true;
            break;
          }
        }

        if (hasSubsections) {
          // Render ## Experience heading as its own header block
          currentId = "section-experience";
          currentType = "experience_header";
          currentTitle = headingText;
          currentLines.push(line);
          flushCurrent();
          currentId = undefined;
          currentType = "experience";
          currentTitle = undefined;
        } else {
          // Entire experience is a single section block
          currentId = getExperienceGroupId(expIndex, headingText, sectionGroups);
          expIndex++;
          currentType = "experience";
          currentTitle = headingText;
          currentLines.push(line);
        }
        continue;
      }

      // Skills section
      if (/^(skills|technical skills|core competencies|proficiencies|technologies|areas of expertise)\b/i.test(headingText)) {
        flushCurrent();
        inExperienceSection = false;
        currentId = getSkillsGroupId(sectionGroups);
        currentType = "skills";
        currentTitle = headingText;
        currentLines.push(line);
        continue;
      }

      // Education section
      if (/^(education|academic background)\b/i.test(headingText)) {
        flushCurrent();
        inExperienceSection = false;
        currentId = "section-education";
        currentType = "other";
        currentTitle = headingText;
        currentLines.push(line);
        continue;
      }

      // Any other H2 section (Projects, Certifications, etc.)
      flushCurrent();
      inExperienceSection = false;
      const slug = headingText.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      currentId = `section-${slug}`;
      currentType = "other";
      currentTitle = headingText;
      currentLines.push(line);
      continue;
    }

    // Check for H3 headings (### ...)
    if (/^###\s+/.test(trimmed)) {
      const headingText = cleanHeadingText(trimmed);

      // If in experience section or we're not in another known section (like education, skills, summary)
      if (
        inExperienceSection ||
        currentType === "header" ||
        currentType === "experience"
      ) {
        flushCurrent();
        inExperienceSection = true;
        currentId = getExperienceGroupId(expIndex, headingText, sectionGroups);
        expIndex++;
        currentType = "experience";
        currentTitle = headingText;
        currentLines.push(line);
        continue;
      }
    }

    // Regular line: append to current block
    currentLines.push(line);
  }

  flushCurrent();
  return blocks;
}

const TailoredResumeOutput: React.FC<TailoredResumeOutputProps> = ({
  newResume,
  originalResume,
  suggestions = [],
  onSuggestionsChange,
  loading,
  error,
  fontSize = "medium",
  formatSpec = null,
  showDownload = true,
  downloadJobTitle,
  resumeId,
  userId,
  accessToken,
  sessionId,
  isUnlocked = true,
  onUnlockRequest,
  beforeScore = 50,
  matchScore = 85,
  activeSectionId,
  onActiveSectionChange,
  sectionGroups,
  onSectionGroupsChange,
  resumeAST,
  jobDescription,
  segments,
}) => {
  const [internalSuggestions, setInternalSuggestions] = useState<ResumeSuggestion[]>(suggestions || []);
  const [deterministicPostScore, setDeterministicPostScore] = useState<number | null>(null);
  const [noScoreChangeOnToggle, setNoScoreChangeOnToggle] = useState<boolean>(false);
  const scoreReqSeqRef = useRef<number>(0);
  const scoreCacheRef = useRef<Map<string, number>>(new Map());
  const scoreDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPostScoreRef = useRef<number>(matchScore);

  useEffect(() => {
    if (suggestions && suggestions.length > 0) {
      const isDifferent =
        suggestions.length !== internalSuggestions.length ||
        suggestions.some(
          (s, idx) =>
            s.id !== internalSuggestions[idx]?.id ||
            s.status !== internalSuggestions[idx]?.status ||
            s.suggestedText !== internalSuggestions[idx]?.suggestedText
        );
      if (isDifferent) {
        setInternalSuggestions(suggestions);
      }
    } else if (suggestions && suggestions.length === 0 && internalSuggestions.length > 0) {
      setInternalSuggestions([]);
    }
  }, [suggestions, internalSuggestions]);

  const [internalActiveSectionId, setInternalActiveSectionId] = useState<string | null>(
    activeSectionId ?? null
  );

  useEffect(() => {
    if (activeSectionId !== undefined) {
      setInternalActiveSectionId(activeSectionId);
    }
  }, [activeSectionId]);

  const effectiveActiveSectionId =
    activeSectionId !== undefined ? activeSectionId : internalActiveSectionId;

  // Trivial wording shuffles never reach the document preview or counts,
  // even if a stale/cached payload still carries them (Dec 30).
  const effectiveSuggestions = useMemo(
    () => internalSuggestions.filter((s) => !isTrivialRewrite(s)),
    [internalSuggestions]
  );
  const hasSuggestions = effectiveSuggestions && effectiveSuggestions.length > 0;
  const acceptedCount = useMemo(() => {
    return (effectiveSuggestions || []).filter((s) => s.status === "accepted").length;
  }, [effectiveSuggestions]);
  const [viewLayout, setViewLayout] = useState<"cockpit" | "document">("cockpit");
  const [userToggledLayout, setUserToggledLayout] = useState(false);
  const [activeSuggestionId, setActiveSuggestionId] = useState<string | null>(
    sortSuggestionsRecentFirst(effectiveSuggestions || [])[0]?.id ?? null
  );

  const handleActiveSectionChange = useCallback(
    (id: string | null) => {
      if (activeSectionId === undefined) {
        setInternalActiveSectionId((prev) => (prev === id ? prev : id));
      }
      onActiveSectionChange?.(id);

      // If a section is clicked in the document, also focus its corresponding suggestion in the reviewer
      if (id && effectiveSuggestions && effectiveSuggestions.length > 0) {
        const cleanId = id.replace(/^#/, "");
        // Match via sectionGroups if provided
        if (sectionGroups && sectionGroups.length > 0) {
          const group = sectionGroups.find((g) => g.id === cleanId);
          if (group && group.suggestions && group.suggestions.length > 0) {
            const targetId = group.suggestions[0].id;
            setActiveSuggestionId((prev) => (prev === targetId ? prev : targetId));
            return;
          }
        }
        // Match by jobIndex from "section-exp-X"
        const expMatch = cleanId.match(/section-exp-(\d+)/);
        if (expMatch) {
          const jobIdx = parseInt(expMatch[1], 10);
          const match = effectiveSuggestions.find((s) => s.jobIndex === jobIdx);
          if (match) {
            setActiveSuggestionId((prev) => (prev === match.id ? prev : match.id));
            return;
          }
        }
        if (cleanId === "section-summary") {
          const match = effectiveSuggestions.find(
            (s) => s.category === "summary" || (s.section && s.section.toLowerCase().includes("summary"))
          );
          if (match) {
            setActiveSuggestionId((prev) => (prev === match.id ? prev : match.id));
            return;
          }
        }
        if (cleanId === "section-skills") {
          const match = effectiveSuggestions.find(
            (s) => s.category === "keyword" || (s.section && s.section.toLowerCase().includes("skill"))
          );
          if (match) {
            setActiveSuggestionId((prev) => (prev === match.id ? prev : match.id));
            return;
          }
        }
      }
    },
    [activeSectionId, onActiveSectionChange, effectiveSuggestions, sectionGroups]
  );

  useEffect(() => {
    if (!effectiveActiveSectionId) return;
    const cleanId = effectiveActiveSectionId.replace(/^#/, "");
    const targetElement =
      document.getElementById(cleanId) ||
      document.querySelector(`[data-section-id="${cleanId}"]`) ||
      document.querySelector(`[data-section-id="#${cleanId}"]`);

    if (targetElement && typeof targetElement.scrollIntoView === "function") {
      targetElement.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [effectiveActiveSectionId]);

  React.useEffect(() => {
    if (hasSuggestions && !activeSuggestionId) {
      setActiveSuggestionId(sortSuggestionsRecentFirst(effectiveSuggestions)[0].id);
    }
  }, [hasSuggestions, effectiveSuggestions, activeSuggestionId]);

  useEffect(() => {
    if (!activeSuggestionId) return;
    const targetElement = document.getElementById(`change-highlight-${activeSuggestionId}`);
    if (targetElement && typeof targetElement.scrollIntoView === "function") {
      targetElement.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [activeSuggestionId]);

  React.useEffect(() => {
    if (hasSuggestions && !userToggledLayout) {
      setViewLayout("cockpit");
    }
  }, [hasSuggestions, userToggledLayout]);

  const handleSuggestionsUpdate = (updated: ResumeSuggestion[]) => {
    setInternalSuggestions(updated);
    onSuggestionsChange?.(updated);

    if (jobDescription && jobDescription.trim().length >= 20 && originalResume) {
      const recomputedResume = applySuggestionsToOriginal(originalResume, updated);
      const cacheKey = `${recomputedResume}::${jobDescription}`;
      const cached = scoreCacheRef.current.get(cacheKey);
      if (typeof cached === "number") {
        setNoScoreChangeOnToggle(cached === lastPostScoreRef.current);
        lastPostScoreRef.current = cached;
        setDeterministicPostScore(cached);
        return;
      }

      if (scoreDebounceRef.current) clearTimeout(scoreDebounceRef.current);
      const reqId = ++scoreReqSeqRef.current;
      scoreDebounceRef.current = setTimeout(() => {
        fetch("/api/resume/score", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            resumeText: recomputedResume,
            jobDescription,
          }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((payload) => {
            if (reqId !== scoreReqSeqRef.current) return;
            if (typeof payload?.score === "number") {
              scoreCacheRef.current.set(cacheKey, payload.score);
              setNoScoreChangeOnToggle(payload.score === lastPostScoreRef.current);
              lastPostScoreRef.current = payload.score;
              setDeterministicPostScore(payload.score);
            }
          })
          .catch(() => {});
      }, 160);
    }
  };

  // Compute live active resume text from suggestions if available
  const activeResumeText = useMemo(() => {
    if (originalResume && hasSuggestions) {
      return applySuggestionsToOriginal(originalResume, effectiveSuggestions);
    }
    return newResume;
  }, [originalResume, effectiveSuggestions, hasSuggestions, newResume]);

  const displayResume = useMemo(() => {
    const deduped = deduplicateResumeSections(activeResumeText);
    return normalizeResumeMarkdown(deduped);
  }, [activeResumeText]);

  const documentSections = useMemo(() => {
    return parseDocumentSections(displayResume, sectionGroups);
  }, [displayResume, sectionGroups]);

  const proseFontSizeClass = getProseFontSizeClass(fontSize);
  const formatStyles = formatSpec ? {
    fontFamily: formatSpec.fontFamily,
    fontSize: `${formatSpec.fontSize.base}pt`,
    lineHeight: formatSpec.lineHeight,
    padding: `${formatSpec.margins.top}px ${formatSpec.margins.right}px ${formatSpec.margins.bottom}px ${formatSpec.margins.left}px`,
  } : undefined;

  const findMatchingSuggestion = (text: string) => {
    if (!text || !hasSuggestions) return null;
    const clean = text.replace(/^[-*•–—\d.]+\s*/, "").trim().toLowerCase();
    if (clean.length < 5) return null;

    for (let i = 0; i < effectiveSuggestions.length; i++) {
      const s = effectiveSuggestions[i];
      const origClean = (s.originalText || "").replace(/^[-*•–—\d.]+\s*/, "").trim().toLowerCase();
      const suggClean = (s.suggestedText || "").replace(/^[-*•–—\d.]+\s*/, "").trim().toLowerCase();

      const matchesOrig = origClean && (clean.includes(origClean) || origClean.includes(clean) || (origClean.length > 20 && clean.slice(0, 25) === origClean.slice(0, 25)));
      const matchesSugg = suggClean && (clean.includes(suggClean) || suggClean.includes(clean) || (suggClean.length > 20 && clean.slice(0, 25) === suggClean.slice(0, 25)));

      if (matchesOrig || matchesSugg) {
        return { suggestion: s, index: i };
      }
    }

    // Resilient fallback: Word token overlap (Jaccard similarity >= 0.4 for longer bullet statements)
    if (clean.length >= 25) {
      const cleanWords = new Set(clean.split(/\s+/).filter((w) => w.length > 3));
      if (cleanWords.size >= 4) {
        for (let i = 0; i < effectiveSuggestions.length; i++) {
          const s = effectiveSuggestions[i];
          const cand = (s.status === "accepted" ? s.suggestedText : s.originalText) || "";
          const candWords = cand.toLowerCase().split(/\s+/).filter((w) => w.length > 3);
          if (candWords.length >= 4) {
            let intersection = 0;
            for (const cw of candWords) {
              if (cleanWords.has(cw)) intersection++;
            }
            const union = cleanWords.size + candWords.length - intersection;
            const jaccard = union > 0 ? intersection / union : 0;
            if (jaccard >= 0.4) {
              return { suggestion: s, index: i };
            }
          }
        }
      }
    }

    return null;
  };

  if (error) {
    return (
      <div className="mb-4 p-4 bg-pink-50 dark:bg-red-900/20 text-pink-600 dark:text-red-400 rounded-lg">
        {error}
      </div>
    );
  }

  if (loading) {
    return (
      <div className="resume-output-container">
        <div className="animate-pulse space-y-4">
          <div className="flex justify-between">
            <div className="h-7 bg-emerald-200 dark:bg-gray-700 rounded w-1/3"></div>
            <div className="h-7 w-12 bg-emerald-200 dark:bg-gray-700 rounded"></div>
          </div>
          <div className="h-4 bg-emerald-100 dark:bg-gray-700 rounded w-3/4"></div>
          <div className="h-4 bg-emerald-100 dark:bg-gray-700 rounded"></div>
          <div className="h-4 bg-emerald-100 dark:bg-gray-700 rounded w-5/6"></div>
          <div className="h-4 bg-emerald-100 dark:bg-gray-700 rounded w-2/3"></div>
        </div>
      </div>
    );
  }

  // Common Markdown components with active change highlighting
  const getMarkdownComponents = (isSplit: boolean) => ({
    h1: ({ children }: { children?: React.ReactNode }) => (
      <h1 className="text-xl sm:text-2xl font-extrabold text-gray-900 dark:text-gray-100 text-center !mt-0 !mb-2 tracking-tight">
        {children}
      </h1>
    ),
    h2: ({ children }: { children?: React.ReactNode }) => (
      <h2 className="text-xs sm:text-sm font-bold uppercase tracking-widest text-cyan-700 dark:text-cyan-400 border-b-2 border-cyan-500/30 dark:border-cyan-500/20 !mt-6 !mb-2.5 pb-1">
        {children}
      </h2>
    ),
    h3: ({ children }: { children?: React.ReactNode }) => (
      <h3 className="text-sm font-bold text-gray-900 dark:text-gray-100 !mt-3 !mb-1">
        {children}
      </h3>
    ),
    p: ({ children }: { children?: React.ReactNode }) => {
      // eslint-disable-next-line react-hooks/rules-of-hooks -- react-markdown renders this lowercase `p` override as a component, so the hook is legal
      const isInsideList = useContext(InsideListContext);
      if (isInsideList) {
        return <span className="inline leading-relaxed">{children}</span>;
      }

      const rawText = extractTextContent(children);
      const match = isSplit ? findMatchingSuggestion(rawText) : null;
      const isActive = match && match.suggestion.id === activeSuggestionId;
      const isAccepted = match ? match.suggestion.status === "accepted" : false;

      if (match && isSplit) {
        const highlightClasses = isActive
          ? "bg-cyan-500/10 dark:bg-cyan-950/40 ring-1 ring-cyan-500/40 rounded-lg -mx-2 px-2 py-1 font-medium text-gray-900 dark:text-gray-100 shadow-xs"
          : isAccepted
          ? "bg-emerald-500/5 dark:bg-emerald-950/20 border-l-2 border-emerald-500 rounded-r-md -mx-2 pl-2 pr-2 py-0.5 text-gray-900 dark:text-gray-100"
          : "hover:bg-cyan-500/5 rounded -mx-1 px-1";

        return (
          <p
            id={isActive ? `change-highlight-${match.suggestion.id}` : undefined}
            onClick={() => setActiveSuggestionId(match.suggestion.id)}
            className={`text-sm leading-relaxed text-gray-700 dark:text-gray-300 !my-1.5 whitespace-pre-line cursor-pointer transition-all duration-200 ${highlightClasses}`}
            title={`Change ${match.index + 1}${isAccepted ? " (Accepted)" : ""}`}
          >
            {children}
          </p>
        );
      }

      return (
        <p className="text-sm leading-relaxed text-gray-700 dark:text-gray-300 !my-1.5 whitespace-pre-line">
          {children}
        </p>
      );
    },
    ul: ({ children }: { children?: React.ReactNode }) => (
      <ul className="list-disc !pl-5 space-y-2 !my-2.5 text-sm text-gray-700 dark:text-gray-300">
        {children}
      </ul>
    ),
    li: ({ children }: { children?: React.ReactNode }) => {
      const rawText = extractTextContent(children);
      const match = isSplit ? findMatchingSuggestion(rawText) : null;
      const isActive = match && match.suggestion.id === activeSuggestionId;
      const isAccepted = match ? match.suggestion.status === "accepted" : false;

      const innerContent = (
        <InsideListContext.Provider value={true}>
          {children}
        </InsideListContext.Provider>
      );

      if (match && isSplit) {
        const highlightClasses = isActive
          ? "bg-cyan-500/10 dark:bg-cyan-950/40 ring-1 ring-cyan-500/40 rounded-lg -mx-2 px-2 py-1 font-medium text-gray-900 dark:text-gray-100 shadow-xs"
          : isAccepted
          ? "bg-emerald-500/5 dark:bg-emerald-950/20 border-l-2 border-emerald-500 rounded-r-md -mx-2 pl-2 pr-2 py-0.5 text-gray-900 dark:text-gray-100"
          : "hover:bg-cyan-500/5 rounded -mx-1 px-1";

        return (
          <li
            id={isActive ? `change-highlight-${match.suggestion.id}` : undefined}
            onClick={() => setActiveSuggestionId(match.suggestion.id)}
            className={`leading-relaxed cursor-pointer transition-all duration-200 ${highlightClasses}`}
            title={`Change ${match.index + 1}${isAccepted ? " (Accepted)" : ""}`}
          >
            {innerContent}
          </li>
        );
      }

      return (
        <li className="leading-relaxed pl-0.5">
          {innerContent}
        </li>
      );
    },
    strong: ({ children }: { children?: React.ReactNode }) => (
      <strong className="font-semibold text-gray-900 dark:text-gray-100">
        {children}
      </strong>
    ),
  });

  const renderMarkdownCanvas = (isSplit = false) => (
    <div
      className={`prose prose-emerald dark:prose-invert max-w-none resume-prose ${proseFontSizeClass} pb-4`}
      style={formatStyles}
      data-format-spec={formatSpec ? JSON.stringify(formatSpec) : undefined}
    >
      {documentSections.map((section, idx) => {
        const isActive = isSectionActive(section.id, effectiveActiveSectionId);
        const hasId = Boolean(section.id);
        const sectionClassName = hasId
          ? isActive
            ? "border-l-4 border-cyan-500 pl-3 bg-cyan-500/10 dark:bg-cyan-950/20 rounded-r-xl transition-all duration-300 my-2 cursor-pointer"
            : "border-l-4 border-transparent pl-3 transition-all duration-300 rounded-r-xl my-2 cursor-pointer hover:bg-cyan-500/5"
          : "my-2";

        return (
          <div
            key={section.key || `${section.id || "sec"}-${idx}`}
            id={section.id}
            data-section-id={section.id}
            onClick={() => {
              if (section.id) {
                handleActiveSectionChange(section.id);
              }
            }}
            className={sectionClassName}
          >
            <ReactMarkdown components={getMarkdownComponents(isSplit)}>
              {section.content}
            </ReactMarkdown>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="resume-output-container bg-[#F4F1EA] dark:bg-[#161B22] transition-all duration-300 rounded-2xl p-4 sm:p-6 shadow-[5px_5px_0px_#1C2028] border-2 border-[#1C2028]">
      {/* Top Header & Layout Controls */}
      <div className="flex justify-between items-center mb-6 flex-wrap gap-3 border-b-2 border-[#1C2028] pb-4">
        <div className="flex items-center gap-3">
          <h2 className="text-xl sm:text-2xl font-mono font-bold text-[#1C2028] dark:text-[#FAF7F0]">
            TAILORED RESUME
          </h2>
          {hasSuggestions && (
            <div className="flex rounded-xl bg-[#FAF7F0] dark:bg-[#1C2028] p-1 border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] gap-1">
              <button
                type="button"
                onClick={() => {
                  setUserToggledLayout(true);
                  setViewLayout("cockpit");
                }}
                className={`px-4 py-2 min-h-[44px] text-xs font-mono font-bold rounded-lg transition-all neo-btn ${
                  viewLayout === "cockpit"
                    ? "bg-[#B8320A] text-white border-1.5 border-[#1C2028] shadow-[1px_1px_0px_#1C2028]"
                    : "text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white"
                }`}
              >
                ⚡ Overview &amp; Diff ({effectiveSuggestions.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserToggledLayout(true);
                  setViewLayout("document");
                }}
                className={`px-4 py-2 min-h-[44px] text-xs font-mono font-bold rounded-lg transition-all neo-btn ${
                  viewLayout === "document"
                    ? "bg-[#B8320A] text-white border-1.5 border-[#1C2028] shadow-[1px_1px_0px_#1C2028]"
                    : "text-gray-800 dark:text-gray-200 hover:text-black dark:hover:text-white"
                }`}
              >
                📄 Full Document
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {showDownload && (
            <ResumeDownloadButton
              markdownContent={displayResume}
              jobTitle={downloadJobTitle}
              variant="buttons"
              resumeId={resumeId}
              source="resume_detail"
              section="output"
            />
          )}
          <CopyButton text={displayResume} resumeId={resumeId} source="resume_detail" section="output" />
        </div>
      </div>

      {/* LIVE BEFORE → POST-CHANGES MATCH SCORE BAR (updates in real time per accepted change) */}
      {(() => {
        const substantive = effectiveSuggestions.filter(
          (s) =>
            s.originalText &&
            s.suggestedText &&
            s.originalText.trim().toLowerCase() !== s.suggestedText.trim().toLowerCase()
        );
        const totalSubstantive = substantive.length;
        const acceptedSubstantive = substantive.filter((s) => s.status === "accepted").length;
        const totalDelta = Math.max(0, matchScore - beforeScore);
        const heuristicBoost =
          totalSubstantive > 0
            ? Math.round((acceptedSubstantive / totalSubstantive) * totalDelta)
            : totalDelta;
        const livePostScore =
          deterministicPostScore !== null
            ? deterministicPostScore
            : Math.min(100, Math.round(beforeScore + heuristicBoost));
        const liveBoost = livePostScore - beforeScore;

        return (
          <div className="neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 sm:gap-5">
              <div>
                <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#4B5563]">
                  Previous Match Score
                </span>
                <span className="font-mono text-lg sm:text-xl font-extrabold text-[#374151]">
                  {beforeScore}%
                </span>
              </div>

              <span className="font-mono text-lg font-extrabold text-[#B8320A]" aria-hidden="true">
                →
              </span>

              <div>
                <span className="block font-mono text-[10px] font-bold uppercase tracking-wider text-[#065F46]">
                  {!isUnlocked ? "Projected Match Score (Unlock All)" : "Post-Changes Score (Live)"}
                </span>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono text-lg sm:text-xl font-extrabold text-[#065F46]">
                    {livePostScore}%
                  </span>
                  {liveBoost > 0 && (
                    <span className="px-2 py-0.5 rounded bg-[#065F46] text-white font-mono text-xs font-bold border border-[#1C2028]">
                      +{liveBoost}%
                    </span>
                  )}
                  {liveBoost < 0 && (
                    <span className="px-2 py-0.5 rounded bg-[#991B1B] text-white font-mono text-xs font-bold border border-[#1C2028]">
                      {liveBoost}% (below original)
                    </span>
                  )}
                  {noScoreChangeOnToggle && (
                    <span className="px-2 py-0.5 rounded bg-white text-[#374151] font-mono text-[11px] font-bold border border-[#1C2028]">
                      No score change
                    </span>
                  )}
                </div>
              </div>
            </div>

            {totalSubstantive > 0 && (
              <div className="text-xs font-sans text-[#374151]">
                <strong className="font-mono text-[#1C2028]">
                  {acceptedSubstantive}/{totalSubstantive}
                </strong>{" "}
                changes accepted
                {livePostScore < matchScore && (
                  <span className="ml-1.5 font-mono text-[11px] text-[#4B5563]">
                    (up to <strong>{matchScore}%</strong> if all applied)
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* VIEW MODE 1: SIDE-BY-SIDE REVIEW COCKPIT */}
      {viewLayout === "cockpit" && hasSuggestions ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Reviewer Panel (Sticky on desktop) */}
          <div className="xl:col-span-5 space-y-4 xl:sticky xl:top-20">
            <ResumeSuggestionReviewer
              originalResume={originalResume || displayResume}
              suggestions={effectiveSuggestions}
              onSuggestionsChange={handleSuggestionsUpdate}
              isUnlocked={isUnlocked}
              onUnlockRequest={onUnlockRequest}
              beforeScore={beforeScore}
              matchScore={matchScore}
              livePostScoreOverride={deterministicPostScore}
              noScoreChange={noScoreChangeOnToggle}
              activeSuggestionId={activeSuggestionId}
              onActiveSuggestionChange={setActiveSuggestionId}
              sectionGroups={sectionGroups}
              onSectionGroupsChange={onSectionGroupsChange}
              activeSectionId={effectiveActiveSectionId}
              onActiveSectionChange={handleActiveSectionChange}
              resumeAST={resumeAST}
              resumeId={resumeId}
              userId={userId}
              accessToken={accessToken}
              sessionId={sessionId}
            />
          </div>

          {/* Right Live Resume Canvas */}
          <div className="xl:col-span-7 flex flex-col">
            <div className="flex items-center justify-between pb-3 mb-3 px-1 border-b-2 border-[#1C2028] text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-mono font-bold text-[#1C2028] dark:text-[#FAF7F0] flex items-center gap-1.5">
                  <span>📄</span>
                  <span>LIVE DOCUMENT PREVIEW</span>
                </span>
                <span
                  data-testid="live-sync-badge"
                  className="neo-tag inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold bg-[#10B981]/20 text-[#065F46] dark:text-[#34D399] border border-[#1C2028]"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#10B981] animate-pulse" />
                  {acceptedCount > 0
                    ? `${acceptedCount} change${acceptedCount === 1 ? "" : "s"} applied`
                    : "Original version"}
                </span>
              </div>
              <span className="text-[11px] font-mono text-gray-600 dark:text-gray-400">
                Live sync
              </span>
            </div>
            <div className="bg-white dark:bg-[#0D1117] p-6 sm:p-10 rounded-xl border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] transition-all">
              {renderMarkdownCanvas(true)}
            </div>
          </div>
        </div>
      ) : (
        /* VIEW MODE 2: FULL DOCUMENT VIEW */
        <div className="bg-white dark:bg-[#0D1117] p-6 sm:p-10 rounded-xl border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028]">
          {!isUnlocked && Array.isArray(segments) && segments.length > 0 ? (
            <div className="space-y-4">
              {segments.map((seg, idx) =>
                (seg.type === "text" || seg.type === "unlocked") && seg.text ? (
                  <div key={idx} className="whitespace-pre-wrap text-sm font-sans text-[#1C2028] leading-relaxed">
                    {seg.text}
                  </div>
                ) : (
                  <div
                    key={idx}
                    aria-label="Locked tailored section preview"
                    className="p-4 rounded-xl border border-[#1C2028]/20 bg-[#FAF7F0] space-y-2 select-none"
                  >
                    {Array.from({
                      length: Math.min(5, (seg.type === "locked" ? seg.placeholderLines || seg.count : undefined) || 3),
                    }).map((_, lineIdx) => (
                      <div
                        key={lineIdx}
                        className="h-3 rounded bg-[#1C2028]/15 blur-[1.5px]"
                        style={{ width: `${72 + ((lineIdx * 13) % 24)}%` }}
                      />
                    ))}
                    <p className="text-[11px] font-mono font-bold text-[#4B5563] pt-1">
                      🔒 Tailored bullet locked on Free Starter — unlock with any pass.
                    </p>
                  </div>
                )
              )}
            </div>
          ) : (
            renderMarkdownCanvas(false)
          )}
        </div>
      )}

      {/* Persistent mobile sticky Export / Unlock CTA bar (ART-079 + ART-110) */}
      {(showDownload || !isUnlocked) && (
        <div
          className="md:hidden sticky bottom-20 z-30 mt-4 p-2.5 rounded-xl bg-[#FAF7F0]/95 backdrop-blur-sm border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] flex items-center justify-between gap-2"
          style={{ paddingBottom: "calc(0.625rem + env(safe-area-inset-bottom, 0px))" }}
        >
          {isUnlocked && showDownload ? (
            <>
              <span className="text-xs font-mono font-bold text-[#1C2028]">Export Ready:</span>
              <ResumeDownloadButton
                markdownContent={displayResume}
                jobTitle={downloadJobTitle}
                variant="buttons"
                resumeId={resumeId}
                source="resume_detail"
                section="mobile_sticky"
              />
            </>
          ) : (
            <>
              <span className="text-xs font-mono font-bold text-[#1C2028]">
                Ready to export full PDF &amp; DOCX?
              </span>
              <button
                type="button"
                onClick={() => onUnlockRequest?.()}
                className="min-h-[44px] px-4 py-2 rounded-lg bg-[#B8320A] text-white font-mono text-xs font-bold border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] shrink-0"
              >
                Unlock Full Exports
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};

export default TailoredResumeOutput;
