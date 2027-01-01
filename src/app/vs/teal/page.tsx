import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import AlternativeComparisonTable from "@/app/components/AlternativeComparisonTable";

export const metadata: Metadata = {
  title: "Compared to Teal HQ (2026)",
  description:
    "Compare AI Resume Tailor vs Teal: pay once from $9 instead of $29/mo, keep strict zero-fabrication grounding, and export native ATS PDF & DOCX resumes.",
  alternates: { canonical: "https://airesumetailor.com/vs/teal" },
  openGraph: {
    title: "Compared to Teal HQ (2026)",
    description: "Compare AI Resume Tailor vs Teal: pay once from $9 instead of $29/mo, keep strict zero-fabrication grounding, and export native ATS PDF & DOCX resumes.",
    url: "https://airesumetailor.com/vs/teal",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function VsTealPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <div className="max-w-4xl mx-auto space-y-8">
        <div className="space-y-3">
          <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            COMPARISON GUIDE
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            AI Resume Tailor vs Teal HQ
          </h1>
          <p className="text-base font-sans text-[#374151] leading-relaxed">
            Teal HQ locks unlimited keyword analysis and AI tailoring behind a recurring $29/month ($9/week) subscription. AI Resume Tailor runs locally-friendly zero-fabrication rewrites on fixed one-time passes—plus Futureproof AI readiness framing.
          </p>
        </div>

        <AlternativeComparisonTable
          competitorName="Teal HQ"
          competitorPrice="$29/mo (or $9/week)"
          competitorAutoRenews
          competitorFreeTier="Limited weekly bullet credits"
        />

        <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-3">
          <h2 className="text-xl font-mono font-bold">Why Switch From Recurring Trackers</h2>
          <ul className="list-disc pl-5 space-y-2 text-sm font-sans text-[#374151]">
            <li><strong>Finish faster during active sprints:</strong> Buy a 7-day ($9) or 14-day ($19) pass when applying, then never worry about canceling.</li>
            <li><strong>Zero metric invention:</strong> Every suggested rewrite undergoes programmatic honesty verification against your source resume.</li>
            <li><strong>24h guest auto-cleanup &amp; self-serve deletion:</strong> Your career history stays yours.</li>
          </ul>
          <div className="pt-3 flex flex-wrap gap-3">
            <Link href="/#tailorResume" className="neo-btn min-h-[44px] inline-flex items-center px-5 py-2.5 bg-[#B8320A] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Try Free ATS Audit →
            </Link>
            <Link href="/sample-result" className="neo-btn px-5 py-2.5 bg-white text-[#1C2028] font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Inspect Sample Output
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
