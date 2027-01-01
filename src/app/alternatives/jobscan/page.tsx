import React from "react";
import Link from "next/link";
import AlternativeComparisonTable from "@/app/components/AlternativeComparisonTable";

export const metadata = {
  title: "Free Alternative to Jobscan",
  description:
    "Looking for a free Jobscan alternative? AI Resume Tailor offers free ATS resume audits, missing-keyword analysis, and sample bullet previews—with one-time passes from $9 and zero subscriptions.",
  keywords: [
    "free alternative to Jobscan",
    "Jobscan free alternative",
    "Jobscan alternative",
    "free resume scanner",
    "resume job match",
  ],
  alternates: {
    canonical: "https://airesumetailor.com/alternatives/jobscan",
  },
  openGraph: {
    title: "Free Alternative to Jobscan",
    description: "Looking for a free Jobscan alternative? AI Resume Tailor offers free ATS resume audits, missing-keyword analysis, and sample bullet previews—with one-time passes from $9 and zero subscriptions.",
    url: "https://airesumetailor.com/alternatives/jobscan",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function JobscanAlternativePage() {
  return (
    <div className="max-w-3xl mx-auto px-4 py-16">
      <h1 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-gray-100 mb-6">
        Free Alternative to Jobscan: AI Resume Tailor
      </h1>

      <p className="text-lg text-gray-600 dark:text-gray-400 mb-8 leading-relaxed">
        If you&apos;re looking for a <strong>free alternative to Jobscan</strong>, AI Resume Tailor gives you resume optimization and job description matching without the paywall. Paste your resume and the job posting—get a tailored version that matches what recruiters and ATS systems look for.
      </p>

      <div className="space-y-8 text-gray-700 dark:text-gray-300">
        <AlternativeComparisonTable
          competitorName="Jobscan"
          competitorPrice="$49.95/mo (quarterly $29.98/mo)"
          competitorAutoRenews
          competitorFreeTier="5 resume scans/mo"
        />

        <section>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
            What Makes AI Resume Tailor a Great Jobscan Alternative?
          </h2>
          <p className="leading-relaxed mb-4">
            Jobscan is a popular resume scanner that compares your resume to job descriptions. AI Resume Tailor does that and more: it doesn&apos;t just score your match—it <em>rewrites</em> your resume to improve the match while keeping your voice. You get an ATS-optimized resume that sounds human, not robotic.
          </p>
          <p className="leading-relaxed">
            Run a free ATS audit and preview a rewritten bullet first—no credit card, no recurring trial. When you&apos;re ready to unlock every tailored bullet and clean PDF exports, grab a one-time access pass starting at $9. It&apos;s a simpler, more affordable option if you want a <strong>Jobscan free alternative</strong> that actually improves your resume, not just analyzes it.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Key Features
          </h2>
          <ul className="list-disc list-inside space-y-2">
            <li>Job description matcher with relevancy scoring</li>
            <li>ATS-friendly output without keyword stuffing</li>
            <li>Human-sounding AI (no robotic or generic phrasing)</li>
            <li>Free ATS audits, missing-keyword gap list &amp; sample bullet reveal</li>
            <li>One-time access passes from $9 with zero auto-renewal</li>
            <li>PDF and Markdown download</li>
          </ul>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100 mb-4">
            Try It Free
          </h2>
          <p className="leading-relaxed mb-6">
            Paste your resume and job description to preview your ATS score and missing keywords—no credit card or monthly subscription required.
          </p>
          <Link
            href="/"
            className="neo-btn inline-block px-8 py-3.5 bg-[#FF5722] hover:bg-[#E64A19] text-white font-mono font-bold uppercase tracking-wider rounded-lg border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] transition-all"
          >
            ⚡ Start Tailoring Your Resume
          </Link>
        </section>
      </div>

      <div className="mt-12 pt-8 border-t border-gray-200 dark:border-gray-700">
        <Link
          href="/"
          className="text-cyan-600 dark:text-cyan-400 hover:underline"
        >
          ← Back to AI Resume Tailor
        </Link>
      </div>
    </div>
  );
}
