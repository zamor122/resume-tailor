import React from "react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ATS Resume Format Guide & Parsing Rules",
  description:
    "Learn exact ATS parsing rules: single-column layouts, reverse-chronological date formats, selectable PDF vs DOCX, and grounded keyword placement.",
  alternates: { canonical: "https://airesumetailor.com/ats-format-guide" },
  openGraph: {
    title: "ATS Resume Format Guide & Parsing Rules",
    description:
      "Prevent Workday, Greenhouse, and Taleo parser scrambling with clean headers, dates, and selectable export formats.",
    url: "https://airesumetailor.com/ats-format-guide",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

export default function AtsFormatGuidePage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-12 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <span className="neo-tag bg-[#1C2028] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            ATS FORMAT SPECIFICATION
          </span>
          <h1 className="text-3xl sm:text-4xl font-extrabold font-mono text-[#1C2028]">
            How Applicant Tracking Systems Actually Parse Your Resume
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            Modern enterprise ATS platforms (Workday, Greenhouse, Lever, iCIMS, Taleo) extract plain text top-to-bottom before ranking relevance. Follow these proven formatting rules so zero achievements get scrambled or dropped.
          </p>
        </div>

        <article className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 sm:p-8 space-y-5 text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">1. Single-Column Hierarchy Beats Sidebars</h2>
            <p>Multi-column tables and floating text boxes often merge left-column skills straight into right-column job dates. Stick to a clean vertical flow: Header → Summary → Work Experience → Skills → Education &amp; Certifications.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">2. Keep Contact Info Inside the Document Body</h2>
            <p>Never hide your email, phone number, or portfolio URL solely inside a Word Header/Footer element—several legacy parsers skip headers and footers completely.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">3. PDF vs Microsoft Word (.docx)</h2>
            <p>When an application accepts both, native selectable PDF preserves exact margins cleanly, while <code>.docx</code> works seamlessly for older corporate recruiting portals and staffing agencies. AI Resume Tailor exports both formats directly.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">4. Ground Keywords in Outcomes (Not Stuffing)</h2>
            <p>White-text keyword stuffing and unsubstantiated buzzword blocks trigger recruiter rejection immediately. Place authentic tools and domain phrases directly inside action-impact bullets showing what you delivered.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">5. Use Standard Reverse-Chronological Dates &amp; Distinct Sections</h2>
            <p>Always place clear month-year or year-year ranges (such as <code>Jan 2022 – Present</code> or <code>2019 – 2022</code>) directly beside or below each job title and employer. Keep Objective, Experience, Volunteer, Caregiving Sabbaticals, Education, and Certifications separated under distinct section headers so parsers never merge an OSHA license or clinical credential inside an academic degree block.</p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">6. Elements That Commonly Break Enterprise Parsers</h2>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>Skill progress bars, star ratings, and circular percentage gauges (ignored completely by plain-text extractors).</li>
              <li>Flattened rasterized PNG/JPEG exports disguised as PDF files (zero selectable text for ATS tokenizers).</li>
              <li>Unusual Unicode icons or glued multi-column sidebars where left-panel text collides into experience bullets.</li>
              <li>Unresolved template placeholders such as <code>[Insert Metric]</code> or <code>[X%]</code> accidentally left in final drafts.</li>
            </ul>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">7. File Naming, Bullet Scannability &amp; Recency Sizing</h2>
            <p>
              Name every exported resume cleanly using <code>FirstName_LastName_Role_Resume.pdf</code> or <code>.docx</code> without spaces or odd punctuation that some recruiter portals strip or reject. Keep bullets concise at one to two lines, prioritize measurable outcomes from the past three to five years with deeper bullet detail, and keep foundational career entries crisp and strictly chronological so both automated rankers and hiring managers scan your most relevant impact in under ten seconds.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">8. Career Breaks, Caregiving Sabbaticals &amp; Non-Standard Dates</h2>
            <p>
              Modern ATS parsers extract employment timelines accurately when planned career breaks, parental leave, or educational fellowships sit chronologically inside your Experience flow with straightforward labels (for example, <code>Career Sabbatical · Family Care (2022 – 2023)</code>) instead of merging gap dates into an adjacent employer. Keeping every prior role anchored to exact truthful month-year bounds prevents automated tenure calculators from flagging false overlapping employments.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-mono font-bold text-[#1C2028]">9. Quick Pre-Upload Verification Test</h2>
            <p>
              Open your final exported PDF and press Ctrl+A / Cmd+A, copy all text, and paste it into a plain-text editor before applying. Every section title, job title, company name, date range, and bullet point must read cleanly top-to-bottom in logical order with zero garbled symbols, dropped digits, or merged sidebars.
            </p>
          </section>

          <div className="pt-4 border-t border-gray-200 flex flex-wrap gap-3">
            <Link href="/#tailorResume" className="neo-btn min-h-[44px] inline-flex items-center px-5 py-2.5 bg-[#B8320A] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Audit Your Resume Format Free →
            </Link>
            <Link href="/templates" className="neo-btn min-h-[44px] inline-flex items-center px-5 py-2.5 bg-[#FAF7F0] text-[#1C2028] font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Browse ATS Templates
            </Link>
            <Link href="/resume-checker" className="neo-btn min-h-[44px] inline-flex items-center px-5 py-2.5 bg-white text-[#1C2028] font-mono font-bold text-xs uppercase border-2 border-[#1C2028]">
              Free ATS Score Checker
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}
