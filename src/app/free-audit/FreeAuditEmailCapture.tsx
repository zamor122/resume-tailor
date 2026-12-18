"use client";

import React, { useState } from "react";

export default function FreeAuditEmailCapture() {
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      const res = await fetch("/api/leads/free-audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          source: "free-audit",
          consent: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data?.error || "Could not send confirmation link. Please check your email address.");
        return;
      }
      setStatusMessage(
        data?.message ||
          "Check your inbox to confirm your email and receive the 2026 ATS Checklist."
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
      aria-labelledby="free-audit-email-heading"
      className="neo-box bg-[#FFFDF5] border-2 border-[#1C2028] shadow-[4px_4px_0px_#1C2028] rounded-xl p-6 space-y-4"
    >
      <div className="space-y-1">
        <span className="neo-tag bg-[#1C2028] text-white text-[10px] px-2.5 py-0.5 font-mono font-bold uppercase">
          FREE EMAIL CHECKLIST (DOUBLE OPT-IN)
        </span>
        <h2 id="free-audit-email-heading" className="text-xl font-mono font-bold text-[#1C2028]">
          Save the 2026 Workday &amp; Greenhouse ATS Checklist to Your Inbox
        </h2>
        <p className="text-sm font-sans text-[#374151]">
          Not ready to upload your resume on this device? Send yourself our formatting checklist and a direct link to start your free audit later. Zero spam; requires single confirmation click.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 max-w-xl">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <label htmlFor="free-audit-lead-email" className="sr-only">
            Email address for ATS checklist
          </label>
          <input
            id="free-audit-lead-email"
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
            {submitting ? "Sending..." : "Email Me Checklist"}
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
            Send me a one-time confirmation email with the ATS Audit Checklist and direct link (we never sell or share your email).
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
