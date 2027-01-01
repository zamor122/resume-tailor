import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import AlternativeComparisonTable from "@/app/components/AlternativeComparisonTable";

export const metadata: Metadata = {
  title: "Compared to Jobscan (2026)",
  description:
    "Compare AI Resume Tailor vs Jobscan: one-time $9–$79 passes vs $49.95/mo subscriptions, zero-fabrication bullet rewrites, deterministic ATS scoring, and DOCX/PDF exports.",
  alternates: { canonical: "https://airesumetailor.com/vs/jobscan" },
  openGraph: {
    title: "Compared to Jobscan (2026)",
    description: "Compare AI Resume Tailor vs Jobscan: one-time $9–$79 passes vs $49.95/mo subscriptions, zero-fabrication bullet rewrites, deterministic ATS scoring, and DOCX/PDF exports.",
    url: "https://airesumetailor.com/vs/jobscan",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function VsJobscanPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-3">
          <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            COMPARISON GUIDE
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            AI Resume Tailor vs Jobscan
          </h1>
          <p className="text-base font-sans text-[#374151] leading-relaxed">
            Jobscan focuses on recurring monthly keyword scan subscriptions ($49.95/month). AI Resume Tailor pairs a reproducible ATS match rubric with grounded Google X-Y-Z rewrites—on simple one-time passes starting at $9 with zero auto-renewal.
          </p>
        </div>

        <AlternativeComparisonTable
          competitorName="Jobscan"
          competitorPrice="$49.95/mo (quarterly $29.98/mo)"
          competitorAutoRenews
          competitorFreeTier="5 scans/mo"
        />

        <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-3">
          <h2 className="text-xl font-mono font-bold">Key Differences</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm font-sans text-[#374151]">
            <li><strong>Zero Auto-Renewals:</strong> Choose a 7-day ($9), 14-day ($19), 30-day ($29), or 90-day ($49) pass—expires cleanly on the date shown.</li>
            <li><strong>Line-by-Line Honest Rewrites:</strong> Every keyword addition shows its exact rationale backed by your original experience.</li>
            <li><strong>Real PDF &amp; Word (.docx) Exports:</strong> Download native, selectable single-column ATS resumes or inspect a <Link href="/sample-result" className="underline font-bold">live anonymized sample first</Link>.</li>
          </ul>
          <div className="pt-3 flex flex-wrap gap-3">
            <Link href="/#tailorResume" className="neo-btn min-h-[44px] inline-flex items-center px-5 py-2.5 bg-[#B8320A] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Run 2 Free ATS Audits →
            </Link>
            <Link href="/pricing" className="neo-btn px-5 py-2.5 bg-white text-[#1C2028] font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Compare Passes
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
