import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import AffiliateApplyForm from "./AffiliateApplyForm";
import { affiliatePayoutsActive, AFFILIATE_PAYOUTS_INACTIVE_MESSAGE } from "@/app/config/affiliate";

export function generateMetadata(): Metadata {
  const active = affiliatePayoutsActive();
  return {
    title: active ? "50% Affiliate Partner Program & Creator Terms" : "Affiliate Partner Program (Payouts Not Yet Active)",
    description: active
      ? "Earn 50% one-time commission on every AI Resume Tailor pass purchase you refer—90-day cookie window, $25 monthly payouts, zero subscription traps."
      : "Affiliate applications are open for review. Payouts are not yet active; no commission is payable until the program is formally activated.",
    alternates: { canonical: "https://airesumetailor.com/affiliates" },
    openGraph: {
      title: active ? "50% Affiliate Partner Program & Creator Terms" : "Affiliate Partner Program (Payouts Not Yet Active)",
      description: active
        ? "50% commission on one-time passes ($9–$79), 90-day cookie window, and transparent payout & brand-bidding rules."
        : "Applications recorded for review; payouts not yet active.",
      url: "https://airesumetailor.com/affiliates",
      images: ["https://airesumetailor.com/opengraph-image"],
    },
  };
}

export default function AffiliatesPage() {
  const payoutsActive = affiliatePayoutsActive();
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <span className="neo-tag bg-[#FF5722] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            CREATOR &amp; CAREER COACH PARTNERSHIPS
          </span>
          <h1 className="text-3xl sm:text-4xl font-mono font-extrabold text-[#1C2028]">
            {payoutsActive ? "Earn 50% Commission on Every One-Time Pass" : "Affiliate Program — Payouts Not Yet Active"}
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            Recommend an ethical, zero-fabrication resume tool your audience actually trusts. Because we sell transparent one-time passes ($9–$79) instead of deceptive recurring subscriptions, visitors convert cleanly with almost zero buyer remorse.
          </p>
        </div>

        {!payoutsActive && (
          <div data-testid="affiliate-payouts-inactive" role="note" className="neo-box bg-[#FFFBEB] border-2 border-[#1C2028] rounded-xl p-5 text-sm font-sans text-[#374151]">
            <strong>Payouts not yet active.</strong> {AFFILIATE_PAYOUTS_INACTIVE_MESSAGE} Terms below describe the program as planned once activated.
          </div>
        )}
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="neo-box bg-white border-2 border-[#1C2028] p-5 rounded-xl space-y-1">
            <p className="text-xs font-mono font-bold text-[#FF5722]">COMMISSION</p>
            <p className="text-2xl font-mono font-extrabold">50% Per Sale</p>
            <p className="text-xs font-sans text-gray-600">Net of payment processing fees across all passes ($9 to $79).</p>
          </div>
          <div className="neo-box bg-white border-2 border-[#1C2028] p-5 rounded-xl space-y-1">
            <p className="text-xs font-mono font-bold text-[#10B981]">ATTRIBUTION</p>
            <p className="text-2xl font-mono font-extrabold">90-Day Cookie</p>
            <p className="text-xs font-sans text-gray-600">Share `?ref=yourcode` anywhere; returning buyers stay attributed for 90 days.</p>
          </div>
          <div className="neo-box bg-white border-2 border-[#1C2028] p-5 rounded-xl space-y-1">
            <p className="text-xs font-mono font-bold text-[#1C2028]">HOLD &amp; INTEGRITY</p>
            <p className="text-2xl font-mono font-extrabold">7-Day Refund Hold</p>
            <p className="text-xs font-sans text-gray-600">Protects payouts against chargebacks and blocks self-referral purchases automatically.</p>
          </div>
        </div>

        <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-5">
          <div className="space-y-2">
            <h2 className="text-lg font-mono font-bold">Attribution, Payout Threshold &amp; Program Terms</h2>
            <p className="text-sm font-sans text-[#374151] leading-relaxed">
              Link directly to <code className="bg-[#FAF7F0] px-1.5 py-0.5 rounded border border-gray-300">https://airesumetailor.com/?ref=YOUR_CODE</code>. Our checkout automatically preserves your attribution code across Stripe Checkout and records qualifying 50% net commissions after our 7-day refund hold window.
            </p>
            <ul className="list-disc pl-5 text-sm font-sans text-[#374151] space-y-1">
              <li><strong>Payout Threshold &amp; Schedule:</strong> Verified balances of <strong>$25 USD or more</strong> pay out monthly on the 1st business day after transactions clear the 7-day refund window.</li>
              <li><strong>Link vs. Coupon Precedence:</strong> Partner promo codes and <code>?ref=</code> URL attribution preserve your tracking in Stripe checkout; if both link and a separate coupon exist, last-touch creator code takes priority.</li>
              <li><strong>Prohibited Methods:</strong> Paid search ads bidding on &ldquo;AI Resume Tailor&rdquo; brand terms, coupon-aggregator extension injection, self-referrals (blocked automatically), and fake claims are ineligible for payouts.</li>
            </ul>
          </div>

          <div className="pt-2 border-t border-gray-200 space-y-4">
            <h3 className="text-base font-mono font-bold text-[#1C2028]">
              Apply Online (Instant Confirmation)
            </h3>
            <AffiliateApplyForm />
            <div className="pt-2 flex flex-wrap gap-4 items-center text-xs font-mono">
              <Link
                href="/coaches"
                className="min-h-[44px] inline-flex items-center px-4 py-2 bg-[#FAF7F0] text-[#1C2028] font-bold uppercase border-2 border-[#1C2028]"
              >
                Need Bulk Codes for Clients?
              </Link>
              <a
                href="mailto:support@airesumetailor.com?subject=Affiliate%20Partner%20Inquiry"
                className="min-h-[44px] inline-flex items-center px-2 underline text-[#374151]"
              >
                Prefer email? Contact support@airesumetailor.com
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
