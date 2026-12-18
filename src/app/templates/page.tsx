import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { PDF_TEMPLATES } from "@/app/constants/pdfTemplates";

export const metadata: Metadata = {
  title: "ATS Resume Templates (PDF & Word DOCX)",
  description:
    "Browse single-column, selectable-text ATS resume templates exported to clean PDF, Word (.docx), and Markdown—engineered for Workday, Greenhouse, and Lever.",
  alternates: { canonical: "https://airesumetailor.com/templates" },
  openGraph: {
    title: "ATS Resume Templates (PDF & Word DOCX)",
    description:
      "Single-column selectable PDF and editable Word (.docx) resume layouts built for enterprise ATS parsing.",
    url: "https://airesumetailor.com/templates",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function TemplatesPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <div className="max-w-5xl mx-auto space-y-8">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <span className="neo-tag bg-[#10B981] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            NATIVE ATS TEMPLATES
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            Clean Single-Column ATS Resume Templates
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] max-w-3xl leading-relaxed">
            Fancy multi-column Canva graphics frequently break automated parsers in Workday, iCIMS, and Taleo. Every AI Resume Tailor layout exports cleanly as selectable PDF, editable Microsoft Word (<code>.docx</code>), and plain Markdown.
          </p>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
          {PDF_TEMPLATES.map((tpl) => (
            <div key={tpl.id} className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 flex flex-col justify-between space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-mono font-bold">{tpl.name}</h2>
                  {tpl.previewLabel && (
                    <span className="neo-tag bg-[#FF5722] text-white text-[10px] px-2 py-0.5 font-mono font-bold">
                      {tpl.previewLabel}
                    </span>
                  )}
                </div>
                <p className="text-sm font-sans text-[#374151] leading-relaxed">{tpl.description}</p>
              </div>
              <Link
                href="/#tailorResume"
                className="neo-btn block text-center py-2.5 px-4 bg-[#1C2028] text-white font-mono font-bold text-xs uppercase border border-[#1C2028]"
              >
                Tailor With This Layout →
              </Link>
            </div>
          ))}
        </div>

        <section className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-5 text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
          <h2 className="text-2xl font-mono font-bold text-[#1C2028]">
            Why Single-Column Templates Outperform Graphic Designs in Workday &amp; Greenhouse
          </h2>
          <p>
            Over 70% of mid-size and enterprise employers ingest applications through Applicant Tracking Systems such as Workday, Greenhouse, Lever, iCIMS, and Taleo before a hiring manager reviews any file. Multi-column templates created in graphic-design suites frequently export vector text boxes or layered tables whose reading order scrambles left-to-right across unrelated columns—merging a 2019–2023 employment date directly into your Skills block or truncating your phone number.
          </p>
          <p>
            Every AI Resume Tailor template guarantees strict top-to-bottom single-column text flow, standardized H2 section headings (Summary, Experience, Skills, Education, Certifications), clean plain ASCII bullet alignment, and preserved contact lines inside the primary body margin. Whether you export selectable native PDF for modern visual review or editable Microsoft Word (<code>.docx</code>) for legacy staffing portals, your structure stays clean and searchable.
          </p>
          <h3 className="text-lg font-mono font-bold text-[#1C2028] pt-2">
            Choosing the Right Layout for Your Stage &amp; Field
          </h3>
          <ul className="list-disc pl-5 space-y-2">
            <li><strong>Modern Hybrid:</strong> Balanced spacing and crisp bold role headers suited for product, engineering, customer success, operations, and mid-career generalists targeting corporate SaaS or enterprise teams.</li>
            <li><strong>Executive Serif:</strong> Classic boardroom hierarchy designed for directors, VPs, clinical leads, legal counsel, and finance professionals prioritizing understated typographic clarity over decorative flourishes.</li>
            <li><strong>Compact Technical:</strong> Higher information density that keeps senior engineers, DevOps/SRE specialists, nurses with multi-unit rotations, and seasoned operators on a crisp 1-to-2 page footprint without shrinking readability.</li>
          </ul>
          <p>
            Unlike subscription resume builders that hold your downloaded resume hostage unless you pay recurring monthly renewals, any template pairs directly with our reproducible free ATS audit and unlocks across PDF, <code>.docx</code>, and Markdown formats with a single one-time pass starting at $9.
          </p>
          <div className="pt-2 flex flex-wrap gap-4 items-center">
            <Link href="/ats-format-guide" className="min-h-[44px] inline-flex items-center text-sm font-mono font-bold text-[#B8320A] underline">
              Read the 2026 ATS Resume Format Guide →
            </Link>
            <Link href="/sample-result" className="min-h-[44px] inline-flex items-center text-sm font-mono font-bold text-[#1C2028] underline">
              View a Sample Tailored Document →
            </Link>
            <Link href="/pricing" className="min-h-[44px] inline-flex items-center text-sm font-mono font-bold text-[#0D7A58] underline">
              See One-Time Passes ($9–$79) →
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
