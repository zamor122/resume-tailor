"use client";

import { useState, useEffect, useRef } from "react";
import type { ElicitationFact, ElicitationQuestion } from "@/app/types/elicitation";
import { useGamification } from "@/app/contexts/GamificationContext";
import {
  getSavedElicitationAnswers,
  saveElicitationAnswers,
  normalizeElicitationKey,
} from "@/app/utils/elicitation";

interface ElicitationPanelProps {
  isOpen: boolean;
  questions: ElicitationQuestion[];
  jobTitle?: string | null;
  fallbackReason?: string | null;
  /** Called with the facts the user actually supplied. Skipped questions are omitted. */
  onComplete: (facts: ElicitationFact[]) => void;
  /** Called when the user skips everything — the resume is tailored as it is today. */
  onSkipAll: () => void;
}

/**
 * "A few things your resume didn't say" — one plain-language screen shown after
 * the job is known, before tailoring.
 *
 * Every question is optional and has a visible Skip. The user's own words are the
 * only source of any number; we never invent, round, or strengthen an answer.
 */
export default function ElicitationPanel({
  isOpen,
  questions,
  jobTitle,
  fallbackReason,
  onComplete,
  onSkipAll,
}: ElicitationPanelProps) {
  const { playSfx, awardXp } = useGamification();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [skipped, setSkipped] = useState<Record<string, boolean>>({});
  const [rememberedKeys, setRememberedKeys] = useState<Set<string>>(new Set());
  const hasAwardedXpRef = useRef<boolean>(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const persistCurrentAnswers = () => {
    const partialFacts: ElicitationFact[] = questions
      .filter((q) => !skipped[q.id])
      .map((q) => ({ question: q.question, answer: (answers[q.id] || "").trim() }))
      .filter((f) => f.answer.length > 0);
    if (partialFacts.length > 0) {
      saveElicitationAnswers(partialFacts);
    }
  };

  // Pre-populate answers + lock background scroll + Escape & focus trap when open (ART-078)
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const previousFocus = document.activeElement as HTMLElement | null;
    requestAnimationFrame(() => {
      const firstInput = dialogRef.current?.querySelector<HTMLElement>(
        "button, textarea, input, [tabindex]:not([tabindex='-1'])"
      );
      firstInput?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        persistCurrentAnswers();
        onSkipAll();
        return;
      }
      if (e.key === "Tab" && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            "button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])"
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || questions.length === 0) return;
    const saved = getSavedElicitationAnswers();
    const initial: Record<string, string> = {};
    const remembered = new Set<string>();

    for (const q of questions) {
      const key = normalizeElicitationKey(q.question);
      if (saved[key]) {
        initial[q.id] = saved[key];
        remembered.add(q.id);
      }
    }

    if (Object.keys(initial).length > 0) {
      setAnswers((prev) => ({ ...initial, ...prev }));
      setRememberedKeys(remembered);
    }
  }, [isOpen, questions]);

  if (!isOpen) return null;

  const handleSkipQuestion = (id: string) => {
    playSfx("click");
    setAnswers((prev) => ({ ...prev, [id]: "" }));
    setSkipped((prev) => ({ ...prev, [id]: true }));
  };

  const handleComplete = () => {
    playSfx("success");
    const facts: ElicitationFact[] = questions
      .filter((q) => !skipped[q.id])
      .map((q) => ({ question: q.question, answer: (answers[q.id] || "").trim() }))
      .filter((f) => f.answer.length > 0);

    // Save answered facts into history for future tailoring
    if (facts.length > 0) {
      saveElicitationAnswers(facts);
      if (!hasAwardedXpRef.current) {
        hasAwardedXpRef.current = true;
        const dedupeKey = `elicitation_${questions.map((q) => q.id).sort().join("_")}`;
        awardXp(30, "Added Specific Metrics (+30 XP)", dedupeKey);
      }
    }
    onComplete(facts);
  };


  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="elicitation-heading"
      className="fixed inset-0 z-50 flex items-end sm:items-start justify-center overflow-y-auto overscroll-contain bg-black/60 backdrop-blur-xs p-0 sm:p-6"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-2xl sm:my-8 min-h-[100dvh] sm:min-h-0 flex flex-col neo-box bg-[#FAF7F0] border-0 sm:border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-none sm:rounded-xl text-[#1C2028]"
      >
        <div className="p-5 sm:p-8 flex-1">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="neo-tag bg-[#B8320A] text-white text-[10px] px-2 py-0.5 font-mono font-bold uppercase tracking-wider">
                GOOGLE X-Y-Z CALIBRATION
              </span>
              <span className="text-xs font-mono text-gray-600">
                OPTIONAL REFINEMENT
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                persistCurrentAnswers();
                onSkipAll();
              }}
              aria-label="Close calibration modal"
              className="min-h-[44px] min-w-[44px] shrink-0 flex items-center justify-center rounded-lg border-2 border-[#1C2028] bg-white hover:bg-[#F4F1EA] text-[#1C2028]"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <h2 id="elicitation-heading" className="text-xl sm:text-2xl font-mono font-bold text-[#1C2028]">
            A Few Things Your Resume Didn&apos;t Say
          </h2>
          {jobTitle ? (
            <p className="mt-1 text-xs font-mono text-gray-600">
              Target role: <span className="font-bold text-[#1C2028]">{jobTitle}</span>
            </p>
          ) : null}
          {fallbackReason && (
            <p className="mt-2 p-2.5 rounded-lg bg-[#FFFBEB] border border-[#F59E0B] text-xs font-sans text-[#92400E]">
              Notice: Using general metric prompts ({fallbackReason}). Every question remains optional.
            </p>
          )}
          <p className="mt-3 text-xs sm:text-sm text-gray-700 leading-relaxed font-sans">
            Recruiters look for concrete outcomes (revenue, speed, latency, users). Answer only what you know—we will weave your real metrics into the bullets with zero fabrication.
          </p>

          <div className="mt-6 space-y-4">
            {questions.map((q, index) => {
              const isSkipped = skipped[q.id];
              return (
                <div key={q.id} className="neo-box bg-[#F4F1EA] p-4 border border-[#1C2028] shadow-[2px_2px_0px_#1C2028] rounded-lg">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor={`elicit-${q.id}`}
                        className="text-xs sm:text-sm font-mono font-bold text-[#1C2028]"
                      >
                        {index + 1}. {q.question}
                      </label>
                      {rememberedKeys.has(q.id) && (
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="neo-tag bg-[#10B981] text-white text-[9px] px-1.5 py-0.2 font-mono font-bold">
                            ✓ SAVED ANSWER REPOPULATED
                          </span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSkipQuestion(q.id)}
                      className="shrink-0 min-h-[44px] min-w-[44px] px-3 py-2 rounded text-xs font-mono font-bold text-gray-700 hover:text-[#1C2028] hover:bg-white border border-[#1C2028]/25 hover:border-[#1C2028] transition-all"
                    >
                      Skip
                    </button>
                  </div>
                  {isSkipped ? (
                    <p className="mt-2 text-xs font-mono italic text-gray-500">
                      Skipped — nothing will be modified for this item.
                    </p>
                  ) : (
                    <textarea
                      id={`elicit-${q.id}`}
                      value={answers[q.id] || ""}
                      onChange={(e) =>
                        setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))
                      }
                      rows={2}
                      placeholder="Optional — e.g., '10,000 users', 'cut load times by 40%', 'led 4 engineers'"
                      className="mt-2.5 w-full rounded-lg border-2 border-[#1C2028] bg-white p-2.5 text-xs sm:text-sm text-[#1C2028] placeholder:text-gray-500 font-mono shadow-[2px_2px_0px_#1C2028] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#1C2028]"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div
          className="sticky bottom-0 z-10 bg-[#FAF7F0]/95 backdrop-blur-xs px-5 sm:px-8 py-3.5 border-t-2 border-[#1C2028] flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5"
          style={{ paddingBottom: "calc(0.875rem + env(safe-area-inset-bottom, 0px))" }}
        >
          <button
            type="button"
            onClick={() => {
              playSfx("click");
              persistCurrentAnswers();
              onSkipAll();
            }}
            className="min-h-[44px] px-3 py-2 text-xs font-mono font-bold text-[#374151] hover:text-[#1C2028] underline transition-colors"
          >
            Skip these — tailor directly
          </button>
          <button
            type="button"
            onClick={handleComplete}
            className="neo-btn min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#B8320A] hover:bg-[#991B1B] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider text-white border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] active:translate-x-[1px] active:translate-y-[1px]"
          >
            <span>⚡ WEAVE MY METRICS</span>
            <span className="bg-black/30 text-white text-[10px] px-1.5 py-0.5 rounded-sm ml-2">+30 XP</span>
          </button>
        </div>
      </div>
    </div>
  );
}
