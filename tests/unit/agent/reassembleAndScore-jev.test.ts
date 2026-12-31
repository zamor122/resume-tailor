// Dec 30: scoring is deterministic-rubric only. The coarse Jev alignment
// rating no longer overrides it (that bucketed real gains into 56->56 and
// was not reproducible). Filename kept for history.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { reassembleAndScoreNode } from "@/app/agent/nodes/reassembleAndScore";
import * as jevService from "@/app/services/jev";
import { scoreResumeDeterministically } from "@/app/utils/deterministicScorer";

const JD = "Operations Analyst. Requirements: inventory management, data analysis, Excel, vendor coordination, reporting.";
const RESUME = `Jordan Ellis
Summary
Operations specialist.
Experience
BrightPath Logistics – Operations Coordinator 2022 - Present
- Coordinated inventory counts and vendor deliveries
- Prepared weekly reports in Excel for managers
Skills
Excel, inventory
Education
B.A.`;

function state(over: Record<string, unknown> = {}): any {
  return {
    rawResume: RESUME,
    selectedJobDescription: JD,
    baselineScore: 50,
    sortedMissingKeywords: ["data analysis", "inventory management"],
    suggestions: [
      {
        id: "sug-1", section: "BrightPath Logistics – Operations Coordinator",
        originalText: "Coordinated inventory counts and vendor deliveries",
        suggestedText: "Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly",
        reason: "generic", keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 0,
      },
    ],
    userSuppliedFacts: [{ question: "How many stores?", answer: "12 stores" }],
    preferences: { intensity: "targeted" },
    ...over,
  };
}

describe("reassembleAndScoreNode deterministic scoring (Dec 30)", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("derives before/after from the deterministic rubric, never Jev, reproducibly", async () => {
    const jevSpy = vi.spyOn(jevService, "evaluateResumeAlignmentWithJev");
    const r1 = await reassembleAndScoreNode(state());
    const r2 = await reassembleAndScoreNode(state());
    expect(jevSpy).not.toHaveBeenCalled();
    expect(r1.beforeScore).toBe(scoreResumeDeterministically({ resumeText: RESUME, jobDescription: JD }).score);
    expect(r1.afterScore).toBeGreaterThan(r1.beforeScore!);
    expect(r2.beforeScore).toBe(r1.beforeScore);
    expect(r2.afterScore).toBe(r1.afterScore);
    expect(r1.improvementMetrics?.scoreImprovement).toBe(r1.afterScore! - r1.beforeScore!);
    // Per-change points reconcile exactly with the overall delta.
    const points = (r1.suggestions || []).reduce((n, s) => n + (s.scoreDeltaPoints ?? 0), 0);
    expect(points).toBe(r1.afterScore! - r1.beforeScore!);
    expect(r1.suggestions?.[0].reason).toContain("12 stores");
  });

  it("floor guarantee: tailored score never drops below before, no synthetic inflation", async () => {
    const r = await reassembleAndScoreNode(state({ suggestions: [], userSuppliedFacts: [] }));
    expect(r.afterScore).toBeGreaterThanOrEqual(r.beforeScore!);
    expect(r.improvementMetrics?.scoreImprovement).toBe(r.afterScore! - r.beforeScore!);
  });

  it("falls back to baseline when job description is missing", async () => {
    const r = await reassembleAndScoreNode(state({ selectedJobDescription: "", baselineScore: 60, keywordResult: { criticalKeywords: ["cloud"] } }));
    expect(r.beforeScore).toBe(60);
    expect(r.afterScore).toBeGreaterThanOrEqual(60);
  });

  it("suppresses trivial rewrites and weaves interview answers visibly", async () => {
    const r = await reassembleAndScoreNode(state({
      suggestions: [
        { id: "trivial", section: "RetailHub – Associate", originalText: "Responsible for stocking shelves and helping customers", suggestedText: "Stocked shelves and helped customers", reason: "x", keywords: [], status: "accepted", jobIndex: 1, bulletIndex: 0 },
        { id: "real", section: "BrightPath – Ops", originalText: "Prepared weekly reports in Excel for managers", suggestedText: "Prepared weekly Excel reports for managers", reason: "x", keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 1 },
      ],
      userSuppliedFacts: [{ question: "How many tickets?", answer: "roughly 300 tickets weekly" }],
    }));
    expect(r.suggestions?.map((s) => s.id)).toEqual(["real"]);
    expect(r.suggestions?.[0].suggestedText).toContain("roughly 300 tickets weekly");
    expect(r.finalResumeText).toContain("roughly 300 tickets weekly");
  });
});
