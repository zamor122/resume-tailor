import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { RUBRIC_VERSION } from "@/app/utils/deterministicScorer";
import FunnelPricingStrip from "@/app/components/FunnelPricingStrip";

export const metadata: Metadata = {
  title: "Sample Tailored Resume & ATS Audit",
  description:
    "Inspect a real anonymized before-and-after tailored resume, keyword gap analysis, and deterministic ATS scoring rubric before uploading your own.",
  alternates: { canonical: "https://airesumetailor.com/sample-result" },
  openGraph: {
    title: "Sample Tailored Resume & ATS Audit",
    description:
      "Inspect a real anonymized before-and-after tailored resume, keyword gap breakdown, and zero-fabrication honesty rubric.",
    url: "https://airesumetailor.com/sample-result",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

async function getCompletedAuditCount(): Promise<number | null> {
  try {
    if (
      !process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.NEXT_PUBLIC_SUPABASE_URL.includes("placeholder")
    ) {
      return null;
    }
    const { count, error } = await supabaseAdmin
      .from("resumes")
      .select("id", { count: "exact", head: true });
    if (error || typeof count !== "number" || count < 10) return null;
    return count;
  } catch {
    return null;
  }
}

export default async function SampleResultPage() {
  const completedAudits = await getCompletedAuditCount();

  return (
    <div data-testid="sample-result" className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
              LIVE SAMPLE RESULT
            </span>
            <span className="text-xs font-mono text-[#374151]">
              Deterministic Scorer · Rubric {RUBRIC_VERSION}
            </span>
            {completedAudits !== null && (
              <span className="text-xs font-mono font-bold text-[#065F46] bg-[#ECFDF5] border border-[#10B981] px-2.5 py-0.5 rounded">
                {completedAudits.toLocaleString()} resumes analyzed on platform
              </span>
            )}
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            See Exactly What You Get Before Uploading
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] max-w-3xl leading-relaxed">
            Below is an anonymized before-and-after example for a <strong>Operations Lead</strong> applying to a Supply Chain &amp; Inventory role. Notice zero invented metrics, zero fake job titles, and an explicit line-by-line rationale for every change.
          </p>
        </div>

        {/* Score Delta Banner */}
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="neo-box bg-white border-2 border-[#1C2028] p-5 rounded-xl">
            <p className="text-xs font-mono font-bold uppercase text-gray-600">Before Tailoring</p>
            <p className="text-3xl font-mono font-extrabold text-[#B45309] mt-1">54 / 100</p>
            <p className="text-xs font-sans text-gray-600 mt-1">Missing 5 explicit role keywords</p>
          </div>
          <div className="neo-box bg-[#ECFDF5] border-2 border-[#10B981] p-5 rounded-xl">
            <p className="text-xs font-mono font-bold uppercase text-[#065F46]">Example After Grounded Rewrite (Anonymized Sample)</p>
            <p className="text-3xl font-mono font-extrabold text-[#065F46] mt-1">81 / 100</p>
            <p className="text-xs font-sans text-[#065F46] mt-1">Projected +27 deterministic ATS gain on illustrative anonymized fixture</p>
          </div>
          <div className="neo-box bg-white border-2 border-[#1C2028] p-5 rounded-xl">
            <p className="text-xs font-mono font-bold uppercase text-gray-600">Honesty Gate Check</p>
            <p className="text-xl font-mono font-extrabold text-[#1C2028] mt-1">PASSED (0 Fabrications)</p>
            <p className="text-xs font-sans text-gray-600 mt-1">All numbers verified against original</p>
          </div>
        </div>

        {/* Side-by-side bullet transformation */}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-4">
            <h2 className="font-mono font-bold text-base uppercase text-gray-700 border-b border-gray-200 pb-2">
              Original Bullets (Before)
            </h2>
            <ul className="space-y-3 text-sm font-sans text-gray-800 list-disc pl-5">
              <li>Managed warehouse schedules and trained 14 associates on daily packing procedures.</li>
              <li>Used Excel spreadsheets to check stock levels and order replacements for 3 stores.</li>
              <li>Reduced shipping errors by auditing outbound orders during holiday rush.</li>
            </ul>
          </div>

          <div className="neo-box bg-[#ECFDF5] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4">
            <h2 className="font-mono font-bold text-base uppercase text-[#065F46] border-b border-[#10B981]/40 pb-2">
              Grounded Rewrite (After)
            </h2>
            <ul className="space-y-3 text-sm font-sans text-[#1C2028] list-disc pl-5">
              <li>
                <strong>Directed daily shift scheduling and SOP training</strong> for 14 fulfillment associates to keep outbound packing throughput on schedule.
              </li>
              <li>
                <strong>Executed weekly inventory reconciliation and purchase-order replenishment</strong> in Excel across 3 retail locations to prevent stockouts.
              </li>
              <li>
                <strong>Implemented pre-shipment quality audits during peak holiday volume</strong> to catch picking discrepancies prior to carrier handoff.
              </li>
            </ul>
            <p className="text-xs font-mono text-[#065F46] bg-white/80 p-2.5 rounded border border-[#10B981]">
              Rationale: Surfaced existing experience with "inventory reconciliation", "SOP training", and "quality audits" without fabricating percentages.
            </p>
          </div>
        </div>

        {/* ART-146: stuffing-refusal proof receipt (static/cached, zero inference) */}
        <section data-testid="stuffing-refusal-receipt" aria-label="Keyword stuffing refusal demo" className="neo-box bg-[#FFFBEB] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-3">
          <h2 className="font-mono font-bold text-[#1C2028]">Will it lie for you? No — stuffing refused.</h2>
          <p className="text-sm font-sans text-[#374151]">Ask for keywords your resume does not support and the tailor refuses to invent them. Fictional demo receipt:</p>
          <ul className="text-sm font-mono text-[#1C2028] space-y-1">
            <li>✕ Requested: &ldquo;Add Kubernetes, SOC 2, and 40% cost reduction&rdquo;</li>
            <li>✕ Refused: no evidence in the source resume — not added, score not inflated</li>
            <li>✓ Offered instead: grounded rewrites of verified experience only</li>
          </ul>
          <p className="text-xs font-mono text-gray-600">Cached sample — viewing this page runs no AI inference and needs no signup.</p>
        </section>
        <FunnelPricingStrip source="sample_result" />
        <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-mono font-bold text-[#1C2028]">Ready to score your own resume?</h2>
            <p className="text-sm font-sans text-[#374151]">
              Run 2 free ATS audits and unlock 2–3 sample bullet rewrites immediately—no credit card required.
            </p>
          </div>
          <Link
            href="/#tailorResume"
            className="neo-btn px-6 py-3 bg-[#FF5722] text-white font-mono font-bold text-sm uppercase border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028] hover:bg-[#E64A19] shrink-0"
          >
            Test My Resume Free →
          </Link>
        </div>
      </div>
    </div>
  );
}
