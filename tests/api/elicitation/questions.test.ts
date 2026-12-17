import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

vi.mock("@/app/services/model-fallback");
vi.mock("@/app/utils/stripModelThinking", () => ({
  stripModelThinking: (s: string) => s,
}));

import { POST } from "@/app/api/elicitation/questions/route";

const makeReq = (body: unknown) =>
  new NextRequest("http://localhost:3000/api/elicitation/questions", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const VALID_RESUME = `Jordan Taylor
jordan@example.com | (555) 010-2847
EXPERIENCE
Senior Software Engineer, Acme Corp (2021 - Present)
- Built Node.js and React services serving 100k users.
SKILLS
TypeScript, React, SQL, AWS`;

const VALID_JD = `Senior Software Engineer
Responsibilities: Lead full-stack TypeScript web architecture, optimize SQL queries, mentor junior engineers.
Qualifications: 4+ years building React and Node.js applications in cloud environments.`;

describe("POST /api/elicitation/questions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 422 guidance instead of generic questions when inputs are too short (ART-069)", async () => {
    const res = await POST(makeReq({ resume: "short", jobDescription: "short" }));
    const data = await res.json();
    expect(res.status).toBe(422);
    expect(data.fallback).toBe(true);
    expect(data.reason).toBe("insufficient_input");
    expect(data.errorDetail?.fields).toBeDefined();
  });

  it("returns 422 URL guidance when jobDescription is a standalone URL (ART-069)", async () => {
    const res = await POST(
      makeReq({
        resume: VALID_RESUME,
        jobDescription: "https://boards.greenhouse.io/company/jobs/123456",
      })
    );
    const data = await res.json();
    expect(res.status).toBe(422);
    expect(data.errorDetail?.code).toBe("JD_IS_URL");
  });

  it("returns 400 on malformed JSON body (ART-068 / ART-069)", async () => {
    const req = new NextRequest("http://localhost:3000/api/elicitation/questions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "not-json",
    });
    const res = await POST(req);
    const data = await res.json();
    expect(res.status).toBe(400);
    expect(data.errorDetail?.code).toBe("MALFORMED_JSON");
  });

  it("returns generated questions with fallback:false when the model answers cleanly", async () => {
    const { generateWithFallback } = await import("@/app/services/model-fallback");
    (generateWithFallback as any).mockResolvedValue({
      text: JSON.stringify([
        "How many people did that project affect?",
        "What changed for the business as a result?",
        "How long did the project take?",
      ]),
    });

    const res = await POST(makeReq({ resume: VALID_RESUME, jobDescription: VALID_JD, jobTitle: "PM" }));
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toBe("generated");
    expect(data.fallback).toBe(false);
    expect(data.questions.length).toBe(3);
    expect(data.questions[0].question).toContain("How many people");
  });

  it("signals fallback:true and reason:'model_error' when the model call throws", async () => {
    const { generateWithFallback } = await import("@/app/services/model-fallback");
    (generateWithFallback as any).mockRejectedValue(new Error("provider down"));

    const res = await POST(
      makeReq({
        resume: VALID_RESUME,
        jobDescription: VALID_JD + "\nRequirements: Distributed systems and observability.",
      })
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toBe("fallback");
    expect(data.fallback).toBe(true);
    expect(data.reason).toBe("model_error");
    expect(data.questions.length).toBeGreaterThanOrEqual(3);
  });

  it("reports fallback:true when the model returns nothing usable", async () => {
    const { generateWithFallback } = await import("@/app/services/model-fallback");
    (generateWithFallback as any).mockResolvedValue({ text: "I cannot help with that." });

    const res = await POST(
      makeReq({
        resume: VALID_RESUME,
        jobDescription: VALID_JD + "\nBonus: CI/CD pipelines and automated testing.",
      })
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.source).toBe("fallback");
    expect(data.fallback).toBe(true);
    expect(data.questions.length).toBeGreaterThanOrEqual(3);
  });

  it("caps the returned question list at five", async () => {
    const { generateWithFallback } = await import("@/app/services/model-fallback");
    (generateWithFallback as any).mockResolvedValue({
      text: JSON.stringify(
        Array.from({ length: 9 }, (_, i) => `Question number ${i + 1} with enough length?`)
      ),
    });

    const res = await POST(
      makeReq({
        resume: VALID_RESUME,
        jobDescription: VALID_JD + "\nPreferred: Kubernetes and Terraform infrastructure.",
      })
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.questions.length).toBeLessThanOrEqual(5);
  });
});
