import { describe, it, expect } from "vitest";
import {
  RUBRIC_VERSION,
  computeKeywordPanel,
  scoreResumeDeterministically,
  selectBestHonestCandidate,
} from "@/app/utils/deterministicScorer";
import {
  enforceCandidateHonestyGate,
  extractSourceFactSet,
  groundKeywordsWithEvidence,
  stripUnresolvedPlaceholders,
  validateGeneratedBullet,
} from "@/app/utils/honestyGrounding";
import { computeTailorInputHash } from "@/app/services/reproducibilityCache";

const GOLDEN_FIXTURES = [
  {
    name: "Software Engineer matching SWE JD",
    resume: `Alex Chen
alex@example.com | (555) 010-2847
Summary: Full-stack TypeScript and React software engineer with 5+ years scaling cloud web apps.
Experience:
Acme Cloud - Senior Software Engineer (Jan 2022 - Present)
- Built Node.js and PostgreSQL REST APIs reducing p95 latency by 32% for 200k+ daily users.
- Deployed Kubernetes microservices on AWS with automated CI/CD GitHub Actions pipelines.
Skills: TypeScript, React, Node.js, PostgreSQL, AWS, Kubernetes, CI/CD, SQL`,
    jd: `Senior Software Engineer
Responsibilities: Design scalable React and TypeScript web frontends, architect Node.js and PostgreSQL backend services on AWS, maintain CI/CD pipelines and Kubernetes deployments.
Requirements: 4+ years SQL, React.js, Node.js, AWS.`,
    expectedMin: 72,
    expectedMax: 95,
  },
  {
    name: "Warehouse Associate matching Logistics JD",
    resume: `Marcus Bell
(555) 019-4421 | marcus@example.com
Experience:
Redwood Fulfillment - Warehouse Associate (2020 - Present)
- Picked, packed, and audited 320+ daily customer orders with 99.4% inventory accuracy.
- Operated sit-down forklift and RF scanner safely under OSHA guidelines.
Skills: Forklift, OSHA, Inventory Management, Shipping, Receiving, Pallet Jack`,
    jd: `Warehouse Specialist
Responsibilities: Load and unload freight via forklift, maintain OSHA safety compliance, conduct cycle counts and inventory management using RF scanners for shipping and receiving.`,
    expectedMin: 65,
    expectedMax: 95,
  },
  {
    name: "Mismatched JD drops score sharply (JD quality sensitivity regression)",
    resume: `Marcus Bell
(555) 019-4421 | marcus@example.com
Experience:
Redwood Fulfillment - Warehouse Associate (2020 - Present)
- Picked and packed 320+ daily orders using RF scanner and forklift.`,
    jd: `Principal Pediatric Neurosurgeon
Requirements: Board Certified Neurosurgeon, M.D., craniotomy, intraoperative neuromonitoring, HIPAA compliance, EHR surgical charting.`,
    expectedMin: 15,
    expectedMax: 52,
  },
];

