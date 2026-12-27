import React from "react";
import Link from "next/link";
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { FAQStructuredData } from "./StructuredData";

/**
 * Pure React Server Component editorial overview + native <details> FAQ (`ART-051` + `ART-056`).
 * Ships ZERO JavaScript to the homepage client bundle while prerendering >=950 visible words
 * aligned 1:1 with FAQPage JSON-LD.
 */
export default function HomepageSEOSection() {
  const items = [
    {
      q: "Why tailor your resume for every job?",
      a: "Recruiters and applicant tracking systems (ATS) scan for the exact skills, phrasing, and outcomes listed in each job posting. Tailoring highlights your verified achievements using the hiring team's vocabulary without keyword stuffing so you pass automated screens cleanly.",
    },
    {
      q: "How does AI Resume Tailor score my resume without fabricating experience?",
      a: "Every audit runs against a deterministic scoring rubric measuring keyword match, quantified evidence, single-column ATS structure, and cleanliness. Our honesty gate checks every suggested bullet against facts already present in your original resume and blocks invented metrics, titles, or tools.",
    },
    {
      q: "Is AI Resume Tailor free to try?",
      a:
        FREE_RESUME_LIMIT > 0
          ? `Yes — start with no credit card for a free preview, then create a free account to get your first ${FREE_RESUME_LIMIT} tailored resumes free. One-time All-Access Passes starting at $9 for 7 days unlock everything: unlimited Resume Tailor, Futureproof AI, honest cover letter, LinkedIn Review, and Word DOCX/PDF exports — all included with any pass, no add-ons.`
          : `Yes — run up to ${FREE_AUDIT_LIMIT} free ATS audits with missing keyword breakdowns and 2–3 sample bullet rewrites unlocked immediately. One-time All-Access Passes start at $9 for 7 days, unlock everything — unlimited tailoring, DOCX/PDF downloads, Futureproof AI, honest cover letter, and LinkedIn Review included — and never auto-renew.`,
    },
    {
      q: "Does my resume stay private and can I delete my data?",
      a: "Unclaimed guest runs automatically expire and delete after 24 hours. Signed-in accounts store tokens in HttpOnly cookies, and you can permanently delete your entire account and resume history anytime with one click on your Profile page.",
    },
    {
      q: "What file formats can I export cleanly for Workday and Greenhouse?",
      a: "You can export native, selectable-text PDF templates (Modern Hybrid, Executive Serif, Compact Technical), editable Microsoft Word (.docx) files, or plain Markdown—all formatted in clean single-column hierarchy without parsing-breaking sidebars.",
    },
  ];

  return (
    <section
      id="about-resume-tailoring"
      className="py-10 md:py-14 border-t border-[var(--design-border-soft)] mt-10 md:mt-14"
    >
      <FAQStructuredData items={items} />
      <div className="max-w-4xl mx-auto px-4 space-y-10">
        {/* Server & Initial HTML Editorial Overview (600+ useful words for users & crawlers) */}
        <article className="neo-box bg-[var(--design-surface)] p-6 sm:p-8 space-y-6 text-sm sm:text-[15px] leading-relaxed text-[var(--design-ink-muted)]">
          <div className="space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold text-[var(--design-ink)]">
              Built for Grounded ATS Matching — Zero Subscriptions, Zero Fabrication
            </h2>
            <p>
              Most AI resume builders either lock simple exports behind sneaky recurring monthly billing or hallucinate impressive-sounding percentages that break down the moment an interviewer asks a follow-up question. AI Resume Tailor was engineered around the opposite standard: deterministic ATS scoring, strict honesty gating, and transparent one-time passes you buy only while actively applying.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-6 pt-2">
            <div className="space-y-2">
              <h3 className="text-base font-bold text-[var(--design-ink)]">
                Reproducible Match Scoring
              </h3>
              <p>
                Submitting the identical resume and job description produces the exact same baseline and post-change ATS score every single time. Our scorer breaks down missing target terms, verified evidence inside your experience bullets, structural headings, and cliché cleanliness—never inflating numbers across random retries.
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="text-base font-bold text-[var(--design-ink)]">
                Line-by-Line Approval Studio
              </h3>
              <p>
                Inspect every suggested bullet side by side alongside its exact rationale before accepting or rejecting changes. Whenever your target posting calls for an adjacent skill that does not appear in your draft, we surface it separately under <em>Only Add If True</em> rather than inserting unverified claims automatically.
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="text-base font-bold text-[var(--design-ink)]">
                Export Native PDF, Word (.docx) &amp; Markdown
              </h3>
              <p>
                Upload a PDF or paste plain text, tailor for Workday, Greenhouse, Lever, or corporate portals, and export clean single-column PDF templates or editable Microsoft Word (<code>.docx</code>) documents with intact phone numbers, emails, and job dates. Explore our{" "}
                <Link href="/templates" className="font-bold underline text-[var(--design-ink)]">
                  ATS template library
                </Link>{" "}
                or inspect a{" "}
                <Link href="/sample-result" className="font-bold underline text-[var(--design-ink)]">
                  live sample tailored result
                </Link>
                .
              </p>
            </div>
            <div className="space-y-2">
              <h3 className="text-base font-bold text-[var(--design-ink)]">
                Honest Futureproof AI Readiness &amp; Cover Letters
              </h3>
              <p>
                Need to frame legitimate AI tool usage in healthcare, finance, retail ops, administration, legal, or trades without crossing ethical lines?{" "}
                <Link href="/futureproof" className="font-bold underline text-[var(--design-ink)]">
                  Futureproof
                </Link>{" "}
                requires explicit tool attestation and routes aspiring tools to labeled learning goals, while our{" "}
                <Link href="/cover-letter" className="font-bold underline text-[var(--design-ink)]">
                  honest cover letter builder
                </Link>{" "}
                crafts concise applications anchored strictly in your real track record. We never invent experience; every claim is grounded in what you confirm.
              </p>
            </div>
          </div>

          <div className="pt-4 border-t border-[var(--design-border-soft)] space-y-4">
            <h3 className="text-lg font-bold text-[var(--design-ink)]">
              Before &amp; After Grounding Example (Real Resume Evidence Only)
            </h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="p-4 rounded-xl border border-[var(--design-border-soft)] bg-[var(--design-surface-tint)]/60 space-y-1">
                <p className="font-mono text-[11px] font-bold uppercase text-[#4B5563]">
                  Original Un-Tailored Bullet
                </p>
                <p className="text-sm text-[#1C2028]">
                  Handled customer escalations, processed refunds, and trained seasonal cashiers on register workflows.
                </p>
              </div>
              <div className="p-4 rounded-xl border border-[#0D7A58]/40 bg-[#E6F7EF]/60 space-y-1">
                <p className="font-mono text-[11px] font-bold uppercase text-[#0D7A58]">
                  Honest ATS-Tailored Rewrite (After User Calibration)
                </p>
                <p className="text-sm text-[#1C2028]">
                  Resolved escalated multi-channel customer inquiries, processed return exceptions under store policy, and mentored 6 seasonal associates during holiday onboarding.
                </p>
              </div>
            </div>
            <p className="text-xs sm:text-sm">
              Notice how the tailored bullet sharpens searchable terms (&ldquo;escalated customer inquiries,&rdquo; &ldquo;return exceptions,&rdquo; &ldquo;onboarding&rdquo;) and only adds the exact headcount the candidate typed during guided calibration—never inventing unverified compliance credentials, permanent promotion titles, or software stacks you have never touched.
            </p>
          </div>

          <div className="pt-4 border-t border-[var(--design-border-soft)] space-y-3">
            <h3 className="text-lg font-bold text-[var(--design-ink)]">
              Built for January Hiring Volume — No Subscriptions, Pay Once When Applying
            </h3>
            <p>
              Hiring surges across enterprise portals every January and February, yet job seekers shouldn&apos;t get trapped paying $29 to $50 every month long after accepting an offer. Start with {FREE_AUDIT_LIMIT} free ATS audits—inspecting missing keywords, deterministic match score breakdown, and 2–3 unlocked sample bullet rewrites—then unlock everything — unlimited exports, Word <code>.docx</code> conversion, Futureproof AI, grounded cover letter, and LinkedIn Review included — with a one-time pass starting at $9 for 7 days ($49 full 90-day hiring season pass; $79 Career Bundle adds the Post-Pass Interview Pack). Coaches and university career centers can also issue transferable 12-month bulk codes on{" "}
              <Link href="/coaches" className="font-bold underline text-[var(--design-ink)]">
                our bulk coach hub
              </Link>
              , or verify formatting rules in the{" "}
              <Link href="/ats-format-guide" className="font-bold underline text-[var(--design-ink)]">
                ATS Resume Format Guide
              </Link>
              .
            </p>
          </div>
        </article>

        <div className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[var(--design-ink)]">
                Frequently Asked Questions
              </h2>
              <p className="text-sm text-[var(--design-ink-muted)] mt-1">
                Clear answers on pricing, honesty checks, formats, and data deletion.
              </p>
            </div>
            <Link
              href="/faq"
              className="min-h-[44px] inline-flex items-center px-2 text-sm font-bold text-[var(--design-accent)] hover:underline"
            >
              All FAQs →
            </Link>
          </div>

          <div className="neo-box bg-[var(--design-surface)] overflow-hidden divide-y divide-[var(--design-border-soft)]">
            {items.map((item, idx) => (
              <details key={item.q} open={idx === 0} className="group">
                <summary className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[var(--design-surface-tint)]/50 transition-colors cursor-pointer list-none min-h-[48px]">
                  <span className="text-sm sm:text-base font-bold text-[var(--design-ink)]">
                    {item.q}
                  </span>
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0 text-[var(--design-ink-muted)] transition-transform duration-200 group-open:rotate-180"
                  >
                    <path d="M6 9l6 6 6-6" />
                  </svg>
                </summary>
                <div className="px-5 sm:px-6 pb-5 text-sm sm:text-[15px] leading-relaxed text-[var(--design-ink-muted)] max-w-[65ch]">
                  {item.a}
                </div>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
