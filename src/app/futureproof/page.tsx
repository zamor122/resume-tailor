import type { Metadata } from "next";
import Link from "next/link";
import FutureproofClient from "./FutureproofClient";
import { safeJsonLd } from "@/app/utils/safeJsonLd";
import {
  BreadcrumbListStructuredData,
  FAQStructuredData,
} from "@/app/components/StructuredData";

export const metadata: Metadata = {
  title: "Futureproof — Frame Real AI Work Honestly",
  description:
    "Turn the real AI tools and workflows you have actually used into clear, honest resume language grounded in what you confirm—plus 30-second interview scripts.",
  alternates: {
    canonical: "https://airesumetailor.com/futureproof",
  },
  openGraph: {
    title: "Futureproof — Frame Real AI Work Honestly",
    description:
      "Turn confirmed AI experience into clear resume language without fabrication. Learning goals stay cleanly separate from prior work history.",
    url: "https://airesumetailor.com/futureproof",
    type: "website",
    siteName: "AI Resume Tailor",
    images: ["https://airesumetailor.com/opengraph-image"],
  },
};

const softwareSchema = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: "Futureproof by AI Resume Tailor",
  url: "https://futureproof.airesumetailor.com",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  description:
    "Standalone AI Experience Builder that matches real, industry-standard AI tools to your profession and weaves coherent, interview-ready AI usage into your resume.",
};

const ROLE_HUBS = [
  { slug: "doctor", label: "Physicians & Clinicians (HIPAA AI)" },
  { slug: "nurse", label: "Nurses & Care Teams" },
  { slug: "admin", label: "Admin & Executive Assistants" },
  { slug: "finance", label: "Finance & Accounting" },
  { slug: "legal", label: "Attorneys & Paralegals" },
  { slug: "teacher", label: "Teachers & Educators (FERPA AI)" },
  { slug: "sales", label: "Sales & Marketing" },
  { slug: "trades", label: "Trades & Field Operations" },
];

const FUTUREPROOF_FAQS = [
  {
    q: "How does Futureproof frame AI experience honestly without inventing anything?",
    a: "We never invent experience; every claim is grounded in what you confirm. You select only the specific AI tools you have genuinely used (with timeline confirmation), and any tools you haven't tried yet are placed separately under Active Learning Goals rather than past work experience.",
  },
  {
    q: "Will Futureproof put 2025 AI tools on older pre-2023 jobs?",
    a: "No. Futureproof includes automatic timeline protection: modern AI tools are only woven into recent roles (2023–Present), or placed cleanly into a dedicated Modern AI Workflows section if your listed roles are older.",
  },
  {
    q: "Is Futureproof free to try, and does it require a subscription?",
    a: "Yes — analyzing your resume, discovering your industry-standard AI tools, and viewing your first 2 before/after bullet upgrades is free with no credit card. Full exports and interview scripts unlock with a one-time AI Resume Tailor pass starting at $9 (zero subscriptions).",
  },
];

