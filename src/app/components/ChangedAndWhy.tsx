"use client";

import React, { useMemo, useState, useEffect } from "react";
import type { ResumeSuggestion } from "@/app/agent/state";
import { isSubstantiveChange } from "@/app/utils/resumeReassemble";
import { plainEnglishReason } from "@/app/utils/changeReason";
import { allocateScoreDeltas, isTrivialRewrite, sortSuggestionsRecentFirst } from "@/app/utils/changeQuality";
import {
  resolveSuggestionAddedKeywords,
  persistSuggestionReaction,
  type SuggestionReaction,
} from "@/app/utils/addedKeywordTracker";
import { containsLockedPlaceholder } from "@/app/utils/gatingSanitizer";
import AddedKeywordReactionBanner from "./AddedKeywordReactionBanner";
import TruthReceipt from "./TruthReceipt";

export interface ChangedAndWhyProps {
  suggestions?: ResumeSuggestion[];
  originalResume?: string;
  resumeId?: string;
  userId?: string;
  accessToken?: string;
  sessionId?: string | null;
  onSuggestionsChange?: (suggestions: ResumeSuggestion[]) => void;
  onUnlockRequest?: () => void;
  className?: string;
  beforeScore?: number | null;
  matchScore?: number | null;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  rubricVersion?: string | null;
  modelVersion?: string | null;
  inputHash?: string | null;
}

interface ShownChange {
  id: string;
  section?: string;
  before: string;
  after: string;
  isLocked: boolean;
  reason: string | null;
  addedMissingKeywords: string[];
  reaction?: SuggestionReaction;
  status?: string;
  scoreDeltaPoints?: number;
}

/**
 * "Here's what we changed, and why" — the primary result view.
 *
 * A two-column before/after of the user's own bullets with a one-line,
 * plain-English reason under each change, plus transparent awareness + reactions
 * whenever missing JD keywords were newly added.
 */
