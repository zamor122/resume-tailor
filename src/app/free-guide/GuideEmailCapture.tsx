"use client";

import React, { useEffect, useState } from "react";
import {
  LEAD_MAGNET_EVENTS,
  trackLeadMagnetEvent,
  utmPropsFromSearch,
} from "@/app/utils/leadMagnetAnalytics";

const GUIDE_PDF_PATH = "/guides/beat-the-ats-honestly.pdf";

export default function GuideEmailCapture({
  confirmed,
}: {
  confirmed?: string;
}) {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    trackLeadMagnetEvent(LEAD_MAGNET_EVENTS.VIEWED, {
      path: "/free-guide",
      source: "lead-magnet",
      ...utmPropsFromSearch(window.location.search),
    });
  }, []);

  if (confirmed === "1") {
    return (
      <section
        aria-labelledby="free-guide-download-heading"
        className="neo-box bg-[#FFFDF5] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4"
      >
        <div className="space-y-1">
          <span className="neo-tag bg-[#0D7A58] text-white text-[10px] px-2.5 py-0.5 font-mono font-bold uppercase">
            Email Confirmed
          </span>
          <h2 id="free-guide-download-heading" className="text-xl font-mono font-bold text-[#1C2028]">
            Your Guide Is Ready
          </h2>
          <p className="text-sm font-sans text-[#374151]">
            Thanks for confirming. Download <strong>Beat the ATS Honestly</strong> (PDF, 13 pages) below — and
            you&apos;re on the list for our occasional honest resume-tips emails. We never sell or share your email.
          </p>
        </div>
        <a
          href={GUIDE_PDF_PATH}
          download
          className="neo-btn min-h-[44px] inline-flex items-center px-6 py-3 bg-[#C8224A] hover:bg-[#A91B3D] text-white font-mono text-sm font-bold rounded-full border-2 border-[#1C2028] shadow-[3px_3px_0px_#1C2028]"
        >
          Download the Free Guide (PDF) →
        </a>
      </section>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!consent) {
      setErrorMessage("Please check the consent box so we can send your confirmation link.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/leads/guide", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          consent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data?.error || "Could not send confirmation link. Please check your email address.");
        return;
      }
      trackLeadMagnetEvent(LEAD_MAGNET_EVENTS.SUBMITTED, {
        path: "/free-guide",
        source: "lead-magnet",
        ...utmPropsFromSearch(window.location.search),
      });
      setStatusMessage(
        data?.message ||
          "Check your inbox to confirm your email — your guide download unlocks right after."
      );
      setEmail("");
      setConsent(false);
    } catch {
      setErrorMessage("Network error while submitting. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="free-guide-email-heading"
      className="neo-box bg-[#FFFDF5] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4"
    >
      <div className="space-y-1">
        <span className="neo-tag bg-[#1C2028] text-white text-[10px] px-2.5 py-0.5 font-mono font-bold uppercase">
          Free Guide (Double Opt-In)
        </span>
        <h2 id="free-guide-email-heading" className="text-xl font-mono font-bold text-[#1C2028]">
          Get “Beat the ATS Honestly” in Your Inbox
        </h2>
        <p className="text-sm font-sans text-[#374151]">
          Enter your email and we&apos;ll send one confirmation link. Click it and the PDF download unlocks here —
          plus you&apos;ll receive our occasional resume-tips emails. We never sell or share your email.
        </p>
      </div>

      {confirmed === "invalid" && (
        <p role="alert" className="text-xs font-mono font-bold text-[#991B1B]">
          That confirmation link was invalid or expired. Enter your email below and we&apos;ll send a fresh one.
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-3 max-w-xl">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="lead-magnet-email" className="sr-only">
            Email address for the free guide
          </label>
          <input
            id="lead-magnet-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-lg bg-white border-2 border-[#1C2028] text-sm font-sans text-[#1C2028]"
          />
          <button
            type="submit"
            disabled={submitting}
            className="neo-btn min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1C2028] hover:bg-black text-white font-mono text-xs font-bold uppercase tracking-wider border-2 border-[#1C2028] disabled:opacity-50"
          >
            {submitting ? "Sending..." : "Email Me the Guide"}
          </button>
        </div>

        <label className="flex items-start gap-2.5 text-xs font-sans text-[#374151] cursor-pointer">
          <input
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#C8224A]"
          />
          <span>
            Send me the confirmation email for the free guide and occasional AI Resume Tailor resume-tips emails
            (we never sell or share your email).
          </span>
        </label>

        {errorMessage && (
          <p role="alert" className="text-xs font-mono font-bold text-[#991B1B]">
            {errorMessage}
          </p>
        )}
        {statusMessage && (
          <p role="status" className="text-xs font-mono font-bold text-[#065F46]">
            ✓ {statusMessage}
          </p>
        )}
      </form>
    </section>
  );
}
