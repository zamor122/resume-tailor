import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { POST as scorePost } from "@/app/api/resume/score/route";
import { serializeResumeResult } from "@/app/utils/resultSerializer";
import { MAX_RESUME_CHARS } from "@/app/utils/apiSecurity";

describe("ART-063..ART-070 Manifestation API Robustness & Determinism Suite", () => {
  it("ART-063: rejects oversized resume payloads above MAX_RESUME_CHARS with 413", async () => {
    const req = new NextRequest("https://airesumetailor.com/api/resume/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resumeText: "A".repeat(MAX_RESUME_CHARS + 500),
        jobDescription: "Senior Engineer experienced with TypeScript and PostgreSQL.",
      }),
    });
    const res = await scorePost(req);
    expect(res.status).toBe(413);
  });

  it("ART-068: malformed JSON returns clean 400 envelope without stack trace", async () => {
    const req = new NextRequest("https://airesumetailor.com/api/resume/score", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad-json",
    });
    const res = await scorePost(req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.errorDetail?.code).toBeDefined();
    expect(JSON.stringify(json)).not.toMatch(/SyntaxError|\.ts:\d+/i);
  });

  it("ART-044 / ART-007: /api/resume/score returns identical score across repeated runs", async () => {
    const payload = {
      resumeText:
        "Maya Chen\nmaya@example.com\nSUMMARY\nBackend Engineer with PostgreSQL and Kubernetes experience.\nEXPERIENCE\nBackend Engineer at CloudScale (2022 - Present)\n- Reduced PostgreSQL query p95 latency from 420ms to 95ms across 12 microservices.",
      jobDescription:
        "Hiring a Backend Engineer skilled in PostgreSQL, Kubernetes, microservices, TypeScript, and latency optimization.",
    };
    const mkReq = () =>
      new NextRequest("https://airesumetailor.com/api/resume/score", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

    const r1 = await (await scorePost(mkReq())).json();
    const r2 = await (await scorePost(mkReq())).json();
    expect(r1.score).toBe(r2.score);
    expect(r1.rubricVersion).toBe(r2.rubricVersion);
    expect(r1.keywordGap.foundInResume).toEqual(r2.keywordGap.foundInResume);
  });

  it("ART-070 / ART-022: serializeResumeResult outputs structured segments with zero gibberish", () => {
    const serialized = serializeResumeResult({
      tailoredResume:
        "# Jane Doe\n\n## EXPERIENCE\n### Engineer, Acme\n- Shipped payment API handling 10k req/min.\n- Automated CI builds saving 4 hours per week.\n- Built telemetry dashboard in Grafana.\n- Cut p99 errors by 30%.",
      originalResume: "Jane Doe Engineer Acme",
      suggestions: [
        {
          id: "s1",
          section: "Experience",
          originalText: "Built API",
          suggestedText: "Shipped payment API handling 10k req/min.",
          reason: "Added verified traffic scale",
          keywords: ["API"],
        },
        {
          id: "s2",
          section: "Experience",
          originalText: "Managed CI",
          suggestedText: "Automated CI builds saving 4 hours per week.",
          reason: "Verified build metric",
          keywords: ["CI"],
        },
        {
          id: "s3",
          section: "Experience",
          originalText: "Built charts",
          suggestedText: "Built telemetry dashboard in Grafana.",
          reason: "Tool specificity",
          keywords: ["Grafana"],
        },
        {
          id: "s4",
          section: "Experience",
          originalText: "Fixed bugs",
          suggestedText: "Cut p99 errors by 30% across checkout service.",
          reason: "Verified reliability improvement",
          keywords: ["reliability"],
        },
      ],
    });

    expect(Array.isArray(serialized.segments)).toBe(true);
    const lockedCount = serialized.segments.filter((s) => s.type === "locked").length;
    expect(lockedCount).toBeGreaterThan(0);
    expect(serialized.obfuscatedResume).not.toMatch(/lorem|ipsum|xkcd|@@@@/i);
    expect(serialized.tailoredResume).not.toContain("Cut p99 errors by 30% across checkout service.");
  });
});
