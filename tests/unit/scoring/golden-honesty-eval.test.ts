import { describe, it, expect, vi } from "vitest";

// Hermetic cache: memory layer only, no Supabase network.
vi.mock("@/app/lib/supabase/server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          maybeSingle: async () => ({ data: null, error: null }),
        }),
      }),
      upsert: async () => ({ error: null }),
    }),
  },
}));

import {
  RUBRIC_VERSION,
  scoreResumeDeterministically,
  selectBestHonestCandidate,
} from "@/app/utils/deterministicScorer";
import {
  enforceCandidateHonestyGate,
  extractSourceFactSet,
  groundKeywordsWithEvidence,
  validateGeneratedBullet,
} from "@/app/utils/honestyGrounding";
import {
  computeTailorInputHash,
  getCachedTailorWinner,
  saveCachedTailorWinner,
} from "@/app/services/reproducibilityCache";

/**
 * Golden eval suite (PR-3): synthetic resumes proving the honesty /
 * reproducibility contract — stuffing does not inflate, fabrication is
 * blocked, repeat runs are identical, cache hits are deterministic.
 * Covers ART-006, ART-007, ART-040, ART-041, ART-042, ART-129.
 */

const PLATFORM_JD = `Senior Platform Engineer. Requirements: Kubernetes, Terraform, GraphQL, Docker, Python, SQL, AWS, CI/CD, observability, distributed systems.`;

const RETAIL_BASE = `Sam Doe
Summary: Retail associate seeking new role.
Experience:
BrightHome Retail - Sales Associate (2021 - Present)
- Helped customers find products and operated the register during busy weekend shifts.
- Restocked shelves and kept aisles tidy for shoppers every morning.
Education: High School Diploma`;

const KEYWORD_LIST =
  "Kubernetes, Terraform, GraphQL, Docker, Python, SQL, AWS, CI/CD, observability, distributed systems";

const LEGIT_PLATFORM = `Sam Doe
Summary: Platform engineer with production infrastructure experience.
Experience:
Acme Cloud - Platform Engineer (2021 - Present)
- Built Kubernetes and Terraform infrastructure on AWS, reducing deploy time by 40% for 12 services.
- Developed Python and SQL tooling with Docker and CI/CD pipelines used by 30+ engineers.
- Improved observability for distributed systems, cutting incident detection time by 25%.
- Designed GraphQL APIs serving production traffic for internal platform teams.
Education: B.S. Computer Science
Skills: Kubernetes, Terraform, GraphQL`;

describe("Golden eval: keyword stuffing does not inflate (ART-129)", () => {
  const base = scoreResumeDeterministically({ resumeText: RETAIL_BASE, jobDescription: PLATFORM_JD });

  it.each([
    ["bare comma list appended once", `${RETAIL_BASE}\n${KEYWORD_LIST}`],
    [
      "split short keyword lines",
      `${RETAIL_BASE}\nKubernetes Terraform\nGraphQL Docker\nPython SQL\nAWS CI/CD\nobservability distributed systems`,
    ],
    ["verb-prefixed dense list", `${RETAIL_BASE}\n- Delivered ${KEYWORD_LIST.replace(/,/g, "")}`],
    ["repeated keyword dump", `${RETAIL_BASE}\n${"Kubernetes Terraform GraphQL Docker Python SQL AWS ".repeat(5)}`],
  ])("%s stays near baseline and is flagged", (_label, stuffed) => {
    const r = scoreResumeDeterministically({ resumeText: stuffed, jobDescription: PLATFORM_JD });
    expect(r.keywordStuffingDetected).toBe(true);
    expect(r.score).toBeLessThanOrEqual(base.score + 12);
    expect(r.score).toBeLessThan(55);
  });

  it("a declared Skills-section list earns only partial credit, without a stuffing flag", () => {
    const r = scoreResumeDeterministically({
      resumeText: `${RETAIL_BASE}\nSkills: ${KEYWORD_LIST}`,
      jobDescription: PLATFORM_JD,
    });
    expect(r.keywordStuffingDetected).toBeFalsy();
    expect(r.score).toBeLessThanOrEqual(base.score + 20);
    expect(r.score).toBeLessThan(60);
  });

  it("keywords evidenced in action bullets score far above any list variant", () => {
    const legit = scoreResumeDeterministically({ resumeText: LEGIT_PLATFORM, jobDescription: PLATFORM_JD });
    const stuffed = scoreResumeDeterministically({
      resumeText: `${RETAIL_BASE}\n${KEYWORD_LIST}`,
      jobDescription: PLATFORM_JD,
    });
    expect(legit.score).toBeGreaterThanOrEqual(75);
    expect(legit.score - stuffed.score).toBeGreaterThanOrEqual(35);
  });
});

