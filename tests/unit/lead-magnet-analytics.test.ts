import { describe, it, expect, vi, afterEach } from "vitest";
import {
  LEAD_MAGNET_EVENTS,
  sanitizeLeadMagnetProps,
  trackLeadMagnetEvent,
  utmPropsFromSearch,
} from "@/app/utils/leadMagnetAnalytics";

describe("lead-magnet analytics (PR #163 evidence conventions)", () => {
  afterEach(() => {
    delete (window as unknown as { posthog?: unknown }).posthog;
  });

  it("uses the agreed event names", () => {
    expect(LEAD_MAGNET_EVENTS.VIEWED).toBe("lead_magnet_viewed");
    expect(LEAD_MAGNET_EVENTS.SUBMITTED).toBe("lead_magnet_submitted");
  });

  it("keeps only allowlisted properties", () => {
    const out = sanitizeLeadMagnetProps({
      path: "/free-guide",
      source: "lead-magnet",
      utm_source: "producthunt",
      email: "jane@example.com",
      resume_text: "should never ship",
      tier: "7DAY",
    });
    expect(out).toEqual({
      path: "/free-guide",
      source: "lead-magnet",
      utm_source: "producthunt",
    });
  });

  it("rejects allowlisted string values that look like an email address", () => {
    const out = sanitizeLeadMagnetProps({ utm_campaign: "jane@example.com", path: "/free-guide" });
    expect(out).toEqual({ path: "/free-guide" });
  });

  it("extracts only utm_* params from a query string", () => {
    const out = utmPropsFromSearch("?utm_source=youtube&utm_medium=video&email=a@b.co&foo=bar");
    expect(out).toEqual({ utm_source: "youtube", utm_medium: "video" });
  });

  it("is a no-op (returns false, never throws) when PostHog is not live", () => {
    expect(trackLeadMagnetEvent(LEAD_MAGNET_EVENTS.VIEWED, { path: "/free-guide" })).toBe(false);
  });

  it("captures through window.posthog with sanitized props — never the email", () => {
    const capture = vi.fn();
    (window as unknown as { posthog?: unknown }).posthog = { capture };
    const ok = trackLeadMagnetEvent(LEAD_MAGNET_EVENTS.SUBMITTED, {
      path: "/free-guide",
      source: "lead-magnet",
      utm_source: "tiktok",
      email: "jane@example.com",
    });
    expect(ok).toBe(true);
    expect(capture).toHaveBeenCalledTimes(1);
    const [event, props] = capture.mock.calls[0];
    expect(event).toBe("lead_magnet_submitted");
    expect(JSON.stringify(props)).not.toContain("jane@example.com");
    expect(props).toEqual({ path: "/free-guide", source: "lead-magnet", utm_source: "tiktok" });
  });
});