export default function ChangedAndWhy({
  suggestions = [],
  originalResume,
  resumeId,
  userId,
  accessToken,
  sessionId,
  onSuggestionsChange,
  onUnlockRequest,
  className = "",
  beforeScore,
  matchScore,
  matchedKeywords = [],
  missingKeywords = [],
  rubricVersion,
  modelVersion,
  inputHash,
}: ChangedAndWhyProps) {
  const [localReactions, setLocalReactions] = useState<Record<string, SuggestionReaction>>({});
  const [localStatuses, setLocalStatuses] = useState<Record<string, string>>({});

  // Sync any persisted reactions from incoming suggestions
  useEffect(() => {
    const seeded: Record<string, SuggestionReaction> = {};
    for (const s of suggestions || []) {
      if (s.reaction) seeded[s.id] = s.reaction;
    }
    if (Object.keys(seeded).length > 0) {
      setLocalReactions((prev) => ({ ...seeded, ...prev }));
    }
  }, [suggestions]);

  const changes = useMemo<ShownChange[]>(() => {
    const totalDelta = beforeScore != null && matchScore != null ? matchScore - beforeScore : 0;
    const reconciled = allocateScoreDeltas(
      sortSuggestionsRecentFirst(suggestions || []),
      totalDelta
    );
    return reconciled
      .filter((s) => isSubstantiveChange(s.originalText, s.suggestedText) && !isTrivialRewrite(s))
      .map((s) => {
        const after = (s.suggestedText || "").trim();
        const isLocked = Boolean(
          (s as { isLocked?: boolean }).isLocked || containsLockedPlaceholder(after)
        );
        return {
          id: s.id,
          section: s.section,
          before: (s.originalText || "").trim(),
          after,
          isLocked,
          reason: plainEnglishReason(s),
          addedMissingKeywords: resolveSuggestionAddedKeywords(s, originalResume),
          reaction: localReactions[s.id] ?? s.reaction,
          status: localStatuses[s.id] ?? s.status,
          scoreDeltaPoints: s.scoreDeltaPoints,
        };
      });
  }, [suggestions, originalResume, localReactions, localStatuses, beforeScore, matchScore]);

  const handleReact = (change: ShownChange, reaction: SuggestionReaction) => {
    setLocalReactions((prev) => ({ ...prev, [change.id]: reaction }));
    if (onSuggestionsChange) {
      onSuggestionsChange(
        (suggestions || []).map((s) => (s.id === change.id ? { ...s, reaction } : s))
      );
    }
    void persistSuggestionReaction({
      resumeId,
      suggestionId: change.id,
      reaction,
      addedKeywords: change.addedMissingKeywords,
      userId,
      accessToken,
      sessionId,
    });
  };

  const handleStatus = (change: ShownChange, status: "accepted" | "rejected") => {
    setLocalStatuses((prev) => ({ ...prev, [change.id]: status }));
    if (onSuggestionsChange) {
      onSuggestionsChange(
        (suggestions || []).map((s) => (s.id === change.id ? { ...s, status } : s))
      );
    }
  };

  if (changes.length === 0) {
    // Honest no-diffs state (Dec 28 probe): thin/already-aligned resumes can
    // legitimately produce zero rewrites. Show the evidence behind the score
    // instead of a dead end — and never fabricate a change to fill the space.
    const score = matchScore ?? beforeScore;
    return (
      <section data-testid="no-diffs-evidence" className={`neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[5px_5px_0px_#1C2028] p-6 sm:p-8 rounded-2xl space-y-4 ${className}`}>
        <span className="neo-tag bg-[#10B981] text-white text-[10px] font-mono font-bold px-2 py-0.5 border border-[#1C2028]">
          HONEST RESULT — NO REWRITES NEEDED
        </span>
        <h2 className="text-xl sm:text-2xl font-mono font-bold text-[#1C2028]">
          Your resume already matches — here&rsquo;s the evidence
        </h2>
        {score != null && (
          <p className="text-sm font-mono text-gray-800 leading-relaxed">
            Match score <strong>{score}%</strong>
            {beforeScore != null && matchScore != null && beforeScore !== matchScore
              ? <> (from {beforeScore}%)</>
              : null}
            {" "}— scored on how much of the job&rsquo;s required evidence your
            resume already shows. We found no bullet we could truthfully
            improve, and we won't invent experience or metrics to
            manufacture a diff.
          </p>
        )}
        {matchedKeywords.length > 0 && (
          <div>
            <p className="text-xs font-mono font-bold text-[#065F46] mb-2">Already evidenced in your resume:</p>
            <div className="flex flex-wrap gap-1.5">
              {matchedKeywords.slice(0, 12).map((kw) => (
                <span key={kw} className="neo-tag px-2 py-0.5 rounded text-xs font-mono font-bold bg-[#ECFDF5] text-[#065F46] border border-[#10B981]">✓ {kw}</span>
              ))}
            </div>
          </div>
        )}
        {missingKeywords.length > 0 && (
          <div>
            <p className="text-xs font-mono font-bold text-[#B45309] mb-2">Not evidenced yet — add only if true:</p>
            <div className="flex flex-wrap gap-1.5">
              {missingKeywords.slice(0, 12).map((kw) => (
                <span key={kw} className="neo-tag px-2 py-0.5 rounded text-xs font-mono font-bold bg-[#FFFBEB] text-[#B45309] border border-[#F59E0B]">+ {kw}</span>
              ))}
            </div>
          </div>
        )}
        <p className="text-xs sm:text-sm font-mono text-gray-700 leading-relaxed">
          Want a stronger result? Add real bullets with outcomes you can
          defend, then <strong>Re-Tailor This Resume</strong> above — or
          check <strong>Match &amp; Keywords</strong> for the full breakdown.
        </p>
      </section>
    );
  }

  const count = changes.length;

  return (
    <section className={`neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[5px_5px_0px_#1C2028] p-6 sm:p-8 rounded-2xl space-y-6 ${className}`}>
      <header className="space-y-2 border-b-2 border-[#1C2028] pb-4">
        <div className="flex items-center gap-2">
          <span className="neo-tag bg-[#FF5722] text-white text-[10px] font-mono font-bold px-2.5 py-0.5 border border-[#1C2028] shadow-[1px_1px_0px_#1C2028]">
            CHANGE LOG
          </span>
          <span className="neo-tag bg-[#10B981] text-white text-[10px] font-mono font-bold px-2.5 py-0.5 border border-[#1C2028] shadow-[1px_1px_0px_#1C2028]">
            {count} {count === 1 ? "IMPROVEMENT" : "IMPROVEMENTS"}
          </span>
        </div>
        <h2 className="text-xl sm:text-2xl font-mono font-bold text-[#1C2028]">
          Here&rsquo;s What We Changed &amp; Why
        </h2>
        <p className="text-xs sm:text-sm font-mono text-gray-700 leading-relaxed">
          {count} meaningful {count === 1 ? "change" : "changes"} applied. Your original wording on the left, the tailored high-impact version on the right.
        </p>
      </header>
      <TruthReceipt beforeScore={beforeScore} matchScore={matchScore} rubricVersion={rubricVersion} modelVersion={modelVersion} inputHash={inputHash} matchedKeywords={matchedKeywords} missingKeywords={missingKeywords} />
      <ul className="space-y-4">
        {changes.map((change, idx) => (
          <li
            key={change.id}
            className="neo-box bg-[#F4F1EA] border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] p-4 sm:p-5 rounded-xl space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="neo-tag bg-[#1C2028] text-white text-[10px] font-mono font-bold px-2 py-0.5 border border-[#1C2028]">
                {change.section ? change.section.toUpperCase() : `CHANGE 0${idx + 1}`}
              </span>
              <span className="text-[10px] font-mono text-gray-500 font-bold">
                BEFORE / AFTER
                {typeof change.scoreDeltaPoints === "number" && (
                  <> · {change.scoreDeltaPoints > 0 ? `+${change.scoreDeltaPoints}` : "0"} pts of the overall score change</>
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0 bg-white border-2 border-[#1C2028] p-3.5 rounded-lg shadow-[2px_2px_0px_#1C2028]">
                <span className="neo-tag bg-[#E5E0D8] text-[#1C2028] text-[9px] font-mono font-bold px-1.5 py-0.5 mb-2 inline-block border border-[#1C2028]">
                  ORIGINAL
                </span>
                <p className="text-xs sm:text-sm font-mono leading-relaxed text-gray-700 break-words [overflow-wrap:anywhere]">
                  {change.before}
                </p>
              </div>
              {change.isLocked ? (
                <div className="min-w-0 bg-[#FEF3C7] border-2 border-[#1C2028] p-3.5 rounded-lg shadow-[2px_2px_0px_#1C2028] flex flex-col justify-between gap-2.5">
                  <div>
                    <span className="neo-tag bg-[#F59E0B] text-[#1C2028] text-[9px] font-mono font-bold px-1.5 py-0.5 mb-2 inline-block border border-[#1C2028]">
                      🔒 TAILORED (LOCKED)
                    </span>
                    <p className="text-xs sm:text-sm font-mono leading-relaxed text-[#92400E] font-medium break-words [overflow-wrap:anywhere]">
                      {change.after}
                    </p>
                  </div>
                  {onUnlockRequest && (
                    <button
                      type="button"
                      onClick={onUnlockRequest}
                      className="neo-btn self-start px-3 py-1.5 text-[11px] font-mono font-bold uppercase tracking-wider bg-[#FF5722] hover:bg-[#F4511E] text-white border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
                    >
                      Unlock Full Changes →
                    </button>
                  )}
                </div>
              ) : (
                <div className="min-w-0 bg-[#ECFDF5] border-2 border-[#1C2028] p-3.5 rounded-lg shadow-[2px_2px_0px_#1C2028]">
                  <span className="neo-tag bg-[#10B981] text-white text-[9px] font-mono font-bold px-1.5 py-0.5 mb-2 inline-block border border-[#1C2028]">
                    ✓ TAILORED
                  </span>
                  <p className="text-xs sm:text-sm font-mono leading-relaxed text-[#1C2028] font-bold break-words [overflow-wrap:anywhere]">
                    {change.after}
                  </p>
                </div>
              )}
            </div>
            {change.reason && (
              <div className="bg-white border-2 border-[#1C2028] p-2.5 rounded-lg shadow-[2px_2px_0px_#1C2028] flex items-start gap-2">
                <span className="neo-tag bg-[#FF5722] text-white text-[9px] font-mono font-bold px-1.5 py-0.5 shrink-0 border border-[#1C2028]">
                  WHY
                </span>
                <span className="text-xs font-mono font-medium text-[#1C2028] leading-relaxed">
                  {change.reason}
                </span>
              </div>
            )}
            {!change.isLocked && (
              <div className="flex items-center gap-2">
                <button type="button" aria-label="Accept this change" aria-pressed={change.status === "accepted"} onClick={() => handleStatus(change, "accepted")} className={`px-3 py-1.5 text-[11px] font-mono font-bold uppercase border-2 border-[#1C2028] ${change.status === "accepted" ? "bg-[#10B981] text-white" : "bg-white text-[#1C2028]"}`}>✓ Accept</button>
                <button type="button" aria-label="Deny this change" aria-pressed={change.status === "rejected"} onClick={() => handleStatus(change, "rejected")} className={`px-3 py-1.5 text-[11px] font-mono font-bold uppercase border-2 border-[#1C2028] ${change.status === "rejected" ? "bg-[#FF5722] text-white" : "bg-white text-[#1C2028]"}`}>✕ Deny</button>
                {change.status === "rejected" && <span className="text-[11px] font-mono text-gray-600">Denied — your original stays.</span>}
              </div>
            )}
            <AddedKeywordReactionBanner
              addedKeywords={change.addedMissingKeywords}
              reaction={change.reaction}
              onReact={(reaction) => handleReact(change, reaction)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