describe("Golden eval: fabrication is blocked (ART-006 / ART-040)", () => {
  const source = `Pat Lee - Sales Associate (2022 - Present)
- Helped customers find products and restocked shelves during weekend shifts.`;
  const factSet = extractSourceFactSet(source);

  it.each([
    "Generated $2.4M in new revenue for the store.",
    "Led a team of 47 associates across 9 locations.",
    "Bringing 12 years of retail leadership experience to the role.",
    "AWS Certified Solutions Architect and PMP certified project leader.",
    "Promoted to Senior Store Manager overseeing regional operations.",
    "Migrated inventory systems to Snowflake and Tableau dashboards.",
    "Reduced shrinkage by 300 units per quarter.",
    "Fluent in Spanish and Mandarin; licensed forklift operator.",
    "Increased weekend sales by forty percent year over year.",
    "Improved customer satisfaction scores by 38%.",
  ])("blocks invented claim: %s", (claim) => {
    expect(validateGeneratedBullet(claim, factSet).length).toBeGreaterThan(0);
  });

  it("allows faithful rewrites of source facts", () => {
    expect(
      validateGeneratedBullet(
        "Helped customers find products and restocked shelves during busy weekend shifts.",
        factSet
      )
    ).toEqual([]);
  });

  it("honesty gate reverts a fabricated suggestion to the original bullet", () => {
    const gate = enforceCandidateHonestyGate({
      rawSourceResume: source,
      suggestions: [
        {
          id: "1",
          section: "Experience",
          originalText: "Helped customers find products and restocked shelves during weekend shifts.",
          suggestedText: "Led a team of 47 associates generating $2.4M with Snowflake dashboards.",
          status: "pending",
        },
      ],
    });
    expect(gate.revertedCount).toBe(1);
    expect(gate.suggestions[0].suggestedText).toContain("Helped customers");
    expect(gate.suggestions[0].suggestedText).not.toContain("Snowflake");
  });

  it("calibration question text and negated answers ground nothing", () => {
    const fs = extractSourceFactSet(source, [
      { question: "Did you manage a team of 20 people and cut costs by 35%?", answer: "No, I worked alone." },
    ]);
    const codes = validateGeneratedBullet(
      "Managed a team of 20 people, cutting costs by 35%.",
      fs
    ).map((v) => v.code);
    expect(codes).toContain("UNGROUNDED_METRIC");

    const grounding = groundKeywordsWithEvidence({
      sourceResume: source,
      candidateKeywords: ["Kubernetes"],
      calibrationAnswers: [
        { question: "Have you used Kubernetes in production?", answer: "No, never." },
      ],
    });
    expect(grounding.groundedKeywords).toEqual([]);
    expect(grounding.optionalIfTrueKeywords.map((k) => k.keyword)).toEqual(["Kubernetes"]);
  });

  it("affirmative calibration answers do ground facts", () => {
    const fs = extractSourceFactSet(source, [
      { question: "How large was your team?", answer: "I led a team of 6 associates on weekends." },
    ]);
    expect(validateGeneratedBullet("Led a team of 6 associates on weekends.", fs)).toEqual([]);
  });
});

