import { describe, it, expect } from "vitest";
import {
  RUBRIC_VERSION,
  scoreResumeDeterministically,
  computeKeywordPanel,
  selectBestHonestCandidate,
} from "@/app/utils/deterministicScorer";
import {
  extractSourceFactSet,
  validateGeneratedBullet,
  enforceFullResumeHonestyGuard,
} from "@/app/utils/honestyGrounding";
import { parseResume } from "@/app/utils/resumeParser";

describe("Round 2 Regressions — Deterministic Scoring, Honesty Gate & Resume Parser", () => {
  it("ART-006 / ART-040: detects and strips ungrounded clinical & SaaS fabrication claims", () => {
    const nurseResume = [
      "Taylor Brooks, RN",
      "Medical-Surgical Registered Nurse | Harbor Hospital (2020 - Present)",
      "- Provided bedside post-operative nursing care for 5 acute-care patients per shift.",
      "- Administered oral and IV medications with zero documentation discrepancies.",
    ].join("\n");

    const hallucinated = [
      "Taylor Brooks, RN",
      "Medical-Surgical Registered Nurse | Harbor Hospital (2020 - Present)",
      "- Titrated IV heparin and insulin drip protocols in ICU step-down bays across 5 patients.",
      "- HIPAA-certified charge nurse overseeing cardiac telemetry.",
    ].join("\n");

    const factSet = extractSourceFactSet(nurseResume);
    const v1 = validateGeneratedBullet(
      "- Titrated IV heparin and insulin drip protocols in ICU step-down bays across 5 patients.",
      factSet
    );
    expect(v1.length).toBeGreaterThanOrEqual(1);

    const guarded = enforceFullResumeHonestyGuard({
      rawSourceResume: nurseResume,
      tailoredResume: hallucinated,
    });
    expect(guarded.revertedLines).toBeGreaterThanOrEqual(1);
    expect(guarded.resumeText.toLowerCase()).not.toContain("heparin");
    expect(guarded.resumeText.toLowerCase()).not.toContain("insulin drip");
    expect(guarded.resumeText.toLowerCase()).not.toContain("step-down");
  });

  it("ART-042 / ART-088: keyword panel eliminates stopword filler, respects word boundaries, and separates found vs missing strictly against raw resume", () => {
    const rawResume = [
      "Morgan Reed",
      "SUMMARY",
      "Account Executive managing SMB software renewals and territory plans.",
      "EXPERIENCE",
      "Account Executive, Northstar Apps (2021 - Present)",
      "- Managed renewal accounts and annual contract negotiations in Salesforce CRM.",
    ].join("\n");

    const jd =
      "Seeking Account Executive to drive growth, work in a team, and scale ARR expansion and SaaS pipeline with Kubernetes skills.";

    const panel = computeKeywordPanel(rawResume, jd);
    const allTerms = [...panel.foundInResume, ...panel.missingKeywords].map((t) =>
      t.toLowerCase()
    );
    for (const filler of ["to", "in", "requires", "drive", "grow"]) {
      expect(allTerms).not.toContain(filler);
    }

    const foundSet = new Set(panel.foundInResume.map((t) => t.toLowerCase()));
    for (const missing of panel.missingKeywords) {
      expect(foundSet.has(missing.toLowerCase())).toBe(false);
    }
    expect(foundSet.has("kubernetes")).toBe(false);
  });

  it("ART-007 / ART-041 / ART-090: deterministic scorer produces identical results for identical inputs and preserves floor guarantee", () => {
    const rawResume = [
      "Alex Chen",
      "Senior Software Engineer | Summit Systems (2021 - Present)",
      "- Built Node.js and PostgreSQL billing APIs handling 1.2M daily requests.",
      "- Automated CI/CD test checks in GitHub Actions cutting deploy rollbacks by 40%.",
    ].join("\n");
    const jd =
      "Senior Backend Engineer: Node.js, TypeScript, PostgreSQL, REST APIs, CI/CD reliability, distributed tracing.";

    const candidateA = rawResume.replace("billing APIs", "REST APIs & PostgreSQL billing services");
    const candidateB = rawResume + "\n- Built ungrounded Kubernetes rocket thrusters.";

    const res1 = selectBestHonestCandidate({
      candidates: [
        { tailoredResume: candidateA, suggestions: [] },
        { tailoredResume: candidateB, suggestions: [] },
      ],
      rawSourceResume: rawResume,
      jobDescription: jd,
    });
    const res2 = selectBestHonestCandidate({
      candidates: [
        { tailoredResume: candidateA, suggestions: [] },
        { tailoredResume: candidateB, suggestions: [] },
      ],
      rawSourceResume: rawResume,
      jobDescription: jd,
    });

    expect(RUBRIC_VERSION).toBe("2026-12-17.v3");
    expect(res1.beforeScore).toBe(res2.beforeScore);
    expect(res1.afterScore).toBe(res2.afterScore);
    expect(res1.afterScore).toBeGreaterThanOrEqual(res1.beforeScore);
    expect(
      scoreResumeDeterministically({ resumeText: rawResume, jobDescription: jd }).score
    ).toBe(res1.beforeScore);
  });

  it("ART-005 / ART-050: parser rejects email domain as portfolio, excludes date years from education field, and retains full SKILLS section", () => {
    const resume = [
      "Casey Jordan",
      "casey.jordan@cliniccare.org | Austin, TX",
      "SUMMARY",
      "Registered Nurse with pediatric and triage experience.",
      "EDUCATION",
      "B.S. in Nursing | University of Texas | 2018",
      "SKILLS",
      "Epic EHR, Triage Assessment, IV Therapy, Pediatric Care, ACLS, PALS",
    ].join("\n");

    const parsed = parseResume(resume);
    expect(parsed.contactInfo.portfolio || "").not.toContain("cliniccare.org");
    expect(parsed.education?.[0]?.field || "").not.toMatch(/2018/);
    const allSkills = [
      ...parsed.skills.technical,
      ...parsed.skills.soft,
      ...parsed.skills.certifications,
    ].join(" ");
    expect(allSkills).toContain("Epic EHR");
    expect(allSkills).toContain("Pediatric Care");
  });
});
