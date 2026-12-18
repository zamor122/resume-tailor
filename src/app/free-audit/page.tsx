import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { FREE_AUDIT_LIMIT, TIME_BASED_TIERS } from "@/app/config/pricing";
import FreeAuditEmailCapture from "./FreeAuditEmailCapture";

export const metadata: Metadata = {
  title: "Free ATS Resume Audit — January Hiring Sprint",
  description:
    `Run ${FREE_AUDIT_LIMIT} free deterministic ATS resume audits, inspect missing keywords and 2–3 unlocked sample bullet rewrites, and upgrade only if needed ($9–$79 one-time).`,
  alternates: { canonical: "https://airesumetailor.com/free-audit" },
  openGraph: {
    title: "Free ATS Resume Audit — January Hiring Sprint",
    description:
      "See your exact ATS keyword gaps, score breakdown, and zero-fabrication sample rewrites before paying a dime.",
    url: "https://airesumetailor.com/free-audit",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function FreeAuditPage() {
  const entryTier = TIME_BASED_TIERS.find((t) => t.tier === "2D");
  const seasonTier = TIME_BASED_TIERS.find((t) => t.tier === "90D");
  const bundleTier = TIME_BASED_TIERS.find((t) => t.tier === "BUNDLE");

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <div className="max-w-4xl mx-auto space-y-8">
        <section className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-2xl p-6 sm:p-10 space-y-4">
          <div className="inline-flex flex-wrap items-center gap-2">
            <span className="neo-tag bg-[#C8224A] text-white text-xs px-3 py-1 font-mono font-bold uppercase">
              January Peak Hiring Sprint
            </span>
            <span className="text-xs font-mono font-bold text-[#0D7A58]">
              Zero Subscriptions · Free ATS Audit First
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold font-mono text-[#1C2028] leading-tight">
            Free ATS Resume Audit Before You Apply This Hiring Season
          </h1>

          <p className="text-base font-sans text-[#374151] leading-relaxed max-w-3xl">
            Q1 hiring volume climbs sharply across enterprise recruiting teams every January and February—making clean keyword alignment and single-column ATS structure essential. Run a deterministic free ATS audit today, unlock 2–3 grounded sample bullet rewrites immediately, and pay only if you want full PDF/Word exports—never trapped in a monthly subscription.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <Link
              href="/#tailorResume"
              className="neo-btn min-h-[44px] inline-flex items-center px-6 py-3 bg-[#C8224A] hover:bg-[#A91B3D] text-white font-mono text-sm font-bold rounded-full border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028]"
            >
              Start Your Free ATS Audit →
            </Link>
            <Link
              href="/sample-result"
              className="neo-btn min-h-[44px] inline-flex items-center px-5 py-3 bg-white hover:bg-[#F4F1EA] text-[#1C2028] font-mono text-sm font-bold rounded-full border-2 border-[#1C2028]"
            >
              Inspect Anonymized Sample Result
            </Link>
            <Link
              href="/pricing"
              className="min-h-[44px] inline-flex items-center px-3 text-sm font-mono font-bold underline text-[#1C2028]"
            >
              See ${entryTier?.price ?? 9}–${bundleTier?.price ?? 79} One-Time Passes
            </Link>
          </div>
        </section>

        <section className="grid sm:grid-cols-3 gap-5">
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-5 space-y-2">
            <h2 className="text-base font-mono font-bold text-[#1C2028]">1. Deterministic Match Score</h2>
            <p className="text-sm font-sans text-[#374151] leading-relaxed">
              Every resume + job posting input returns the exact same reproducible baseline and post-tailor score under our published rubric—measuring missing skills, concrete evidence, and structure without random sampling inflation.
            </p>
          </div>
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-5 space-y-2">
            <h2 className="text-base font-mono font-bold text-[#1C2028]">2. Strict Zero-Fabrication Gate</h2>
            <p className="text-sm font-sans text-[#374151] leading-relaxed">
              Missing keywords are split strictly into skills evidenced in your resume versus separate optional Opt-In suggestions. We never invent credentials, promotion titles, or clinical/technical claims you didn&apos;t confirm.
            </p>
          </div>
          <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-5 space-y-2">
            <h2 className="text-base font-mono font-bold text-[#1C2028]">3. 90-Day Hiring Season Pass</h2>
            <p className="text-sm font-sans text-[#374151] leading-relaxed">
              Applying steadily across January through March? Our ${seasonTier?.price ?? 49} 90-Day Season Pass gives unlimited tailoring, native Word (<code>.docx</code>), selectable PDF templates, and Futureproof AI—paid once, ends automatically.
            </p>
          </div>
        </section>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4 text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
          <h2 className="text-2xl font-mono font-bold text-[#1C2028]">
            What Your Free Audit Includes Before Paying Anything
          </h2>
          <p>
            Unlike pay-walled builders that hide every diagnostic number until you enter a credit card, your first guest audit (plus {FREE_AUDIT_LIMIT} free audits on a confirmed account) immediately displays your before/projected match score, a clean missing-keyword breakdown, full document structure health checks, and 2–3 real unlocked tailored bullets you can inspect side-by-side against your original lines.
          </p>
          <p>
            When you&apos;re ready to export every approved change into Workday-safe PDF or editable Microsoft Word (<code>.docx</code>), choose a 48-hour weekend sprint pass (${entryTier?.price ?? 9}), a 14-day or 30-day active search pass, the ${seasonTier?.price ?? 49} 90-day seasonal pass, or the complete ${bundleTier?.price ?? 79} Career Bundle with zero auto-renewals. Explore our{" "}
            <Link href="/templates" className="underline font-bold text-[#1C2028]">
              single-column ATS templates
            </Link>
            ,{" "}
            <Link href="/cover-letter" className="underline font-bold text-[#1C2028]">
              AI cover letter generator
            </Link>
            ,{" "}
            <Link href="/linkedin" className="underline font-bold text-[#1C2028]">
              LinkedIn optimizer
            </Link>
            , or learn how we compare in our{" "}
            <Link href="/vs/jobscan" className="underline font-bold text-[#1C2028]">
              Jobscan comparison
            </Link>
            .
          </p>
        </section>

        <FreeAuditEmailCapture />
      </div>
    </div>
  );
}
