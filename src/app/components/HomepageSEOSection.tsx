"use client";

import React, { useState } from "react";
import Link from "next/link";
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { FAQStructuredData } from "./StructuredData";

/**
 * Rich editorial overview + FAQ section below the fold (`ART-051`).
 * Keeps visible HTML editorial copy (600–900 words) aligned 1:1 with FAQPage JSON-LD.
 */
export default function HomepageSEOSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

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
          ? `Yes — start with no credit card for a free preview, then create a free account to get your first ${FREE_RESUME_LIMIT} tailored resumes free. One-time All-Access Passes starting at $9 unlock every service (Resume Tailor, Futureproof AI, Cover Letters, and Word DOCX/PDF exports).`
          : `Yes — run up to ${FREE_AUDIT_LIMIT} free ATS audits with missing keyword breakdowns and 2–3 sample bullet rewrites unlocked immediately. One-time All-Access Passes start at $9 for 48 hours, unlock unlimited tailoring, DOCX/PDF downloads, Futureproof AI, and never auto-renew.`,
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
                crafts concise applications anchored strictly in your real track record.
              </p>
            </div>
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
              className="text-sm font-bold text-[var(--design-accent)] hover:underline"
            >
              All FAQs →
            </Link>
          </div>

          <div className="neo-box bg-[var(--design-surface)] overflow-hidden divide-y divide-[var(--design-border-soft)]">
            {items.map((item, idx) => {
              const isOpen = openIndex === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenIndex(isOpen ? null : idx)}
                    className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-left hover:bg-[var(--design-surface-tint)]/50 transition-colors"
                  >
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
                      className={`shrink-0 text-[var(--design-ink-muted)] transition-transform duration-200 ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    >
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  {isOpen && (
                    <div className="px-5 sm:px-6 pb-5 text-sm sm:text-[15px] leading-relaxed text-[var(--design-ink-muted)] max-w-[65ch]">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
