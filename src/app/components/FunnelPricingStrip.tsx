"use client";
import Link from "next/link";
import { useEffect } from "react";
import { TIME_BASED_TIERS } from "@/app/config/pricing";
import { FUNNEL_EVENTS, trackFunnel } from "@/app/services/funnelAnalytics";

/** ART-144: every completed free run ends with pricing + locked value visible. */
export default function FunnelPricingStrip({ source = "free_run" }: { source?: string }) {
  const entry = TIME_BASED_TIERS.reduce((a, b) => (a.price <= b.price ? a : b));
  useEffect(() => { trackFunnel(FUNNEL_EVENTS.PRICING_VIEWED, { step: "pricing", source, entryPrice: entry.price }); }, [source, entry.price]);
  return (
    <section data-testid="funnel-pricing-strip" aria-label="Pass pricing" className="neo-box bg-white border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-5 space-y-3">
      <h2 className="font-mono font-bold text-[#1C2028]">Unlock the full result — ${entry.price.toFixed(2)} for {entry.durationDays} days</h2>
      <ul className="text-sm text-[#374151] list-disc pl-5 space-y-1">
        <li>Locked: full tailored bullets with accept/deny control</li>
        <li>Locked: PDF, DOCX &amp; Markdown exports</li>
        <li>Locked: cover letter, LinkedIn review &amp; interview pack — everything included, never auto-renews</li>
      </ul>
      <Link href="/pricing" data-testid="funnel-pricing-cta" className="neo-btn inline-flex min-h-[44px] items-center px-5 py-2.5 bg-[#FF5722] text-white font-mono font-bold text-sm border-2 border-[#1C2028]">
        See pass pricing →
      </Link>
    </section>
  );
}
