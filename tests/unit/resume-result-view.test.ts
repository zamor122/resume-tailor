import { describe, it, expect } from "vitest";
import {
  mainPanelClassName,
  statsPanelClassName,
  mapResumeRetrieveResponse,
  type ResultViewMode,
  type ResultMobileTab,
} from "@/app/utils/resumeResultView";

const VIEW_MODES: ResultViewMode[] = ["changes", "resume", "diff", "compare"];
const MOBILE_TABS: ResultMobileTab[] = ["resume", "stats"];
const DISPLAY = ["block", "hidden", "flex", "grid", "inline-block"];

function displayUtilities(className: string, breakpoint: "" | "md:"): string[] {
  return className
    .split(/\s+/)
    .filter((c) =>
      breakpoint === ""
        ? DISPLAY.includes(c)
        : c.startsWith("md:") && DISPLAY.includes(c.slice(3))
    );
}

describe("ART-008: result panel visibility classes never conflict", () => {
  it.each(VIEW_MODES)("viewMode=%s: exactly one display utility per breakpoint", (viewMode) => {
    for (const mobileTab of MOBILE_TABS) {
      for (const cls of [
        mainPanelClassName(viewMode, mobileTab),
        statsPanelClassName(viewMode, mobileTab),
      ]) {
        expect(displayUtilities(cls, ""), cls).toHaveLength(1);
        expect(displayUtilities(cls, "md:").length, cls).toBeLessThanOrEqual(1);
      }
    }
  });

  it("mobile Match & Keywords tab shows stats and hides main in every view mode", () => {
    for (const viewMode of VIEW_MODES) {
      expect(statsPanelClassName(viewMode, "stats").split(/\s+/)).toContain("block");
      expect(statsPanelClassName(viewMode, "stats").split(/\s+/)).not.toContain("hidden");
      expect(mainPanelClassName(viewMode, "stats").split(/\s+/)).toContain("hidden");
    }
  });

  it("mobile resume tab shows main and hides stats in every view mode", () => {
    for (const viewMode of VIEW_MODES) {
      expect(mainPanelClassName(viewMode, "resume").split(/\s+/)).toContain("block");
      expect(statsPanelClassName(viewMode, "resume").split(/\s+/)).toContain("hidden");
    }
  });

  it("desktop: stats only in diff/compare, main always visible", () => {
    for (const mobileTab of MOBILE_TABS) {
      expect(statsPanelClassName("changes", mobileTab)).toContain("md:hidden");
      expect(statsPanelClassName("resume", mobileTab)).toContain("md:hidden");
      expect(statsPanelClassName("diff", mobileTab)).toContain("md:block");
      expect(statsPanelClassName("compare", mobileTab)).toContain("md:block");
      // Main must be visible at md even when the mobile stats tab is active.
      expect(mainPanelClassName("changes", mobileTab)).not.toContain("md:hidden");
      if (mobileTab === "stats") {
        expect(mainPanelClassName("diff", mobileTab)).toContain("md:block");
      }
    }
  });
});

describe("ART-001/ART-002: retrieve payload mapping keeps guest fields", () => {
  it("carries isGuestRun, guestExpiresAt and segments through", () => {
    const data = mapResumeRetrieveResponse(
      {
        success: true,
        originalResume: "original",
        tailoredResume: "tailored",
        obfuscatedResume: "obfuscated",
        resumeId: "resume-1",
        isUnlocked: false,
        isGuestRun: true,
        guestExpiresAt: "2026-12-28T00:00:00.000Z",
        segments: [{ type: "locked", count: 3 }],
        keywordGap: { foundInResume: ["TypeScript"], missingKeywords: ["Go"] },
      },
      "resume-1"
    );
    expect(data.isGuestRun).toBe(true);
    expect(data.guestExpiresAt).toBe("2026-12-28T00:00:00.000Z");
    expect(data.segments).toEqual([{ type: "locked", count: 3 }]);
    expect(data.keywordGap?.foundInResume).toEqual(["TypeScript"]);
  });

  it("defaults isGuestRun to false for claimed/signed-in runs", () => {
    const data = mapResumeRetrieveResponse(
      { originalResume: "o", tailoredResume: "t", obfuscatedResume: "x", isUnlocked: true },
      "resume-2"
    );
    expect(data.isGuestRun).toBe(false);
    expect(data.guestExpiresAt).toBeNull();
    expect(data.resumeId).toBe("resume-2");
  });
});
