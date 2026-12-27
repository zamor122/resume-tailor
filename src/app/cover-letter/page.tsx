"use client";

import React, { useState } from "react";
import Link from "next/link";
import TierSelectionModal from "@/app/components/TierSelectionModal";

export default function CoverLetterPage() {
  const [resumeText, setResumeText] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [tone, setTone] = useState<"direct" | "warm" | "executive">("direct");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTierModal, setShowTierModal] = useState(false);
  const [result, setResult] = useState<{
    isUnlocked: boolean;
    opening: string;
    paragraphs: string[];
    closing: string | null;
    fullText?: string;
    lockedParagraphCount?: number;
    honestyNotice: string;
  } | null>(null);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch("/api/cover-letter/generate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resumeText, jobDescription, tone }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to generate cover letter");
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
              ZERO-FABRICATION COVER LETTER
            </span>
            <span className="text-xs font-mono text-gray-600">
              Included with every All-Access Pass
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-mono font-extrabold text-[#1C2028]">
            Honest Cover Letter Builder
          </h1>
          <p className="text-sm font-sans text-[#374151]">
            Generates a concise cover letter strictly grounded in employers, tools, and metrics already on your resume—never inventing metrics or placeholders like [X%].
          </p>
        </div>

        <form onSubmit={handleGenerate} className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-4">
          <div>
            <label htmlFor="cl-resume" className="block text-xs font-mono font-bold uppercase mb-1.5">
              Your Resume Text
            </label>
            <textarea
              id="cl-resume"
              rows={6}
              required
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              placeholder="Paste your resume text here..."
              className="w-full p-3 text-sm border-2 border-[#1C2028] rounded-lg bg-[#FAF7F0] font-sans"
            />
          </div>

          <div>
            <label htmlFor="cl-jd" className="block text-xs font-mono font-bold uppercase mb-1.5">
              Target Job Description
            </label>
            <textarea
              id="cl-jd"
              rows={5}
              required
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the target job description..."
              className="w-full p-3 text-sm border-2 border-[#1C2028] rounded-lg bg-[#FAF7F0] font-sans"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="cl-tone" className="text-xs font-mono font-bold uppercase">
                Tone:
              </label>
              <select
                id="cl-tone"
                value={tone}
                onChange={(e) => setTone(e.target.value as "direct" | "warm" | "executive")}
                className="px-3 py-2 text-xs font-mono border-2 border-[#1C2028] rounded bg-white"
              >
                <option value="direct">Direct &amp; Concise</option>
                <option value="warm">Warm &amp; Collaborative</option>
                <option value="executive">Executive</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="neo-btn min-h-[44px] px-6 py-3 bg-[#B8320A] text-white font-mono font-bold text-sm uppercase border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] disabled:opacity-50"
            >
              {loading ? "Generating..." : "Generate Cover Letter"}
            </button>
          </div>
          {error && <p className="text-xs font-mono font-bold text-[#B91C1C]">{error}</p>}
        </form>

        {result && (
          <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-bold text-[#065F46]">
                {result.honestyNotice}
              </span>
              {result.fullText && (
                <button
                  type="button"
                  onClick={() => navigator.clipboard?.writeText(result.fullText || "")}
                  className="neo-btn px-3 py-1.5 text-xs font-mono font-bold bg-[#FAF7F0] border border-[#1C2028]"
                >
                  Copy Full Letter
                </button>
              )}
            </div>

            <div className="space-y-3 text-sm font-sans leading-relaxed text-[#1C2028]">
              <p>{result.opening}</p>
              {result.paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
              {result.closing && <p>{result.closing}</p>}
            </div>

            {!result.isUnlocked && (
              <div className="p-4 rounded-lg bg-[#FFF7ED] border-2 border-[#B8320A] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-sans text-[#1C2028]">
                  <strong>Opening preview shown ({result.lockedParagraphCount ?? 3} closing paragraphs locked).</strong> Unlock the full letter with any All-Access Pass — cover letter is included with every pass, no add-on needed.
                </p>
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowTierModal(true)}
                    className="neo-btn min-h-[44px] px-4 py-2 text-xs font-mono font-bold uppercase bg-[#B8320A] text-white border border-[#1C2028]"
                  >
                    Unlock Full Letter
                  </button>
                  <Link href="/pricing" className="min-h-[44px] inline-flex items-center px-3 py-2 text-xs font-mono font-bold underline">
                    View Passes
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4 text-sm font-sans text-[#374151] leading-relaxed">
          <h2 className="text-xl font-mono font-bold text-[#1C2028]">
            How Zero-Fabrication Cover Letters Outperform Generic AI Letters
          </h2>
          <p>
            Hiring managers immediately recognize generic template cover letters stuffed with empty adjectives like &ldquo;passionate self-starter&rdquo; or vague claims unsupported by your work history. Worse, many AI writers hallucinate management experience, revenue numbers, or domain tools that contradict the attached resume and trigger tough questions in screening calls.
          </p>
          <p>
            Our grounded cover letter builder extracts only concrete outcomes, tools, credentials, and scope already verified inside your uploaded resume, maps them directly to the target posting&apos;s top priorities, and generates three focused paragraphs you can read aloud naturally: an opening thesis linking your role trajectory to the employer&apos;s mission, an evidence core citing verified achievements, and a direct closing CTA.
          </p>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Picking the Right Tone for Your Role
          </h3>
          <ul className="list-disc pl-5 space-y-1.5">
            <li><strong>Direct (Engineering, Ops &amp; Product):</strong> Short factual sentences emphasizing systems delivered, metrics improved, and speed-to-impact.</li>
            <li><strong>Warm (Healthcare, Education, CS &amp; Coaching):</strong> People-first clarity highlighting patient/client care, cross-team collaboration, and stakeholder communication.</li>
            <li><strong>Executive (Director, VP &amp; Principal):</strong> Strategic framing focused on organizational scope, multi-quarter outcomes, and cross-functional governance.</li>
          </ul>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Matching Job Posting Priorities Without Repeating Your Resume Verbatim
          </h3>
          <p>
            An effective cover letter complements your chronological resume rather than acting as a copy-pasted bullet dump. We highlight the top two to three requirements from the job description that match verified wins from your recent roles, preserve exact dates, certifications, and software proficiencies without guessing unconfirmed metrics, and format plain readable text ready to paste directly into Greenhouse, Lever, or Workday application forms.
          </p>
          <p>
            Full cover letter generation is included with every All-Access Pass — from the $9 7-day Sprint to the $79 Career Bundle — alongside unlimited resume tailoring, Futureproof AI, LinkedIn Review, and PDF/DOCX downloads for your chosen period. No add-on, no upsell at checkout.
          </p>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Frequently Asked Questions About Grounded Cover Letters
          </h3>
          <p>
            Every draft avoids robotic transitions (&ldquo;I am writing to express my enthusiastic interest&rdquo;), keeps length under 300 readable words so busy hiring managers skim key proof points effortlessly, and preserves exact dates, employer names, and credentials verified from your resume. Review our <Link href="/pricing" className="underline font-bold text-[#1C2028]">one-time passes</Link> or audit your core resume first on the <Link href="/free-audit" className="underline font-bold text-[#1C2028]">Free ATS Audit</Link> page.
          </p>
        </section>
      </div>
      <TierSelectionModal isOpen={showTierModal} onClose={() => setShowTierModal(false)} />
    </div>
  );
}
