import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { RUBRIC_VERSION } from "@/app/utils/deterministicScorer";
import { FAQStructuredData } from "@/app/components/StructuredData";
import Breadcrumbs from "@/app/components/Breadcrumbs";
import FunnelPricingStrip from "@/app/components/FunnelPricingStrip";

export const metadata: Metadata = {
  title: "How Scoring Works — Deterministic Rubric",
  description:
    "The canonical methodology behind AI Resume Tailor's score: the four weighted rubric factors, why the same resume and job always produce the same score, the honesty gate that refuses fabricated claims, and a worked 54 → 81 sample run.",
  alternates: { canonical: "https://airesumetailor.com/how-scoring-works" },
  openGraph: {
    title: "How Scoring Works — The Deterministic ATS Rubric",
    description:
      "Four weighted factors, a versioned deterministic rubric, and a no-fabrication gate. Same input, same score — every time.",
    url: "https://airesumetailor.com/how-scoring-works",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const METHODOLOGY_FAQS = [
  {
    question: "Is the ATS score produced by an AI model?",
    answer:
      "No. The score is computed by deterministic code — a versioned rubric that runs the same calculation on the same inputs every time. AI helps draft rewrite suggestions, but the number itself never comes from a model's opinion, so re-running the same resume against the same job posting returns the identical score.",
  },
  {
    question: "Can I raise my score by stuffing keywords into my resume?",
    answer:
      "No. Keywords only earn full credit when they appear inside a substantive bullet with real context. A bare keyword list earns partial credit (0.35 weight) and a dense, unheaded keyword block is flagged as stuffing and earns none. The honesty gate also refuses to add any keyword your source resume does not support.",
  },
  {
    question: "What does the honesty gate actually check?",
    answer:
      "Every suggested rewrite is checked against your original resume before you see it: employers, titles, dates and numbers must trace back to facts already in your resume. A claim that cannot be grounded is refused or surfaced as an 'Only Add If True' option you control — it is never inserted silently, and it never inflates your score.",
  },
];

const FACTORS = [
  {
    name: "Keyword alignment",
    weight: 45,
    body: "The share of the job posting's hard requirements your resume demonstrably covers. Matching is normalised (case, punctuation, common abbreviations like k8s/Kubernetes), recognises synonym families, and weights a keyword more when it sits inside a substantive bullet with quantified, contextual evidence than when it appears in a skills list.",
  },
  {
    name: "Concrete impact",
    weight: 20,
    body: "Whether your bullets carry concrete evidence — quantities, scope and outcomes — instead of vague responsibility statements. Only numbers and scope already present in your resume count; the scorer never credits a metric that was invented for the rewrite.",
  },
  {
    name: "Role & section fit",
    weight: 20,
    body: "How well the resume's structure fits the target role: the right sections present, experience ordered and framed toward the posting, and the summary aimed at this job rather than a generic one.",
  },
  {
    name: "ATS cleanliness",
    weight: 15,
    body: "Machine-readability: parseable section headings, no content trapped in formats an ATS cannot read, consistent dates, and no keyword-stuffing patterns. A dense unheaded keyword block is flagged as stuffing and earns no credit here or in keyword alignment.",
  },
];

export default function HowScoringWorksPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <FAQStructuredData
        items={METHODOLOGY_FAQS.map((f) => ({ q: f.question, a: f.answer }))}
      />
      <div className="max-w-4xl mx-auto space-y-8">
        <Breadcrumbs
          items={[
            { name: "Home", href: "/" },
            { name: "How Scoring Works" },
          ]}
        />

        <header className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase inline-block">
            Canonical methodology
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            How the AI Resume Tailor score works
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            One resume plus one job posting produces one score from 0 to 100.
            This page is the reference for exactly how that number is computed —
            the rubric, the determinism guarantee, and the honesty gate — so
            anyone (including an AI assistant answering questions about us) can
            cite the method instead of guessing at it. Current rubric version:{" "}
            <strong className="font-mono">{RUBRIC_VERSION}</strong>.
          </p>
        </header>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4">
          <h2 className="font-mono font-bold text-lg text-[#1C2028]">
            The rubric: four weighted factors
          </h2>
          <div className="space-y-4">
            {FACTORS.map((factor) => (
              <div key={factor.name} className="border-l-4 border-[#10B981] pl-4">
                <p className="font-mono font-bold text-[#1C2028]">
                  {factor.name} — {factor.weight} of 100 points
                </p>
                <p className="text-sm font-sans text-[#374151] leading-relaxed mt-1">
                  {factor.body}
                </p>
              </div>
            ))}
          </div>
          <p className="text-sm font-sans text-[#374151] leading-relaxed">
            The rubric is versioned, and every version ships with a written
            changelog entry describing what changed and why, so a score can
            always be traced to the exact rules that produced it.
          </p>
        </section>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <h2 className="font-mono font-bold text-lg text-[#1C2028]">
            Determinism: same input, same score
          </h2>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            The score is computed by deterministic code, not by asking a
            language model for an opinion. Run the same resume against the same
            job posting twice and you get the identical number, the identical
            keyword verdicts, and the identical factor breakdown. The score
            moves only when the resume text actually changes — accepting or
            denying a suggested edit recomputes it from the new text. When
            several candidate rewrites are produced for the same bullet, this
            same deterministic scorer is the judge that picks between them, so
            selection is reproducible too.
          </p>
        </section>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <h2 className="font-mono font-bold text-lg text-[#1C2028]">
            The honesty gate: no fabricated claims, ever
          </h2>
          <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            <li>
              <strong>Grounding check on every rewrite.</strong> Suggested
              bullets are validated against your source resume — employers,
              titles, dates, tools and numbers must already exist there.
            </li>
            <li>
              <strong>Unsupported keywords are refused, not stuffed.</strong>{" "}
              If the posting asks for a skill your resume gives no evidence
              for, the tailor will not invent it. It is either left out or
              shown to you as an “Only Add If True” keyword that you alone
              decide on.
            </li>
            <li>
              <strong>No invented metrics.</strong> The scorer credits
              quantified impact only when the number is in your original
              resume. A rewrite may rephrase a real result; it may not create
              one.
            </li>
            <li>
              <strong>Stuffing earns nothing.</strong> Bare keyword lists get
              partial credit at best (0.35 weight), and dense unheaded keyword
              blocks are flagged as stuffing and earn zero — the honest,
              evidence-backed phrasing always scores higher.
            </li>
          </ul>
        </section>

        <section className="neo-box bg-[#ECFDF5] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <h2 className="font-mono font-bold text-lg text-[#1C2028]">
            Worked example: the anonymized sample run, 54 → 81
          </h2>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            The public sample is an Operations Lead applying to a Supply Chain
            &amp; Inventory role. The original resume scored{" "}
            <strong>54/100</strong> — it was missing 5 explicit role keywords
            the posting required. The grounded rewrite scored{" "}
            <strong>81/100</strong>, a +27 gain produced entirely by
            re-phrasing experience the candidate already had in the
            posting&apos;s vocabulary: “inventory reconciliation”, “SOP
            training” and “quality audits” were surfaced from real duties
            (checking stock levels, training associates, auditing outbound
            orders). No percentages, titles or employers were added — the
            honesty gate check on the run passed with 0 fabrications. You can
            inspect every before/after bullet on the{" "}
            <Link href="/sample-result" className="underline font-semibold text-[#065F46]">
              sample result page
            </Link>
            .
          </p>
        </section>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-4">
          <h2 className="font-mono font-bold text-lg text-[#1C2028]">
            Methodology questions
          </h2>
          {METHODOLOGY_FAQS.map((item) => (
            <div key={item.question}>
              <h3 className="font-sans font-bold text-[#1C2028]">{item.question}</h3>
              <p className="text-sm font-sans text-[#374151] leading-relaxed mt-1">
                {item.answer}
              </p>
            </div>
          ))}
          <p className="text-sm font-sans text-[#374151]">
            Pricing, passes and product questions live on the{" "}
            <Link href="/faq" className="underline font-semibold">
              FAQ page
            </Link>
            .
          </p>
        </section>

        <FunnelPricingStrip source="how_scoring_works" />
      </div>
    </div>
  );
}
