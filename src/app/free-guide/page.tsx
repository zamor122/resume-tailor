import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { FAQStructuredData } from "@/app/components/StructuredData";
import GuideEmailCapture from "./GuideEmailCapture";

export const metadata: Metadata = {
  title: "Free Guide — Beat the ATS Honestly",
  description:
    "Download the free 13-page guide to raising your ATS match score without fabricating a single claim: the published deterministic rubric, keyword credit without stuffing, and the honesty gate, explained.",
  alternates: { canonical: "https://airesumetailor.com/free-guide" },
  openGraph: {
    title: "Beat the ATS Honestly — Free Guide",
    description:
      "How deterministic ATS scoring actually works, how to earn keyword credit without stuffing, and how to tailor a resume that survives the interview. Free PDF.",
    url: "https://airesumetailor.com/free-guide",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const GUIDE_FAQS = [
  {
    q: "What is in the free guide?",
    a: "Beat the ATS Honestly is a 13-page PDF explaining how a deterministic ATS match score is calculated (the four weighted rubric factors), how to earn keyword credit inside real bullets instead of stuffing, how an honesty gate checks every rewrite against your original resume, and a pre-submit checklist. It includes the published 54 to 81 worked example.",
  },
  {
    q: "Is the guide really free?",
    a: "Yes. Enter your email, click the one confirmation link we send (double opt-in), and the PDF download unlocks on this page. No credit card, no trial, no subscription.",
  },
  {
    q: "What emails will I receive?",
    a: "The confirmation email for the guide, then occasional AI Resume Tailor resume-tips emails — the same honest, no-fabrication advice as the guide. We never sell or share your email address.",
  },
  {
    q: "Does the guide teach keyword stuffing?",
    a: "The opposite. It explains why a bare keyword list earns only partial credit (0.35 weight), why a dense keyword block is flagged as stuffing and earns none, and how to place keywords you genuinely have inside substantive bullets with real evidence.",
  },
];

const CHAPTERS = [
  {
    title: "How the score is really calculated",
    body: "The published deterministic rubric: keyword alignment (45%), concrete impact (20%), role & section fit (20%), ATS cleanliness (15%) — and why the same input always returns the same score.",
  },
  {
    title: "Keywords without stuffing",
    body: "Why bare keyword lists earn partial credit, why keyword blocks earn none, and the honest workflow for translating your real experience into the posting's terms.",
  },
  {
    title: "Will it lie? The honesty gate",
    body: "How every suggested rewrite is checked against your original resume — and the test you can run on any AI resume tool, including ours, before you trust it.",
  },
  {
    title: "The worked example: 54 → 81",
    body: "Where the points in the published sample run actually came from, factor by factor — with zero fabricated claims — plus a pre-submit checklist you can use tonight.",
  },
];

export default async function FreeGuidePage({
  searchParams,
}: {
  searchParams: Promise<{ confirmed?: string }>;
}) {
  const { confirmed } = await searchParams;

  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <FAQStructuredData items={GUIDE_FAQS} />
      <div className="max-w-4xl mx-auto space-y-8">
        <section className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-2xl p-6 sm:p-10 space-y-4">
          <div className="inline-flex flex-wrap items-center gap-2">
            <span className="neo-tag bg-[#C8224A] text-white text-xs px-3 py-1 font-mono font-bold uppercase">
              Free Guide · PDF
            </span>
            <span className="text-xs font-mono font-bold text-[#0D7A58]">
              No Fabrication · No Subscription · No Card
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold font-mono text-[#1C2028] leading-tight">
            Beat the ATS Honestly
          </h1>

          <p className="text-base font-sans text-[#374151] leading-relaxed max-w-3xl">
            Most resume advice quietly assumes you are willing to exaggerate. This 13-page guide takes the opposite
            position — and shows its work. Learn how a deterministic match score is actually calculated, how to earn
            keyword credit with evidence instead of stuffing, and how to tailor a resume you can defend line by line
            in the interview.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <Link
              href="/how-scoring-works"
              className="neo-btn min-h-[44px] inline-flex items-center px-5 py-3 bg-white hover:bg-[#F4F1EA] text-[#1C2028] font-mono text-sm font-bold rounded-full border-2 border-[#1C2028]"
            >
              Read the Published Rubric
            </Link>
            <Link
              href="/tools/lie-detector"
              className="neo-btn min-h-[44px] inline-flex items-center px-5 py-3 bg-white hover:bg-[#F4F1EA] text-[#1C2028] font-mono text-sm font-bold rounded-full border-2 border-[#1C2028]"
            >
              Try the Free Lie Detector
            </Link>
            <Link
              href="/free-audit"
              className="min-h-[44px] inline-flex items-center px-3 text-sm font-mono font-bold underline text-[#1C2028]"
            >
              Or run a free ATS audit first
            </Link>
          </div>
        </section>

        <section className="grid sm:grid-cols-2 gap-5">
          {CHAPTERS.map((chapter, i) => (
            <div key={chapter.title} className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-5 space-y-2">
              <h2 className="text-base font-mono font-bold text-[#1C2028]">
                {i + 1}. {chapter.title}
              </h2>
              <p className="text-sm font-sans text-[#374151] leading-relaxed">{chapter.body}</p>
            </div>
          ))}
        </section>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4 text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
          <h2 className="text-2xl font-mono font-bold text-[#1C2028]">Why a Guide About Not Lying?</h2>
          <p>
            Because the honest version of your resume is usually the strongest one — it is just badly described.
            Experience gets trapped in internal company vocabulary, real numbers never make it into bullets, and
            beautiful templates hide content from the parser. The guide walks the four scoring factors in order, so
            you can fix the description without touching the facts. When you are ready to see it applied, inspect
            the{" "}
            <Link href="/sample-result" className="underline font-bold text-[#1C2028]">
              anonymized sample result
            </Link>{" "}
            or run your own{" "}
            <Link href="/free-audit" className="underline font-bold text-[#1C2028]">
              free ATS audit
            </Link>
            .
          </p>
        </section>

        <GuideEmailCapture confirmed={confirmed} />
      </div>
    </div>
  );
}
