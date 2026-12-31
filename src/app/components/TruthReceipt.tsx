"use client";
import React from "react";

export interface TruthReceiptProps {
  beforeScore?: number | null;
  matchScore?: number | null;
  rubricVersion?: string | null;
  modelVersion?: string | null;
  inputHash?: string | null;
  matchedKeywords?: string[];
  missingKeywords?: string[];
  className?: string;
}

/** Visible reproducibility receipt (ART-174): same input, same score. */
export default function TruthReceipt({
  beforeScore,
  matchScore,
  rubricVersion,
  modelVersion,
  inputHash,
  matchedKeywords = [],
  missingKeywords = [],
  className = "",
}: TruthReceiptProps) {
  const unchanged =
    beforeScore != null && matchScore != null && beforeScore === matchScore;
  // An unchanged score must always be explained, even if receipt metadata is absent.
  if (!rubricVersion && !modelVersion && !inputHash && !(unchanged && missingKeywords.length > 0)) return null;
  return (
    <section
      data-testid="truth-receipt"
      className={`bg-white border-2 border-[#1C2028] rounded-xl p-4 space-y-2 shadow-[3px_3px_0px_#1C2028] ${className}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="neo-tag bg-[#1C2028] text-white text-[10px] font-mono font-bold px-2 py-0.5 border border-[#1C2028]">
          TRUTH RECEIPT
        </span>
        <span className="text-xs font-mono font-bold text-[#1C2028]">
          Same input → same score. Run it again, get this result.
        </span>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-gray-700">
        {beforeScore != null && matchScore != null && (
          <div><dt className="font-bold">Score</dt><dd>{beforeScore}% → {matchScore}%</dd></div>
        )}
        {rubricVersion && <div><dt className="font-bold">Rubric</dt><dd>{rubricVersion}</dd></div>}
        {modelVersion && <div><dt className="font-bold">Model</dt><dd className="break-all">{modelVersion}</dd></div>}
        {inputHash && <div><dt className="font-bold">Input hash</dt><dd>{inputHash.slice(0, 8)}…</dd></div>}
      </dl>
      {unchanged && missingKeywords.length > 0 && (
        <p className="text-xs font-mono leading-relaxed text-[#92400E]">
          Why the score stayed at {matchScore}%: rewrites cannot invent missing
          evidence. Not evidenced yet — add only if true:{" "}
          <strong>{missingKeywords.slice(0, 8).join(", ")}</strong>. We refused
          to stuff these in.
        </p>
      )}
      {matchedKeywords.length > 0 && (
        <p className="text-xs font-mono text-[#065F46]">
          Evidenced in your resume: {matchedKeywords.slice(0, 8).join(", ")}
        </p>
      )}
    </section>
  );
}
