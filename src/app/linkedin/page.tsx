"use client";

import React, { useState } from "react";
import Link from "next/link";
import TierSelectionModal from "@/app/components/TierSelectionModal";

export default function LinkedInReviewPage() {
  const [headline, setHeadline] = useState("");
  const [about, setAbout] = useState("");
  const [experienceText, setExperienceText] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showTierModal, setShowTierModal] = useState(false);
  const [review, setReview] = useState<{
    isUnlocked: boolean;
    score: number;
    headlineSuggestions: string[];
    aboutFeedback: string[];
    keywordGaps: string[];
    lockedItemsCount?: number;
  } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setReview(null);
    try {
      const res = await fetch("/api/linkedin/review", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ headline, about, experienceText, targetRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to review LinkedIn text");
      setReview(data);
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
          <span className="neo-tag bg-[#1C2028] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            PASTE-IN LINKEDIN AUDIT
          </span>
          <h1 className="text-2xl sm:text-3xl font-mono font-extrabold text-[#1C2028]">
            LinkedIn Profile Review (No Scraping)
          </h1>
          <p className="text-sm font-sans text-[#374151]">
            Paste your LinkedIn Headline, About, and Experience text directly for recruiter-searchability feedback—we never ask for your LinkedIn password or scrape profile URLs.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="li-role" className="block text-xs font-mono font-bold uppercase mb-1">
                Target Role (Optional)
              </label>
              <input
                id="li-role"
                type="text"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value)}
                placeholder="e.g. Senior Customer Success Manager"
                className="w-full px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
              />
            </div>
            <div>
              <label htmlFor="li-headline" className="block text-xs font-mono font-bold uppercase mb-1">
                Current LinkedIn Headline
              </label>
              <input
                id="li-headline"
                type="text"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Paste your headline text..."
                className="w-full px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
              />
            </div>
          </div>

          <div>
            <label htmlFor="li-about" className="block text-xs font-mono font-bold uppercase mb-1">
              About Section Text
            </label>
            <textarea
              id="li-about"
              rows={4}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder="Paste your LinkedIn About section..."
              className="w-full p-3 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
            />
          </div>

          <div>
            <label htmlFor="li-exp" className="block text-xs font-mono font-bold uppercase mb-1">
              Experience Summary Text
            </label>
            <textarea
              id="li-exp"
              rows={4}
              value={experienceText}
              onChange={(e) => setExperienceText(e.target.value)}
              placeholder="Paste your recent role bullet points..."
              className="w-full p-3 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="neo-btn min-h-[44px] px-6 py-3 bg-[#B8320A] text-white font-mono font-bold text-sm uppercase border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] disabled:opacity-50"
          >
            {loading ? "Analyzing..." : "Audit LinkedIn Profile"}
          </button>
          {error && <p className="text-xs font-mono font-bold text-[#B91C1C]">{error}</p>}
        </form>

        {review && (
          <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-mono font-bold text-lg">Searchability Score: {review.score}/100</h2>
            </div>

            <div>
              <h3 className="text-xs font-mono font-bold uppercase text-gray-600 mb-2">
                Suggested Headlines
              </h3>
              <ul className="space-y-2 text-sm font-sans">
                {review.headlineSuggestions.map((h, i) => (
                  <li key={i} className="p-3 bg-[#ECFDF5] border border-[#10B981] rounded">
                    {h}
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h3 className="text-xs font-mono font-bold uppercase text-gray-600 mb-2">
                Profile Feedback
              </h3>
              <ul className="space-y-1.5 text-sm font-sans list-disc pl-5">
                {review.aboutFeedback.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            </div>

            {!review.isUnlocked && (
              <div className="p-4 bg-[#FFF7ED] border-2 border-[#B8320A] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs font-sans">
                  Unlock {review.lockedItemsCount ?? 3} additional headline options &amp; feedback items with any All-Access Pass — LinkedIn Review is included with every pass.
                </p>
                <button
                  type="button"
                  onClick={() => setShowTierModal(true)}
                  className="neo-btn min-h-[44px] px-4 py-2 text-xs font-mono font-bold uppercase bg-[#B8320A] text-white border border-[#1C2028]"
                >
                  Unlock Full Review
                </button>
              </div>
            )}
          </div>
        )}
        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4 text-sm font-sans text-[#374151] leading-relaxed">
          <h2 className="text-xl font-mono font-bold text-[#1C2028]">
            How Recruiter Search Uses LinkedIn Headlines, About Summaries &amp; Skills
          </h2>
          <p>
            Recruiters running LinkedIn Recruiter queries weight three fields far more heavily than minor endorsements: your 220-character <strong>Headline</strong>, your first 300 characters in the <strong>About</strong> section, and exact standardized titles paired with core domain tools inside <strong>Experience</strong>. When your resume is tailored for ATS software while your LinkedIn profile stays generic or out-of-date, inbound recruiter clicks and screening trust drop immediately.
          </p>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Why Safe Paste-In Review Beats LinkedIn Scraping Extensions
          </h3>
          <p>
            Browser extensions that scrape LinkedIn DOM trees or request your session cookies violate LinkedIn&apos;s User Agreement and risk temporary or permanent account restrictions. AI Resume Tailor never asks for credentials, never runs headless automation against your profile, and never scrapes external LinkedIn URLs—you simply paste the exact text fields you want reviewed and keep 100% control over what you publish.
          </p>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Three Immediate Headline &amp; About Improvements You Can Apply Today
          </h3>
          <ul className="list-disc pl-5 space-y-1.5">
            <li>Lead your Headline with your target job title followed by 2–3 concrete specializations separated cleanly by pipes rather than buzzwords like &ldquo;Ninja&rdquo; or &ldquo;Visionary.&rdquo;</li>
            <li>Anchor your first two About sentences with real domain scope (years in field, core stack or compliance environment, and one measurable verified win).</li>
            <li>Mirror exact canonical spellings between your tailored resume and LinkedIn profile (e.g., <code>PostgreSQL</code>, <code>HIPAA-conscious workflows</code>, <code>OSHA safety</code>) while removing stale pre-search noise.</li>
          </ul>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Zero-Fabrication Headline Guardrails &amp; Role Transitions
          </h3>
          <p>
            Never place unheld executive titles, aspirational software certifications, or inflated team counts inside a public LinkedIn Headline just to game search filters—hiring managers verify exact scope during reference and background checks. Instead, combine your verified role track with concrete tools and domain specialization you legitimately practiced, and pair new learning initiatives clearly inside dedicated coursework or portfolio projects.
          </p>
          <h3 className="text-base font-mono font-bold text-[#1C2028]">
            Syncing Resume Metrics &amp; Career Narrative Across Platforms
          </h3>
          <p>
            Recruiters compare your submitted PDF/Word resume directly against your public LinkedIn profile during pre-screen verification. Disparities in job titles, tenure ranges, or core tools trigger unnecessary follow-ups. After tuning your target resume in our <Link href="/" className="underline font-bold text-[#1C2028]">ATS Tailor Studio</Link>, paste your Headline and About summary here—full LinkedIn Review is included with <Link href="/pricing" className="underline font-bold text-[#1C2028]">every All-Access Pass</Link>, starting at $9 for 7 days.
          </p>
        </section>
      </div>
      <TierSelectionModal isOpen={showTierModal} onClose={() => setShowTierModal(false)} />
    </div>
  );
}