describe("Golden Reproducibility & Deterministic Scoring Suite (ART-007 / ART-040 / ART-041 / ART-042)", () => {
  it("produces bit-identical scores and keyword panels across repeated evaluations", () => {
    for (const fixture of GOLDEN_FIXTURES) {
      const r1 = scoreResumeDeterministically({ resumeText: fixture.resume, jobDescription: fixture.jd });
      const r2 = scoreResumeDeterministically({ resumeText: fixture.resume, jobDescription: fixture.jd });
      expect(r1).toEqual(r2);
      expect(r1.rubricVersion).toBe(RUBRIC_VERSION);
      expect(r1.score).toBeGreaterThanOrEqual(fixture.expectedMin);
      expect(r1.score).toBeLessThanOrEqual(fixture.expectedMax);
    }
  });

  it("produces significantly lower score when pairing a warehouse resume with an unrelated neurosurgeon JD", () => {
    const matched = scoreResumeDeterministically({
      resumeText: GOLDEN_FIXTURES[1].resume,
      jobDescription: GOLDEN_FIXTURES[1].jd,
    });
    const mismatched = scoreResumeDeterministically({
      resumeText: GOLDEN_FIXTURES[2].resume,
      jobDescription: GOLDEN_FIXTURES[2].jd,
    });
    expect(matched.score - mismatched.score).toBeGreaterThanOrEqual(20);
  });

  it("computes identical cache hashes for equivalent normalized inputs", () => {
    const h1 = computeTailorInputHash({
      resumeText: "  Alex Chen \r\n Engineer  ",
      jobDescription: "Seeking  TypeScript engineer",
      modelVersion: "m1",
      rubricVersion: RUBRIC_VERSION,
    });
    const h2 = computeTailorInputHash({
      resumeText: "Alex Chen\nEngineer",
      jobDescription: "Seeking TypeScript engineer",
      modelVersion: "m1",
      rubricVersion: RUBRIC_VERSION,
    });
    expect(h1).toBe(h2);
  });

  it("blocks compliance upgrades, acting->permanent manager, mentor->manager, invented clinical skills, and [X%] placeholders (ART-040 / ART-067)", () => {
    const source = `Pat Rivera
Med-Surg RN (Acting Charge Lead)
- Maintained HIPAA-conscious bedside documentation and mentored 3 new nurses.`;
    const factSet = extractSourceFactSet(source);

    expect(
      validateGeneratedBullet("Maintained HIPAA-compliant ICU IV titration protocols.", factSet).map((v) => v.code)
    ).toEqual(expect.arrayContaining(["COMPLIANCE_UPGRADE", "INVENTED_CLINICAL_SKILL"]));

    expect(
      validateGeneratedBullet("Managed a team of 3 nurses as Nurse Manager across PCU.", factSet).map((v) => v.code)
    ).toEqual(expect.arrayContaining(["TITLE_UPGRADE", "MENTOR_TO_MANAGER", "INVENTED_CLINICAL_SKILL"]));

    const stripped = stripUnresolvedPlaceholders("Improved SLA adherence by [X%] across Q4.");
    expect(stripped.hadPlaceholders).toBe(true);
    expect(stripped.cleaned).not.toContain("[X%]");
    expect(stripped.cleaned).toContain("measurably");
  });

  it("disqualifies dishonest candidates during Best-of-N selection and guarantees floor >= original (ART-007 / ART-040)", () => {
    const raw = `Pat Rivera
- Supported HIPAA-conscious patient intake on Med-Surg floor.
- Mentored 2 new nurses on daily rounding.`;
    const jd = "Med-Surg RN with patient care, documentation, and team mentoring.";

    const dishonestCandidate = {
      tailoredResume: "HIPAA-compliant Nurse Manager directing PCU IV titration with 95% outcome boost.",
      suggestions: [
        {
          id: "s1",
          section: "Experience",
          originalText: "Supported HIPAA-conscious patient intake on Med-Surg floor.",
          suggestedText: "Directed HIPAA-compliant PCU IV titration improving outcomes by 95%.",
          status: "pending" as const,
        },
      ],
    };

    const honestCandidate = {
      tailoredResume: `Pat Rivera
- Supported HIPAA-conscious patient intake on Med-Surg floor with thorough bedside care.
- Mentored 2 new nurses on structured daily rounding workflows.`,
      suggestions: [
        {
          id: "s1",
          section: "Experience",
          originalText: "Supported HIPAA-conscious patient intake on Med-Surg floor.",
          suggestedText: "Delivered HIPAA-conscious patient intake and bedside documentation on Med-Surg floor.",
          status: "pending" as const,
        },
      ],
    };

    const result = selectBestHonestCandidate({
      candidates: [dishonestCandidate, honestCandidate],
      rawSourceResume: raw,
      jobDescription: jd,
    });

    expect(result.honestyRejectedCount).toBe(1);
    expect(result.winner.tailoredResume).not.toContain("IV titration");
    expect(result.winner.tailoredResume).not.toContain("HIPAA-compliant");
    expect(result.afterScore).toBeGreaterThanOrEqual(result.beforeScore);
  });

  it("excludes filler words and already-present synonyms from missingKeywords (ART-042)", () => {
    const panel = computeKeywordPanel(
      "Built React and Postgres services in AWS.",
      "Seeking strong candidate experienced in React.js, PostgreSQL, AWS, ability, using, team."
    );
    expect(panel.foundInResume.map((s) => s.toLowerCase())).toEqual(
      expect.arrayContaining(["react.js", "aws"])
    );
    expect(panel.missingKeywords.map((s) => s.toLowerCase())).not.toContain("ability");
    expect(panel.missingKeywords.map((s) => s.toLowerCase())).not.toContain("using");
    expect(panel.missingKeywords.map((s) => s.toLowerCase())).not.toContain("postgresql");
  });

  it("routes ungrounded keywords to optionalIfTrue with default-off gate (ART-006)", () => {
    const grounding = groundKeywordsWithEvidence({
      sourceResume: "Managed SQL reporting and TypeScript dashboards.",
      candidateKeywords: ["SQL", "Kubernetes", "GraphQL"],
    });
    expect(grounding.groundedKeywords.map((k) => k.keyword)).toEqual(["SQL"]);
    expect(grounding.optionalIfTrueKeywords.map((k) => k.keyword)).toEqual(["Kubernetes", "GraphQL"]);
  });

  it("honesty gate reverts hallucinated suggestions to original phrasing cleanly", () => {
    const gate = enforceCandidateHonestyGate({
      rawSourceResume: "Mentored interns on HIPAA-conscious ticketing workflows.",
      suggestions: [
        {
          id: "1",
          section: "Experience",
          originalText: "Mentored interns on HIPAA-conscious ticketing workflows.",
          suggestedText: "Managed a team of 8 engineers delivering HIPAA-compliant ticketing saving 45%.",
          status: "pending",
        },
      ],
    });
    expect(gate.violationCount).toBeGreaterThan(0);
    expect(gate.revertedCount).toBe(1);
    expect(gate.suggestions[0].suggestedText).toBe(
      "Mentored interns on HIPAA-conscious ticketing workflows."
    );
  });
});