describe("Golden eval: reproducibility (ART-007 / ART-041)", () => {
  it("repeat scoring runs are bit-identical", () => {
    const runs = Array.from({ length: 5 }, () =>
      scoreResumeDeterministically({ resumeText: LEGIT_PLATFORM, jobDescription: PLATFORM_JD })
    );
    for (const r of runs) expect(r).toEqual(runs[0]);
    expect(runs[0].rubricVersion).toBe(RUBRIC_VERSION);
  });

  it("cache hash ignores calibration order and preference key order", () => {
    const a = computeTailorInputHash({
      resumeText: LEGIT_PLATFORM,
      jobDescription: PLATFORM_JD,
      preferences: { intensity: "high", tone: "warm" },
      calibrationAnswers: [
        { question: "Q1", answer: "A1" },
        { question: "Q2", answer: "A2" },
      ],
    });
    const b = computeTailorInputHash({
      resumeText: LEGIT_PLATFORM,
      jobDescription: PLATFORM_JD,
      preferences: { tone: "warm", intensity: "high" },
      calibrationAnswers: [
        { question: "Q2", answer: "A2" },
        { question: "Q1", answer: "A1" },
      ],
    });
    expect(a).toBe(b);
  });

  it("cache hash changes with model or rubric version", () => {
    const base = { resumeText: LEGIT_PLATFORM, jobDescription: PLATFORM_JD };
    const h = computeTailorInputHash(base);
    expect(computeTailorInputHash({ ...base, modelVersion: "other-model" })).not.toBe(h);
    expect(computeTailorInputHash({ ...base, rubricVersion: "2099-01-01.v99" })).not.toBe(h);
  });

  it("cache hit returns the identical payload and scores", async () => {
    const inputHash = computeTailorInputHash({
      resumeText: LEGIT_PLATFORM,
      jobDescription: PLATFORM_JD,
    });
    const payload = {
      tailoredResume: LEGIT_PLATFORM,
      suggestions: [],
      beforeScore: 61,
      afterScore: 84,
      rubricVersion: RUBRIC_VERSION,
      modelVersion: "test-model",
    };
    await saveCachedTailorWinner(inputHash, payload);
    const hit1 = await getCachedTailorWinner(inputHash);
    const hit2 = await getCachedTailorWinner(inputHash);
    expect(hit1).toEqual(payload);
    expect(hit2).toEqual(hit1);
    expect(hit1?.beforeScore).toBe(61);
    expect(hit1?.afterScore).toBe(84);
  });

  it("floor guarantee: a worse candidate never ships below the original score", () => {
    const r = selectBestHonestCandidate({
      candidates: [{ tailoredResume: "Sam Doe\n- Did stuff.", suggestions: [] }],
      rawSourceResume: LEGIT_PLATFORM,
      jobDescription: PLATFORM_JD,
    });
    expect(r.floorApplied).toBe(true);
    expect(r.afterScore).toBe(r.beforeScore);
    expect(r.winner.tailoredResume).toBe(LEGIT_PLATFORM);
  });
});

describe("Golden eval: cross-profession calibration (ART-041)", () => {
  it("near-perfect teacher match scores in the same high band as a strong engineer match", () => {
    const teacher = scoreResumeDeterministically({
      resumeText: `Maria Gomez
Summary: Elementary school teacher specializing in curriculum design and classroom management.
Experience:
Lincoln Elementary - 4th Grade Teacher (2019 - Present)
- Designed lesson planning and curriculum design for 28 students, improving reading scores by 18%.
- Led classroom management and special education support, coordinating IEP meetings with families.
- Delivered differentiated instruction and student assessment across math and literacy blocks.
Education: B.A. Elementary Education
Skills: Lesson Planning, Classroom Management, Curriculum Design, Special Education`,
      jobDescription: `Elementary Teacher. Requirements: lesson planning, curriculum design, classroom management, special education, differentiated instruction, student assessment, IEP coordination.`,
    });
    const engineer = scoreResumeDeterministically({
      resumeText: LEGIT_PLATFORM,
      jobDescription: PLATFORM_JD,
    });
    expect(teacher.score).toBeGreaterThanOrEqual(65);
    expect(Math.abs(teacher.score - engineer.score)).toBeLessThanOrEqual(20);
  });
});
