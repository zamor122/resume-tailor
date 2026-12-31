import { describe, expect, it } from "vitest";
import {
  allocateScoreDeltas,
  isTrivialRewrite,
  sortSuggestionsRecentFirst,
  specificChangeReason,
  weaveEvidenceFacts,
} from "@/app/utils/changeQuality";
import { scoreResumeDeterministically, RUBRIC_VERSION } from "@/app/utils/deterministicScorer";
import { groupSuggestionsBySection } from "@/app/utils/resumeReassemble";
import type { ResumeSuggestion } from "@/app/agent/state";

const sug = (p: Partial<ResumeSuggestion>): ResumeSuggestion => ({
  id: "s1", section: "BrightPath – Ops Coordinator", originalText: "Coordinated inventory counts",
  suggestedText: "Coordinated inventory counts across 12 stores", reason: "generic",
  keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 0, ...p,
});

describe("Dec 30 quality reconciliation", () => {
  it("scorer credits quantified scope from evidence, reproducibly (56->56 fix)", () => {
    const jd = "Operations Analyst. Requirements: inventory management, data analysis, Excel, process improvement, vendor coordination, reporting.";
    const before = `Jordan Ellis\nSummary\nOperations specialist.\nExperience\nBrightPath Logistics – Operations Coordinator 2022 - Present\n- Coordinated inventory counts and vendor deliveries\n- Prepared weekly reports in Excel for managers\nRetailHub – Store Associate 2019 - 2021\n- Helped customers and stocked shelves\nSkills\nExcel, inventory\nEducation\nB.A.`;
    const after = before
      .replace("- Coordinated inventory counts and vendor deliveries", "- Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly")
      .replace("- Prepared weekly reports in Excel for managers", "- Prepared weekly data analysis reports in Excel for 8 managers, cutting turnaround from 3 days to 1 day");
    const b = scoreResumeDeterministically({ resumeText: before, jobDescription: jd });
    const a1 = scoreResumeDeterministically({ resumeText: after, jobDescription: jd });
    const a2 = scoreResumeDeterministically({ resumeText: after, jobDescription: jd });
    expect(a1).toEqual(a2);
    expect(a1.score).toBeGreaterThan(b.score);
    expect(a1.evidenceScore).toBeGreaterThan(b.evidenceScore);
    expect(RUBRIC_VERSION).not.toBe("2026-12-26.v5");
  });

  it("weaves every interview answer visibly into a traceable bullet", () => {
    const out = weaveEvidenceFacts(
      [sug({}), sug({ id: "s2", bulletIndex: 1, originalText: "Prepared weekly reports in Excel", suggestedText: "Prepared weekly Excel reports for managers" })],
      [
        { question: "How many stores?", answer: "12 stores" },
        { question: "How many tickets?", answer: "roughly 300 tickets weekly" },
        { question: "What changed?", answer: "turnaround went from 3 days to 1 day" },
      ],
      [{ company: "BrightPath", title: "Ops Coordinator", dates: "2022 - Present", description: "- Coordinated inventory counts\n- Prepared weekly reports in Excel" }]
    );
    const joined = out.map((s) => s.suggestedText).join(" | ");
    expect(joined).toContain("12 stores");
    expect(joined).toContain("roughly 300 tickets weekly");
    expect(joined).toContain("3 days to 1 day");
    expect(out.some((s) => s.evidenceFacts?.length)).toBe(true);
    expect(out.map((s) => s.reason).join(" ")).toContain("you told us");
  });

  it("suppresses trivial synonym/filler rewrites but keeps evidence/keyword gains", () => {
    expect(isTrivialRewrite(sug({ originalText: "Responsible for stocking shelves and helping customers", suggestedText: "Stocked shelves and helped customers", jobIndex: 1 }))).toBe(true);
    expect(isTrivialRewrite(sug({ originalText: "Managed web services", suggestedText: "Oversaw web services" }))).toBe(true);
    expect(isTrivialRewrite(sug({}))).toBe(false);
    expect(isTrivialRewrite(sug({ originalText: "Prepared reports", suggestedText: "Prepared data analysis reports in Excel", keywords: ["data analysis"] }))).toBe(false);
  });

  it("rationale cites the specific evidence and job requirement", () => {
    const r = specificChangeReason(sug({ suggestedText: "Led inventory management across 12 stores", keywords: ["inventory management"], evidenceFacts: [{ question: "How many stores?", answer: "12 stores" }] }), ["inventory management"]);
    expect(r).toContain("12 stores");
    expect(r.toLowerCase()).toContain("inventory management");
    expect(r).not.toMatch(/strategic ownership|targeted keyword|leadership scope/i);
  });

  it("per-change deltas reconcile exactly with overall delta, including zero", () => {
    const items = [sug({ id: "a" }), sug({ id: "b", jobIndex: 1, suggestedText: "Stocked shelves for customers daily" }), sug({ id: "c", suggestedText: "Prepared Excel data analysis for 8 managers", keywords: ["data analysis"] })];
    for (const total of [0, 1, 7, 16]) {
      const out = allocateScoreDeltas(items, total);
      expect(out.reduce((n, s) => n + (s.scoreDeltaPoints ?? 0), 0)).toBe(total);
      expect(out.every((s) => (s.scoreDeltaPoints ?? 0) >= 0)).toBe(true);
    }
    // deterministic
    expect(allocateScoreDeltas(items, 7)).toEqual(allocateScoreDeltas(items, 7));
  });

  it("most recent job first in suggestions and section groups (ART-178)", () => {
    const sorted = sortSuggestionsRecentFirst([sug({ id: "old", jobIndex: 1 }), sug({ id: "new", jobIndex: 0 })]);
    expect(sorted.map((s) => s.id)).toEqual(["new", "old"]);
    const groups = groupSuggestionsBySection([], {
      summary: "Ops specialist",
      experience: [
        { company: "RetailHub", title: "Associate", dates: "2019 - 2021", description: "- Stocked shelves" },
        { company: "BrightPath", title: "Ops Coordinator", dates: "2022 - Present", description: "- Coordinated inventory" },
      ],
      skills: "Excel",
    } as never);
    const exp = groups.filter((g) => g.sectionType === "experience");
    expect(exp[0].title).toContain("BrightPath");
    expect(exp[0].orderIndex).toBeLessThan(exp[1].orderIndex);
    expect(groups.map((g) => g.auditRationale).join(" ")).not.toMatch(/Recent tenure strategic ownership/);
  });
});
