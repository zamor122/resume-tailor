import React from "react";
import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "50% Affiliate Partner Program | AI Resume Tailor",
  description:
    "Earn 50% one-time commission on every AI Resume Tailor pass purchase you refer—90-day cookie window, zero subscription traps.",
  alternates: { canonical: "https://airesumetailor.com/affiliates" },
};

export default function AffiliatesPage() {
  return (
    <div className="min-h-screen bg-[#FAF7F0] text-[#1C2028] py-10 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="neo-box bg-white border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 sm:p-8 space-y-3">
          <span className="neo-tag bg-[#FF5722] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
            CREATOR &amp; CAREER COACH PARTNERSHIPS
          </span>
          <h1 className="text-3xl sm:text-4xl font-mono font-extrabold text-[#1C2028]">
            Earn 50% Commission on Every One-Time Pass
          </h1>
          <p className="text-sm sm:text-base font-sans text-[#374151] leading-relaxed">
            Recommend an ethical, zero-fabrication resume tool your audience actually trusts. Because we sell transparent one-time passes ($9–$79) instead of deceptive recurring subscriptions, visitors convert cleanly with almost zero buyer remorse.
          </p>
        </div>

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

        <div className="neo-box bg-white border-2 border-[#1C2028] rounded-xl p-6 space-y-3">
          <h2 className="text-lg font-mono font-bold">How Attribution Works</h2>
          <p className="text-sm font-sans text-[#374151]">
            Link directly to <code className="bg-[#FAF7F0] px-1.5 py-0.5 rounded border border-gray-300">https://airesumetailor.com/?ref=YOUR_CODE</code>. Our checkout automatically preserves your attribution code across Stripe Checkout and records qualifying commissions after our 7-day money-back hold window.
          </p>
          <div className="pt-2 flex flex-wrap gap-3">
            <a
              href="mailto:support@airesumetailor.com?subject=Affiliate%20Partner%20Code%20Request"
              className="neo-btn px-5 py-2.5 bg-[#FF5722] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
            >
              Request Your Affiliate Code →
            </a>
            <Link
              href="/coaches"
              className="neo-btn px-5 py-2.5 bg-[#FAF7F0] text-[#1C2028] font-mono font-bold text-xs uppercase border-2 border-[#1C2028]"
            >
              Need Bulk Codes for Clients?
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
