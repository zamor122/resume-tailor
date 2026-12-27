import { describe, it, expect, vi } from "vitest";
import { intakeParserNode } from "@/app/agent/nodes/intakeParser";
import { bulletPlannerNode } from "@/app/agent/nodes/bulletPlanner";
import { surgicalTailorNode } from "@/app/agent/nodes/surgicalTailor";
import { reassembleAndScoreNode } from "@/app/agent/nodes/reassembleAndScore";
import type { AgentState } from "@/app/agent/state";
import { DEFAULT_PREFERENCES } from "@/app/types/tailoringPreferences";

vi.mock("@/app/services/model-fallback", () => ({
  generateWithFallback: vi.fn().mockResolvedValue({
    text: "- Engineered high performance cloud pipelines",
    modelUsed: "mock-model",
  }),
}));

describe("Resume Tailor Agent Pipeline Flow", () => {
  const sampleResume = `# John Doe
john@example.com | 555-123-4567 | San Francisco, CA

## Summary
Software Engineer with 4 years of experience building web applications with React and Node.js.

## Experience
Senior Full Stack Engineer - Acme Tech - 2022 - Present
- Built and maintained React frontend applications with Redux.
- Designed RESTful backend services using Node.js and PostgreSQL.
- Improved CI/CD deployment pipeline efficiency by 25%.

Software Developer - Startup Labs - 2020 - 2022
- Developed responsive web interfaces.
- Collaborated with QA team to fix bugs.

## Skills
JavaScript, TypeScript, React, Node.js, PostgreSQL, Git

## Education
B.S. in Computer Science - State University - 2020
`;

  const sampleJob = `
We are looking for a Senior Full Stack Engineer.
Must have experience in:
- TypeScript and React
- Node.js and AWS Cloud Infrastructure
- Scalable Microservices
`;

  it("Step 1: intakeParser parses resume structure into structured AST", async () => {
    const initialState: AgentState = {
      rawResume: sampleResume,
      rawJobDescription: sampleJob,
      preferences: DEFAULT_PREFERENCES,
      logs: [],
      errors: [],
    };

    const parsedState = await intakeParserNode(initialState);
    expect(parsedState.resumeAST).toBeDefined();
    expect(parsedState.resumeAST?.experience.length).toBeGreaterThan(0);
    expect(parsedState.resumeAST?.skills.technical.length).toBeGreaterThan(0);
    expect(parsedState.resumeAST?.summary).toContain("Software Engineer");
  });

  it("Step 2: bulletPlanner plans targeted changes based on intensity", () => {
    const stateWithAST: AgentState = {
      rawResume: sampleResume,
      rawJobDescription: sampleJob,
      preferences: { ...DEFAULT_PREFERENCES, intensity: "targeted" },
      resumeAST: {
        summary: "Software Engineer with experience",
        experience: [
          {
            title: "Senior Full Stack Engineer",
            company: "Acme Tech",
            dates: "2022 - Present",
            description: "- Built React apps\n- Designed RESTful services",
          },
        ],
        skills: { technical: ["React", "Node.js"], soft: [] },
        education: [],
        sections: ["Summary", "Experience", "Skills"],
      },
      sortedMissingKeywords: ["AWS Cloud Infrastructure", "Microservices"],
      logs: [],
      errors: [],
    };

    const planned = bulletPlannerNode(stateWithAST);
    expect(planned.bulletPlan).toBeDefined();
    expect(planned.bulletPlan?.summaryChange).toBe(true);
    expect(planned.bulletPlan?.jobBulletChanges.length).toBeGreaterThan(0);
  });

  it("Step 3: reassembleAndScore rebuilds final markdown and calculates improvement", async () => {
    const tailoredState: AgentState = {
      rawResume: sampleResume,
      rawJobDescription: sampleJob,
      preferences: DEFAULT_PREFERENCES,
      resumeAST: {
        summary: "Software Engineer with 4 years of experience building web applications with React and Node.js.",
        experience: [
          {
            title: "Senior Full Stack Engineer",
            company: "Acme Tech",
            dates: "2022 - Present",
            description: "- Built React apps\n- Designed RESTful services",
          },
        ],
        skills: { technical: ["React", "Node.js"], soft: [] },
        education: [],
        sections: ["Summary", "Experience", "Skills"],
      },
      tailoredSummary: "Senior Full Stack Engineer with expertise in React, Node.js, and PostgreSQL web applications.",
      tailoredBulletsByJob: [
        "- Built React frontend applications with Redux\n- Designed RESTful backend services using Node.js and PostgreSQL",
      ],
      baselineScore: 65,
      logs: [],
      errors: [],
    };

    const scored = await reassembleAndScoreNode(tailoredState);
    expect(scored.finalResumeText).toBeDefined();
    expect(scored.finalResumeText).toContain("expertise in React, Node.js, and PostgreSQL");
    // JD-only keywords the candidate never claimed must not be shipped (ART-006)
    expect(scored.finalResumeText).not.toContain("AWS Cloud Infrastructure");
    expect(scored.afterScore).toBeGreaterThanOrEqual(scored.beforeScore ?? 0);
    expect(scored.improvementMetrics?.scoreImprovement).toBeGreaterThanOrEqual(0);
  });

  it("Preserves full experience, skills, and education on unstructured plain-text resumes", async () => {
    const plainResume = `Shayne Zamora
Orange County, CA | (714) 625-2593 | shaynezamora@sbcglobal.net

Summary
Professional with 11+ years of software engineering leadership, architecting and scaling web applications.

Experience
Lead Software Architect at Enterprise Inc (2018 - Present)
• Led engineering team of 15 developers across 3 microservice squads
• Architected cloud-native distributed platform processing 10M+ daily events

Senior Software Engineer at Tech Start (2014 - 2018)
• Built core billing and monetization engine

Skills
TypeScript, React, Node.js, Next.js, PostgreSQL, AWS, Docker, Kubernetes

Education
B.S. in Computer Science, University of California (2014)
`;

    const state: AgentState = {
      rawResume: plainResume,
      rawJobDescription: sampleJob,
      preferences: DEFAULT_PREFERENCES,
      resumeAST: {
        summary: "Professional with 11+ years of software engineering leadership",
        experience: [],
        education: [],
        skills: { technical: [], soft: [] },
        sections: ["Summary", "Experience", "Skills", "Education"],
      },
      tailoredSummary: "Accomplished Software Architect with 11+ years leading high-growth teams and distributed cloud platforms.",
      tailoredBulletsByJob: [],
      baselineScore: 70,
      logs: [],
      errors: [],
    };

    const scored = await reassembleAndScoreNode(state);
    expect(scored.finalResumeText).toBeDefined();
    // Must preserve tailored summary
    expect(scored.finalResumeText).toContain("Accomplished Software Architect");
    // MUST preserve original Experience details
    expect(scored.finalResumeText).toContain("Lead Software Architect at Enterprise Inc");
    expect(scored.finalResumeText).toContain("processing 10M+ daily events");
    // MUST preserve original Skills
    expect(scored.finalResumeText).toContain("TypeScript, React, Node.js");
    // MUST preserve original Education
    expect(scored.finalResumeText).toContain("University of California");
  });

  it("Preserves all sections when resume is 100+ lines and sections are past line 50", async () => {
    const fillerLines = Array.from({ length: 60 }, (_, i) => `- Managed sprint backlog item #${i + 1} with cross-functional team`).join("\n");
    const longResume = `Jane Doe
New York, NY | jane@example.com | 555-987-6543

## Summary
Experienced software engineer with deep expertise in scalable cloud architectures.

## Experience
Staff Engineer - Cloud Scale Corp - 2019 - Present
${fillerLines}

## Skills
Go, Python, Rust, Kubernetes, Terraform, Distributed Systems

## Education
M.S. in Computer Science - Columbia University - 2018
`;

    const state: AgentState = {
      rawResume: longResume,
      rawJobDescription: "Looking for Go and Kubernetes expert",
      preferences: DEFAULT_PREFERENCES,
      resumeAST: {
        summary: "Experienced software engineer with deep expertise in scalable cloud architectures.",
        experience: [
          {
            title: "Staff Engineer",
            company: "Cloud Scale Corp",
            dates: "2019 - Present",
            description: fillerLines,
          },
        ],
        skills: { technical: ["Go", "Python", "Kubernetes"], soft: [] },
        education: [
          { degree: "M.S. in Computer Science", institution: "Columbia University", dates: "2018" },
        ],
        sections: ["Summary", "Experience", "Skills", "Education"],
      },
      tailoredSummary: "Staff Engineer specializing in Go, Kubernetes, and highly available distributed systems.",
      tailoredBulletsByJob: [fillerLines],
      baselineScore: 75,
      logs: [],
      errors: [],
    };

    const scored = await reassembleAndScoreNode(state);
    expect(scored.finalResumeText).toBeDefined();
    expect(scored.finalResumeText?.length).toBeGreaterThan(1500);
    expect(scored.finalResumeText).toContain("Go, Python, Rust, Kubernetes");
    expect(scored.finalResumeText).toContain("Columbia University");
    expect(scored.finalResumeText).toContain("Staff Engineer");
    expect(scored.finalResumeText).toContain("backlog item #59");
  });

  it("Applies granular suggestions surgically while preserving custom headers and non-standard sections", async () => {
    const customResume = `Alex Rivera
Senior Engineering Leader | alex@example.com | (555) 321-9876 | Austin, TX

EXECUTIVE SUMMARY
Technology leader with 10+ years architecting enterprise SaaS platforms.

SELECTED ACCOMPLISHMENTS & PATENTS
- US Patent 10,982,341: Distributed consensus mechanism for event streaming.
- Scaled engineering org from 4 to 45 engineers.

CORE EXPERIENCE
VP of Engineering | TechCorp Systems | 2021 - Present
- Spearheaded delivery of cloud microservices platform (Kubernetes, 99.99% SLA).
- Managed $12M annual R&D budget.

Director of Architecture | NextGen Data | 2017 - 2021
- Architected distributed data pipeline processing 50TB daily.

HONORS & BOARD ROLES
- Keynote Speaker, CloudTech Global 2023
- Technical Advisory Board Member, OpenSource Initiative
`;

    const state: AgentState = {
      rawResume: customResume,
      rawJobDescription: "VP of Engineering leading Kubernetes and AI innovation pipeline",
      preferences: DEFAULT_PREFERENCES,
      suggestions: [
        {
          id: "sug-summary",
          section: "EXECUTIVE SUMMARY",
          originalText: "Technology leader with 10+ years architecting enterprise SaaS platforms.",
          suggestedText: "VP of Engineering with 10+ years architecting high-scale enterprise SaaS platforms and leading AI innovation pipelines.",
          reason: "Aligned title and injected AI innovation keyword",
          keywords: ["VP of Engineering", "AI innovation"],
          status: "accepted",
        },
        {
          id: "sug-job-0-b0",
          section: "TechCorp Systems",
          originalText: "- Spearheaded delivery of cloud microservices platform (Kubernetes, 99.99% SLA).",
          suggestedText: "- Spearheaded delivery of cloud microservices platform leveraging Kubernetes and event streaming, driving 99.99% SLA.",
          reason: "Injected Kubernetes and quantifiable SLA metric",
          keywords: ["Kubernetes"],
          status: "accepted",
        },
      ],
      baselineScore: 60,
      logs: [],
      errors: [],
    };

    const scored = await reassembleAndScoreNode(state);
    expect(scored.finalResumeText).toBeDefined();
    expect(scored.suggestions?.length).toBe(2);

    // Verify surgical changes are applied
    expect(scored.finalResumeText).toContain("leading AI innovation pipelines");
    expect(scored.finalResumeText).toContain("leveraging Kubernetes and event streaming, driving 99.99% SLA");

    // Verify 100% of non-standard sections and custom headers are preserved
    expect(scored.finalResumeText).toContain("SELECTED ACCOMPLISHMENTS & PATENTS");
    expect(scored.finalResumeText).toContain("US Patent 10,982,341");
    expect(scored.finalResumeText).toContain("Scaled engineering org from 4 to 45 engineers");
    expect(scored.finalResumeText).toContain("HONORS & BOARD ROLES");
    expect(scored.finalResumeText).toContain("Keynote Speaker, CloudTech Global 2023");
    expect(scored.finalResumeText).toContain("Technical Advisory Board Member");
    expect(scored.finalResumeText).toContain("Managed $12M annual R&D budget");
  });

  describe("End-to-End Section Studio Tailoring Flow", () => {
    it("initializes sectionGroups with bottom-to-top sequence and prepares Chunk 1 immediately", async () => {
      const initialState: AgentState = {
        rawResume: "Resume content",
        preferences: {
          ...DEFAULT_PREFERENCES,
          intensity: "targeted",
          sectionsToModify: { summary: true, experience: true, skills: true, education: false, projects: false },
        },
        resumeAST: {
          summary: "Original summary",
          experience: [
            { title: "Senior Eng", company: "Google", dates: "2021", description: "- Cloud work" },
            { title: "Junior Eng", company: "Chapman", dates: "2019", description: "- Web apps" },
          ],
          skills: { technical: ["React"], soft: [] },
          education: [],
          sections: ["Summary", "Experience", "Skills"],
        },
        sortedMissingKeywords: ["Cloud", "Kubernetes"],
        logs: [],
        errors: [],
      };

      const planned = bulletPlannerNode(initialState);
      const stateWithPlan = { ...initialState, ...planned };

      const tailored = await surgicalTailorNode(stateWithPlan);
      expect(tailored.sectionGroups).toBeDefined();
      expect(tailored.sectionGroups?.length).toBeGreaterThan(0);
      expect(tailored.sectionGroups?.[0].title).toContain("Chapman"); // Earliest role first
      expect(tailored.sectionGroups?.[0].status).toBe("ready");
      expect(tailored.activeSectionId).toBe(tailored.sectionGroups?.[0].id);
    });

    it("connects bulletPlan.jobAudits to sectionGroups preserving explicit rationales for both tailored and untouched roles", async () => {
      const initialState: AgentState = {
        rawResume: "Resume content",
        preferences: {
          ...DEFAULT_PREFERENCES,
          intensity: "minimal",
          sectionsToModify: { summary: false, experience: true, skills: false, education: false, projects: false },
        },
        resumeAST: {
          summary: "Software Engineer",
          experience: [
            {
              title: "Senior Eng",
              company: "Google",
              dates: "2022 - Present",
              description: "- Cloud architecture\n- Distributed databases",
            },
            {
              title: "Mid-level Dev",
              company: "Meta",
              dates: "2020 - 2022",
              description: "- React UI features with Kubernetes\n- Internal tooling with Kubernetes",
            },
            {
              title: "Junior Dev",
              company: "Chapman",
              dates: "2018 - 2020",
              description: "- Campus portals with Kubernetes\n- Student databases with Kubernetes",
            },
          ],
          skills: { technical: ["React"], soft: [] },
          education: [],
          sections: ["Summary", "Experience", "Skills"],
        },
        sortedMissingKeywords: ["Kubernetes", "Cloud"],
        logs: [],
        errors: [],
      };

      const planned = bulletPlannerNode(initialState);
      const stateWithPlan = { ...initialState, ...planned };

      const tailored = await surgicalTailorNode(stateWithPlan);
      expect(tailored.sectionGroups).toBeDefined();

      // Bottom-to-top sequence: Chapman (jobIndex: 2), Meta (jobIndex: 1), Google (jobIndex: 0)
      const expGroups = tailored.sectionGroups?.filter((g) => g.sectionType === "experience");
      expect(expGroups).toHaveLength(3);

      expect(expGroups?.[0].jobIndex).toBe(2);
      expect(expGroups?.[0].title).toContain("Chapman");
      expect(expGroups?.[0].status).toBe("unchanged");
      expect(expGroups?.[0].auditRationale).toBe(
        "Foundational early tenure preserved to maintain genuine career history"
      );

      expect(expGroups?.[1].jobIndex).toBe(1);
      expect(expGroups?.[1].title).toContain("Meta");
      expect(expGroups?.[1].status).toBe("unchanged");
      expect(expGroups?.[1].auditRationale).toBe(
        "Role already satisfies target profile baseline; preserved as-is"
      );

      expect(expGroups?.[2].jobIndex).toBe(0);
      expect(expGroups?.[2].title).toContain("Google");
      expect(expGroups?.[2].status).toBe("ready");
      expect(expGroups?.[2].auditRationale).toBeTruthy();

      expect(tailored.activeSectionId).toBe(tailored.sectionGroups?.[0].id);
    });
  });
});
