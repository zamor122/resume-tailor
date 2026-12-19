import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { FAQStructuredData } from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Free ATS Resume Checker & 2026 Score",
  description:
    "Check your resume against Applicant Tracking Systems (ATS) for free. Get an instant match score, format check, missing keywords, and X-Y-Z fixes.",
  keywords: [
    "free ats resume checker",
    "ats resume scanner",
    "score my resume free",
    "ats resume test",
    "resume keyword scanner",
    "resume ats score online",
    "free resume review",
  ],
  alternates: {
    canonical: "https://airesumetailor.com/resume-checker",
  },
  openGraph: {
    title: "Free ATS Resume Checker & 2026 Score",
    description:
      "Get an instant ATS compatibility score, formatting check, and grounded missing-keyword audit for free.",
    url: "https://airesumetailor.com/resume-checker",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const FAQ_ITEMS = [
  {
    q: "What is an ATS Resume Checker?",
    a: "An ATS (Applicant Tracking System) Resume Checker checks your resume the way keyword-parsing screening software reads it: section formatting, header hierarchy, keyword coverage, and contact information readability. Many large employers use systems like Workday, Greenhouse, Lever or Taleo to filter on keyword match before a human sees an application.",
  },
  {
    q: "Is this ATS resume scan completely free?",
    a: "Yes — the scan is free and needs no credit card, and you do not need to sign in to try it. Paste your resume and the job posting and you will see your baseline score, formatting gaps, and the keywords you are missing. Create a free account only if you want to save the result.",
  },
  {
    q: "What is a good ATS resume score?",
    a: "There is no single universal threshold — every employer configures its filters differently, so treat the score as a relative signal rather than a pass mark. A higher score means more of the job description's key language is present in your resume; the useful next step is the missing-keyword list, which tells you what to add.",
  },
  {
    q: "How do I fix ATS errors on my resume?",
    a: "Use standard section headers (Experience, Education, Skills), avoid columns or complex tables, lead bullets with strong active verbs, and tailor your bullet points with critical keywords from the job posting.",
  },
];

export default function ResumeCheckerPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 py-12 md:py-16 space-y-12">
      <FAQStructuredData items={FAQ_ITEMS} />

      {/* Hero */}
      <div className="text-center space-y-4">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-100 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 text-xs font-semibold uppercase tracking-wider">
          Free ATS Diagnostic Tool
        </div>
        <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-gray-900 dark:text-gray-100 tracking-tight">
          Free ATS Resume Checker & Score Scanner
        </h1>
        <p className="text-lg text-gray-600 dark:text-gray-300 max-w-2xl mx-auto">
          Most large employers screen resumes with Applicant Tracking Systems before a human ever reads them. Check your ATS score and fix formatting gaps in seconds.
        </p>
      </div>

      {/* Primary Tool Call-to-Action Card */}
      <div className="rounded-2xl border border-gray-200/80 dark:border-gray-800 bg-white/80 dark:bg-gray-900/80 backdrop-blur-xl p-8 shadow-xl text-center space-y-6">
        <div className="max-w-md mx-auto space-y-3">
          <div className="w-12 h-12 rounded-xl bg-gradient-to-tr from-cyan-500 to-purple-600 flex items-center justify-center text-white text-2xl mx-auto shadow-md">
            🎯
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
            Scan & Optimize Your Resume
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Paste your resume or upload your PDF to get an instant ATS diagnostic score, keyword gap analysis, and tailored bullet point revisions.
          </p>
        </div>

        <div>
          <Link
            href="/"
            className="inline-block px-8 py-3.5 bg-gradient-to-r from-cyan-500 to-purple-500 hover:from-cyan-400 hover:to-purple-400 text-white font-bold rounded-xl shadow-lg shadow-cyan-500/25 transition-all transform hover:scale-[1.02] active:scale-[0.98]"
          >
            Launch Free Resume Tailor & ATS Scanner →
          </Link>
        </div>

        <div className="flex items-center justify-center gap-6 text-xs text-gray-500 dark:text-gray-400 pt-2">
          <span>✓ 100% Free to start</span>
          <span>✓ Instant Relevancy Score</span>
          <span>✓ No credit card required</span>
        </div>
      </div>

      {/* Feature Breakdown Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="p-6 rounded-xl border border-gray-200 dark:border-gray-800 bg-white/40 dark:bg-gray-900/40 space-y-2">
          <div className="text-2xl">⚡</div>
          <h3 className="font-bold text-gray-900 dark:text-gray-100">Keyword Density Scan</h3>
          <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
            Identifies essential hard skills, tech stacks, and industry terms missing from your work experience.
          </p>
        </div>

        <div className="p-6 rounded-xl border border-gray-200 dark:border-gray-800 bg-white/40 dark:bg-gray-900/40 space-y-2">
          <div className="text-2xl">📐</div>
          <h3 className="font-bold text-gray-900 dark:text-gray-100">ATS Layout & Header Test</h3>
          <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
            Ensures your contact info, dates, and experience sections parse cleanly without table or multi-column errors.
          </p>
        </div>

        <div className="p-6 rounded-xl border border-gray-200 dark:border-gray-800 bg-white/40 dark:bg-gray-900/40 space-y-2">
          <div className="text-2xl">🔥</div>
          <h3 className="font-bold text-gray-900 dark:text-gray-100">Impact & Metrics Check</h3>
          <p className="text-xs text-gray-600 dark:text-gray-400 leading-relaxed">
            Flags passive responsibility language and helps convert bullets into Google XYZ impact statements.
          </p>
        </div>
      </div>

      {/* Detailed Guide (>= 400 editorial words for users & search quality — ART-055) */}
      <article className="p-6 sm:p-8 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white/80 dark:bg-gray-900/80 space-y-4 text-sm text-gray-700 dark:text-gray-300 leading-relaxed">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          How Applicant Tracking Systems Score &amp; Parse Your Resume in 2026
        </h2>
        <p>
          Enterprise hiring platforms such as Workday, Greenhouse, Lever, iCIMS, and Taleo extract resume text top-to-bottom into structured candidate profiles before recruiters run keyword filters. Even strong candidates regularly get filtered out when design-heavy multi-column exports scramble dates, split phone numbers across lines, or tuck certifications inside Education headings.
        </p>
        <p>
          Our deterministic ATS resume checker runs the exact same diagnostic passes used across our tailoring pipeline: verifying contact-line integrity, separating work chronology cleanly, scoring role-specific keyword coverage, flagging unsupported placeholder patterns, and checking measurable achievement density without altering your truth.
        </p>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 pt-2">
          Four Signals Every Recruiter &amp; ATS System Checks
        </h3>
        <ul className="list-disc pl-5 space-y-1.5">
          <li><strong>Role-Aligned Keyword Match:</strong> Hard skills, domain tools, and methodologies matched deterministically alongside natural synonyms rather than robotic repetition.</li>
          <li><strong>Verified Impact Evidence:</strong> Concise action-result bullets pairing real metrics you achieved with clear context.</li>
          <li><strong>Clean Single-Column Structure:</strong> Machine-readable PDF or Microsoft Word (<code>.docx</code>) layouts with zero hidden tables, text boxes, or unparsed icons.</li>
          <li><strong>Zero Fabrication Integrity:</strong> No synthetic skills or unverified buzzwords inserted automatically into your career history.</li>
        </ul>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 pt-2">
          How to Interpret Your ATS Score Breakdown &amp; Next Steps
        </h3>
        <p>
          Every resume scan returns a deterministic 0–100 score built from transparent components: normalized keyword match coverage (splitting terms strictly into skills already evidenced in your resume versus separate optional Opt-In additions), concrete metrics and active verbs, role and section completeness, and single-column ATS cleanliness. Submitting the same resume and job posting guarantees the identical score every run—zero random sampling noise across refreshes.
        </p>
        <p>
          Once your baseline scan pinpoints missing terms, review each suggested edit side by side in our approval cockpit before downloading selectable PDF templates or editable Microsoft Word (<code>.docx</code>) exports. Start free without a credit card, or explore role-specific keyword guides for{" "}
          <Link href="/keywords/software-engineer" className="underline font-bold">Software Engineers</Link>,{" "}
          <Link href="/keywords/registered-nurse" className="underline font-bold">Registered Nurses</Link>, and{" "}
          <Link href="/keywords/retail-manager" className="underline font-bold">Retail Managers</Link>.
        </p>
        <div className="pt-2 flex flex-wrap gap-3">
          <Link href="/ats-format-guide" className="font-bold underline text-cyan-700 dark:text-cyan-400">
            Read the full ATS Format Guide →
          </Link>
          <Link href="/sample-result" className="font-bold underline text-cyan-700 dark:text-cyan-400">
            Inspect a sample tailored resume →
          </Link>
        </div>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 pt-2">
          Common Formatting Mistakes That Drop Qualified Candidates Before Recruiter Review
        </h3>
        <p>
          Even highly experienced candidates routinely score lower than expected in legacy ATS pipelines for mechanical reasons: exported Figma or Canva templates flatten headings inside text boxes, headers split employers across multiple table columns, or role chronology merges promotion stints under ambiguous titles. Running an automated ATS check prior to every application ensures your work history, dates, technical skills, and industry credentials remain clean plain-text entries regardless of whether the target company uses Workday, Greenhouse, Lever, or iCIMS.
        </p>
        <p>
          Unlike subscription scanners that require a recurring monthly membership just to inspect multiple drafts, AI Resume Tailor lets you run deterministic audits up front and view unlocked sample edits side by side before choosing an optional one-time pass ($9–$79) with downloadable single-column PDF and editable Microsoft Word (<code>.docx</code>) templates.
        </p>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 pt-2">
          Workday, Greenhouse, Lever &amp; iCIMS Checklist Before Submitting
        </h3>
        <p>
          Before uploading any tailored application packet to enterprise recruiting portals such as Workday, Greenhouse, Lever, iCIMS, SmartRecruiters, or Taleo, verify five mechanical requirements directly inside the plain-text layer of your resume. First, place your full name, email address, phone number, and portfolio link inside the primary page body rather than Word header or footer containers that older XML parsers routinely skip. Second, list dates unambiguously beside each role using crisp month-year or year-year bounds such as Jan 2022 – Present so applicant tracking duration calculators neither drop tenure nor merge separate positions.
        </p>
        <p>
          Third, keep skills clearly separated from employment history and place occupational licenses, nursing endorsements, security clearances, or cloud certifications inside a dedicated Certifications section rather than mixing them into Education blocks where automated keyword extractors can overlook them. Fourth, reject fabricated percentage lifts, unverified enterprise tool names, or unresolved placeholders left behind by generic LLM writers; our honesty gate verifies every metric, employer name, credential, and technical term against your original work history so screening conversations align completely with what you lived and delivered.
        </p>
      </article>

      {/* FAQ Section */}
      <div className="border-t border-gray-200 dark:border-gray-800 pt-10 space-y-6">
        <h2 className="text-2xl font-bold text-gray-900 dark:text-gray-100 text-center">
          Frequently Asked Questions
        </h2>
        <div className="space-y-4">
          {FAQ_ITEMS.map((item, i) => (
            <div
              key={i}
              className="p-5 rounded-xl border border-gray-200/70 dark:border-gray-800 bg-white/50 dark:bg-gray-900/50 space-y-1.5"
            >
              <h3 className="font-semibold text-gray-900 dark:text-gray-100 text-sm md:text-base">
                {item.q}
              </h3>
              <p className="text-xs md:text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                {item.a}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
