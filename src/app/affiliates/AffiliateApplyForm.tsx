"use client";

import React, { useState } from "react";

export default function AffiliateApplyForm() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [channelUrl, setChannelUrl] = useState("");
  const [preferredCode, setPreferredCode] = useState("");
  const [audienceSummary, setAudienceSummary] = useState("");
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{ code: string; referralLink: string; message: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/affiliates/apply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          channelUrl: channelUrl.trim(),
          audienceSummary: audienceSummary.trim(),
          preferredCode: preferredCode.trim() || undefined,
          agreedTerms,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to submit application");
      }
      setConfirmation(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit application");
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmation) {
    return (
      <div className="neo-box bg-[#E6F7EF] border-2 border-[#0D7A58] rounded-xl p-6 space-y-2">
        <h3 className="text-lg font-mono font-bold text-[#065F46]">✓ Affiliate Application Submitted</h3>
        <p className="text-sm font-sans text-[#1C2028]">{confirmation.message}</p>
        <p className="text-xs font-mono text-[#1C2028]">
          Requested code: <strong>{confirmation.code}</strong> · Sample URL:{" "}
          <code className="bg-white px-1.5 py-0.5 rounded border border-[#0D7A58]">{confirmation.referralLink}</code>
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="aff-name" className="block text-xs font-mono font-bold uppercase mb-1">
            Full Name or Organization
          </label>
          <input
            id="aff-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
            className="w-full min-h-[44px] px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
          />
        </div>
        <div>
          <label htmlFor="aff-email" className="block text-xs font-mono font-bold uppercase mb-1">
            Payout &amp; Partner Email
          </label>
          <input
            id="aff-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="alex@careercoach.co"
            className="w-full min-h-[44px] px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
          />
        </div>
        <div>
          <label htmlFor="aff-channel" className="block text-xs font-mono font-bold uppercase mb-1">
            Website, Newsletter, or Social URL
          </label>
          <input
            id="aff-channel"
            type="text"
            required
            value={channelUrl}
            onChange={(e) => setChannelUrl(e.target.value)}
            placeholder="https://youtube.com/@yourchannel"
            className="w-full min-h-[44px] px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
          />
        </div>
        <div>
          <label htmlFor="aff-code" className="block text-xs font-mono font-bold uppercase mb-1">
            Preferred Referral Code (Optional)
          </label>
          <input
            id="aff-code"
            type="text"
            value={preferredCode}
            onChange={(e) => setPreferredCode(e.target.value)}
            placeholder="COACHALEX"
            className="w-full min-h-[44px] px-3 py-2 text-sm font-mono uppercase border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
          />
        </div>
      </div>

      <div>
        <label htmlFor="aff-audience" className="block text-xs font-mono font-bold uppercase mb-1">
          How do you reach job seekers?
        </label>
        <textarea
          id="aff-audience"
          required
          rows={3}
          value={audienceSummary}
          onChange={(e) => setAudienceSummary(e.target.value)}
          placeholder="Weekly newsletter / TikTok career tips / 1-on-1 coaching clients..."
          className="w-full p-3 text-sm border-2 border-[#1C2028] rounded bg-[#FAF7F0]"
        />
      </div>

      <label className="flex items-start gap-2.5 text-xs font-sans text-[#374151] cursor-pointer min-h-[44px]">
        <input
          type="checkbox"
          checked={agreedTerms}
          onChange={(e) => setAgreedTerms(e.target.checked)}
          required
          className="mt-0.5 h-4 w-4 accent-[#C8224A]"
        />
        <span>
          I agree to the program terms: no self-referrals, no bidding on &ldquo;AI Resume Tailor&rdquo; trademarked search terms, and commissions release monthly above the $25 threshold after the 7-day refund clearance window.
        </span>
      </label>

      {error && <p className="text-xs font-mono font-bold text-[#991B1B]">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="neo-btn min-h-[44px] px-6 py-2.5 bg-[#B8320A] hover:bg-[#991B1B] text-white font-mono font-bold text-xs uppercase border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
      >
        {submitting ? "Submitting..." : "Apply for 50% Affiliate Partner Code →"}
      </button>
    </form>
  );
}
