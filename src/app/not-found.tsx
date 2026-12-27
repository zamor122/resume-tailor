import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page Not Found",
  robots: { index: false, follow: false },
};

// Branded 404 with recovery paths (PR-9 long-tail): a dead link should offer
// the free audit, pricing, and tools instead of Next.js's bare default page.
export default function NotFound() {
  return (
    <div className="container mx-auto px-4 py-16 max-w-xl">
      <div className="neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[5px_5px_0px_#1C2028] p-8 rounded-2xl space-y-5">
        <span className="neo-tag inline-block bg-[#FF5722] text-white text-[10px] font-mono font-bold px-2.5 py-0.5 border border-[#1C2028]">
          404 — PAGE NOT FOUND
        </span>
        <h1 className="text-2xl font-mono font-bold text-[#1C2028]">
          That page doesn&apos;t exist (anymore)
        </h1>
        <p className="text-sm font-mono text-gray-700 leading-relaxed">
          The link may be old or mistyped. Your saved resumes and paid access
          are unaffected — pick up where you left off:
        </p>
        <div className="flex flex-wrap gap-3 pt-2">
          <Link
            href="/"
            className="neo-btn inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider bg-[#FF5722] hover:bg-[#F4511E] text-white border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] rounded-lg"
          >
            Free Resume Audit
          </Link>
          <Link
            href="/pricing"
            className="neo-btn inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider bg-white hover:bg-[#F4F1EA] text-[#1C2028] border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] rounded-lg"
          >
            Pricing
          </Link>
          <Link
            href="/tools"
            className="neo-btn inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider bg-white hover:bg-[#F4F1EA] text-[#1C2028] border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] rounded-lg"
          >
            Free Tools
          </Link>
          <Link
            href="/profile"
            className="neo-btn inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-xs font-mono font-bold uppercase tracking-wider bg-white hover:bg-[#F4F1EA] text-[#1C2028] border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028] rounded-lg"
          >
            My Resumes
          </Link>
        </div>
      </div>
    </div>
  );
}