export default function FutureproofPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(softwareSchema) }}
      />
      <BreadcrumbListStructuredData
        items={[
          { name: "Home", item: "https://airesumetailor.com" },
          { name: "Futureproof AI Experience Builder", item: "https://airesumetailor.com/futureproof" },
        ]}
      />
      <FAQStructuredData items={FUTUREPROOF_FAQS} />

      <FutureproofClient />

      {/* Server-rendered SEO guide & role directory for crawlers and visitors */}
      <section className="bg-[#FAF7F0] text-[#1C2028] pb-16 px-4">
        <div className="max-w-3xl mx-auto space-y-10 border-t-2 border-[#1C2028]/15 pt-10">
          <div className="space-y-3">
            <h2 className="text-xl font-mono font-extrabold">
              AI Experience Guides by Profession
            </h2>
            <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
              Generic &ldquo;ChatGPT&rdquo; bullets get ignored by recruiters. Explore verified,
              industry-standard AI tools matched to your specific career:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {ROLE_HUBS.map((hub) => (
                <Link
                  key={hub.slug}
                  href={`/futureproof/${hub.slug}`}
                  className="min-h-[44px] px-4 py-3 rounded-xl bg-white border-2 border-[#1C2028] font-mono text-xs sm:text-sm font-bold text-[#1C2028] hover:bg-[#FFF4EF] hover:border-[#FF5722] transition-colors flex items-center justify-between"
                >
                  <span>{hub.label}</span>
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          </div>

          <article className="neo-box bg-white p-6 border-2 border-[#1C2028] rounded-xl space-y-3 text-sm font-sans text-[#374151] leading-relaxed">
            <h2 className="text-xl font-mono font-extrabold text-[#1C2028]">
              How Futureproof Keeps AI Resume Upgrades Strictly Honest &amp; Verifiable
            </h2>
            <p>
              Employers increasingly screen for practical fluency with industry-standard AI tools—whether ambient clinical documentation in healthcare, enterprise copilots in finance and legal ops, or practical drafting workflows in retail and education—yet generic &ldquo;prompt engineering&rdquo; fluff fails technical and behavioral interviews immediately. Futureproof bridges that gap without inventing work you never performed.
            </p>
            <p>
              During Step 1, our clause-aware analyzer scans your real resume roles and dates, strips negated phrases (&ldquo;never used X&rdquo;), excludes third-party team tools, checks tool launch years (preventing impossible pre-launch claims such as 2019 ChatGPT usage), and recommends verified tools mapped strictly to your industry. In Step 2, nothing is pre-selected: you attest solely to tools you genuinely used or select &ldquo;Want to learn&rdquo; to place aspirational tools into a separate Learning Goals section paired with 30-second honest interview talking points.
            </p>
            <h3 className="text-base font-mono font-bold text-[#1C2028] pt-2">
              Consumer Everyday Tools vs Regulated Enterprise Suites
            </h3>
            <p>
              Most job seekers in retail store management, customer support, education, logistics, trades, and small-business operations use practical everyday consumer tools such as ChatGPT, Claude, Gemini, Shopify Magic, or Square POS Insights rather than heavyweight corporate stacks. Futureproof separates consumer everyday assistants from regulated enterprise deployments across HIPAA clinical workflows, legal research platforms, and SAP or Workday supply-chain suites so your resume never misrepresents enterprise software you have not touched.
            </p>
            <h3 className="text-base font-mono font-bold text-[#1C2028] pt-2">
              Timeline Protection &amp; Preparing for Screening Questions
            </h3>
            <p>
              Recruiters routinely challenge impossible timelines such as attributing 2023–2025 generative AI copilots back onto 2017–2021 roles, or listing certifications as classroom attendance only. Every confirmed tool receives realistic 2023–Present date boundaries, keeps consumer brand names verbatim without silently upgrading consumer familiarity into enterprise claims, and includes spoken 30-second interview talking points explaining human verification, privacy controls, and measurable workflow speedups you actually own.
            </p>
            <div className="pt-2 flex flex-wrap gap-3">
              <Link href="/" className="min-h-[44px] inline-flex items-center font-mono text-xs font-bold underline text-[#B8320A]">
                Open Full ATS Resume Tailor →
              </Link>
              <Link href="/pricing" className="min-h-[44px] inline-flex items-center font-mono text-xs font-bold underline text-[#1C2028]">
                View One-Time Passes ($9–$79) →
              </Link>
            </div>
          </article>

          <div className="space-y-4">
            <h2 className="text-xl font-mono font-extrabold">
              Frequently Asked Questions
            </h2>
            <div className="space-y-3">
              {FUTUREPROOF_FAQS.map((item) => (
                <div
                  key={item.q}
                  className="neo-box bg-white p-4 border-2 border-[#1C2028] rounded-xl space-y-1.5"
                >
                  <h3 className="font-mono font-bold text-sm text-[#1C2028]">{item.q}</h3>
                  <p className="text-sm font-sans text-[#374151] leading-relaxed">{item.a}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
