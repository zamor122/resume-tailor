"use client";

import { useEffect } from "react";

const AFFILIATE_COOKIE = "art_ref";
const AFFILIATE_TTL_SECONDS = 90 * 24 * 60 * 60; // 90-day attribution window (ART-073)

/**
 * Persists `?ref=<code>` in a 90-day cookie + localStorage so referral commissions
 * attribute cleanly even when visitors return later to purchase.
 */
export default function AffiliateTracker() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const params = new URLSearchParams(window.location.search);
      const rawRef = params.get("ref") || params.get("via");
      if (!rawRef) return;
      const sanitized = rawRef.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
      if (!sanitized) return;

      document.cookie = `${AFFILIATE_COOKIE}=${encodeURIComponent(
        sanitized
      )}; Max-Age=${AFFILIATE_TTL_SECONDS}; Path=/; SameSite=Lax`;
      localStorage.setItem("airesumetailor_affiliate_ref", sanitized);
    } catch {
      // ignore storage errors
    }
  }, []);

  return null;
}
