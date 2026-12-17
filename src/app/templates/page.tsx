import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { PDF_TEMPLATES } from "@/app/constants/pdfTemplates";

export const metadata: Metadata = {
  title: "ATS-Friendly Resume Templates (PDF & Word DOCX) | AI Resume Tailor",
  description:
    "Browse single-column, selectable-text ATS resume templates exported to clean PDF, Word (.docx), and Markdown—engineered for Workday, Greenhouse, and Lever.",
  alternates: { canonical: "https://airesumetailor.com/templates" },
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

        <div className="text-center">
          <Link href="/ats-format-guide" className="text-sm font-mono font-bold text-[#FF5722] underline">
            Read our full 2026 ATS Resume Format Guide →
          </Link>
        </div>
      </div>
    </div>
  );
}
