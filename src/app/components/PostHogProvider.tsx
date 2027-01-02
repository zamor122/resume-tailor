"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { captureEvidence, EVIDENCE_EVENTS } from "@/app/services/posthog";
import { captureUtmParams } from "@/app/utils/utm";

/**
 * Evidence-stack pageviews: initializes PostHog (cookieless, env-gated —
 * a no-op when NEXT_PUBLIC_POSTHOG_KEY is unset) and captures one manual
 * $pageview per route change with the visit's UTM params attached, so
 * campaign traffic (jan-blitz videos, Product Hunt, directories) can be
 * tied to funnel outcomes. Path only — never the query string beyond the
 * allowlisted UTM keys, and never page content.
 */
export default function PostHogProvider() {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    const utm = captureUtmParams();
    captureEvidence(EVIDENCE_EVENTS.PAGEVIEW, {
      path: pathname,
      ...(utm?.source && { utm_source: utm.source }),
      ...(utm?.medium && { utm_medium: utm.medium }),
      ...(utm?.campaign && { utm_campaign: utm.campaign }),
      ...(utm?.content && { utm_content: utm.content }),
      ...(utm?.term && { utm_term: utm.term }),
    });
  }, [pathname]);

  return null;
}
