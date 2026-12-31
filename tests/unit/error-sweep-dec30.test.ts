import { describe, expect, it } from "vitest";
import { stripUnresolvedPlaceholders, enforceFullResumeHonestyGuard } from "@/app/utils/honestyGrounding";
import { weaveEvidenceFacts } from "@/app/utils/changeQuality";
import { buildUserSuppliedFactsBlock } from "@/app/utils/elicitation";
import { computeKeywordPanel, scoreResumeDeterministically } from "@/app/utils/deterministicScorer";
import { parseChunkBulletsResponse } from "@/app/utils/chunkBulletParser";
import { computeTailorInputHash } from "@/app/services/reproducibilityCache";
import { DEFAULT_PREFERENCES } from "@/app/types/tailoringPreferences";
import { buildMetricsInstruction } from "@/app/prompts/tailoringPresets";

describe("error sweep Dec 30 regressions", () => {
  it("strips every placeholder form the prompt used to generate", () => {
    for (const s of ["Cut time by [Y hours]", "Grew [increased efficiency by X%]", "Hi [Your Name]", "Role [Job Title]", "Up {{percent}}", "Did [insert metric]", "[TODO] ship", "Up [15%]"]) {
      const r = stripUnresolvedPlaceholders(s);
      expect(r.hadPlaceholders).toBe(true);
      expect(r.cleaned).not.toMatch(/\[|\{\{/);
    }
  });

  it("honesty guard validates headings and short credential lines", () => {
    const r = enforceFullResumeHonestyGuard({
      rawSourceResume: "Jane Doe\nCashier at Cafe\n- Served customers daily at the register",
      tailoredResume: "Jane Doe\n# Senior Director, Kubernetes\nPMP Certified\n- Served customers daily at the register",
    });
    expect(r.resumeText).not.toContain("Kubernetes");
    expect(r.resumeText).not.toContain("PMP");
  });

  it("negated interview answers are never woven or presented as facts", () => {
    const out = weaveEvidenceFacts(
      [{ id: "1", section: "Experience", originalText: "Built internal tools for support team", suggestedText: "Built internal tools for support team", reason: "", keywords: [], status: "accepted" } as never],
      [{ question: "Did you use Kubernetes?", answer: "No, never used Kubernetes" }],
      []
    );
    expect(JSON.stringify(out)).not.toContain("never used Kubernetes");
    expect(buildUserSuppliedFactsBlock([{ question: "K8s?", answer: "No, never used it" }])).toBe("");
  });

  it("ordinary English does not ground Next.js/Node.js/React", () => {
    const panel = computeKeywordPanel(
      "Seeking next role in retail. Operated a node in network. Customers reacting well.",
      "Need Next.js, Node.js and React experience."
    );
    expect(panel.foundInResume.map((k) => k.toLowerCase())).not.toContain("next.js");
    expect(panel.foundInResume.map((k) => k.toLowerCase())).not.toContain("node.js");
    expect(panel.foundInResume.map((k) => k.toLowerCase())).not.toContain("react");
  });

  it("calendar years earn no quantified-evidence credit", () => {
    const jd = "Operations analyst role requiring reporting and process improvement experience daily.";
    const withYears = scoreResumeDeterministically({ resumeText: "Experience\n- Delivered 2024 projects and 2023 systems and 2022 applications for the team", jobDescription: jd });
    const without = scoreResumeDeterministically({ resumeText: "Experience\n- Delivered projects and systems and applications for the team", jobDescription: jd });
    expect(withYears.evidenceScore).toBe(without.evidenceScore);
  });

  it("keyword panel lists reconcile with totals", () => {
    const jd = Array.from({ length: 18 }, (_, i) => `skill${i}`).join(" ");
    const panel = computeKeywordPanel("skill0 skill1", jd);
    expect(panel.foundInResume.length + panel.missingKeywords.length).toBe(panel.totalKeywords);
  });

  it("chunk parser never reuses one item for two bullets", () => {
    const { tailoredBullets } = parseChunkBulletsResponse({
      llmText: JSON.stringify({ items: [{ index: 0, suggestedText: "Constructed a reporting tool for managers" }, { index: 0, suggestedText: "Constructed a reporting tool for managers" }] }),
      origBullets: ["Built a reporting tool", "Maintained the sales dashboard"],
      sectionGroupId: "g1",
      sectionGroupTitle: "Acme – Analyst",
      sortedMissingKeywords: [],
    } as never);
    expect(tailoredBullets.join("\n")).toContain("Maintained the sales dashboard");
  });

  it("cache hash preserves line structure", () => {
    const a = computeTailorInputHash({ resumeText: "Jane\n- Built tools\n- Led team", jobDescription: "Analyst" });
    const b = computeTailorInputHash({ resumeText: "Jane - Built tools - Led team", jobDescription: "Analyst" });
    expect(a).not.toBe(b);
  });

  it("metrics default is strict and no mode instructs invention", () => {
    expect(DEFAULT_PREFERENCES.metricsMode).toBe("strict");
    for (const mode of ["strict", "placeholders", "benchmarks"] as const) {
      const text = buildMetricsInstruction(mode);
      expect(text).not.toMatch(/insert an editable|Quantify context realistically/i);
    }
  });
});
