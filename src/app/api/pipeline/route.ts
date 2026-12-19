import { NextRequest, NextResponse } from "next/server";
import { getPipeline, type PipelineId } from "@/app/config/pipelines";
import { trackEventServer } from "@/app/utils/umamiServer";
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import { requireAuth } from "@/app/utils/auth";

export const runtime = "nodejs";
export const preferredRegion = "auto";
export const maxDuration = 60;

async function runHumanizeStream(
  baseUrl: string,
  params: {
    resume: string;
    jobDescription: string;
    sessionId?: string;
    userId?: string;
    cookieHeader?: string | null;
    authHeader?: string | null;
  }
): Promise<{
  tailoredResume: string;
  originalResume: string;
  matchScore?: { before: number; after: number };
  improvementMetrics?: Record<string, number>;
  validationResult?: unknown;
  resumeId?: string;
  contentMap?: Record<string, string>;
  freeReveal?: unknown;
  formatSpec?: unknown;
}> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (params.cookieHeader) headers.cookie = params.cookieHeader;
  if (params.authHeader) headers.authorization = params.authHeader;

  const response = await fetch(`${baseUrl}/api/humanize/stream`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      resume: params.resume,
      jobDescription: params.jobDescription,
      sessionId: params.sessionId,
      userId: params.userId,
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.message || err.error || "Humanize stream failed");
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("No response body");

  const decoder = new TextDecoder();
  let buffer = "";
  let completeData: Record<string, unknown> | null = null;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (line.startsWith("data: ")) {
        try {
          const parsed = JSON.parse(line.slice(6).trim());
          if (parsed.tailoredResume) {
            completeData = parsed;
          }
          if (parsed.error) {
            throw new Error(parsed.error);
          }
        } catch (e) {
          if (e instanceof Error && e.message !== "Humanize stream failed") {
            if (completeData) break;
            throw e;
          }
        }
      }
    }
  }

  if (!completeData) throw new Error("No result from humanize stream");

  return {
    tailoredResume: completeData.tailoredResume as string,
    originalResume: params.resume,
    matchScore: completeData.matchScore as { before: number; after: number } | undefined,
    improvementMetrics: completeData.improvementMetrics as Record<string, number> | undefined,
    validationResult: completeData.validationResult,
    resumeId: completeData.resumeId as string | undefined,
    contentMap: completeData.contentMap as Record<string, string> | undefined,
    freeReveal: completeData.freeReveal,
    formatSpec: completeData.formatSpec,
  };
}

async function callTool(
  baseUrl: string,
  endpoint: string,
  body: Record<string, unknown>,
  sessionId?: string
): Promise<unknown> {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, sessionId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || `Tool ${endpoint} failed: ${res.statusText}`);
  }

  return res.json();
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      pipelineId,
      resume,
      jobDescription,
      sessionId,
      userId,
    } = body as {
      pipelineId: PipelineId;
      resume: string;
      jobDescription: string;
      sessionId?: string;
      userId?: string;
    };

    if (!pipelineId || !resume) {
      return NextResponse.json(
        { error: "Missing pipelineId or resume" },
        { status: 400 }
      );
    }

    const config = getPipeline(pipelineId);

    // Auth required when pipeline includes tailor step - verify real session cookie/JWT (never trust body.userId)
    const hasTailorStep = config.steps.some((s) => s.internalStep === "tailor");
    let verifiedUserId = userId;
    if (hasTailorStep) {
      const authResult = await requireAuth(req);
      if ("error" in authResult) {
        return NextResponse.json(
          {
            error:
              FREE_RESUME_LIMIT > 0
                ? `Sign in to tailor your resume. Your first ${FREE_RESUME_LIMIT} is free.`
                : `Sign in to tailor your resume (${FREE_AUDIT_LIMIT} free ATS audits & previews included).`,
            requireAuth: true,
          },
          { status: 401 }
        );
      }
      verifiedUserId = authResult.userId;
    }

    if (config.requiresResume && resume.trim().length < 100) {
      return NextResponse.json(
        { error: "Resume must be at least 100 characters" },
        { status: 400 }
      );
    }

    if (config.requiresJobDescription && (!jobDescription || jobDescription.trim().length < 100)) {
      return NextResponse.json(
        { error: "Job description must be at least 100 characters" },
        { status: 400 }
      );
    }

    const baseUrl = req.nextUrl.origin;
    const results: Record<string, unknown> = {};
    let currentResume = resume.trim();

    for (const step of config.steps) {
      if (step.internalStep === "tailor") {
        const tailorResult = await runHumanizeStream(baseUrl, {
          resume: currentResume,
          jobDescription: jobDescription?.trim() ?? "",
          sessionId,
          userId: verifiedUserId,
          cookieHeader: req.headers.get("cookie"),
          authHeader: req.headers.get("authorization"),
        });
        results.tailor = tailorResult;
        currentResume = tailorResult.tailoredResume;
      } else if (step.endpoint) {
        let toolBody: Record<string, unknown> = {};

        if (step.id === "resume_validator") {
          toolBody = {
            originalResume: resume.trim(),
            tailoredResume: currentResume,
          };
        } else if (
          step.id === "format_validator" ||
          step.id === "ats_simulator"
        ) {
          toolBody = { resume: currentResume };
        } else if (step.id === "skills_gap" || step.id === "interview_prep") {
          toolBody = {
            resume: currentResume,
            jobDescription: jobDescription?.trim() ?? "",
          };
        }

        const toolResult = await callTool(baseUrl, step.endpoint, toolBody, sessionId);
        results[step.id] = toolResult;
      }
    }

    return NextResponse.json({
      success: true,
      pipelineId,
      results,
      tailoredResume: results.tailor
        ? (results.tailor as { tailoredResume: string }).tailoredResume
        : undefined,
    });
  } catch (error) {
    console.error("[Pipeline] Error:", error);
    const message = error instanceof Error ? error.message : "Unknown error";
    await trackEventServer("resume_tailor_error", {
      endpoint: "pipeline",
      error: message,
      userId: "anonymous",
    });
    return NextResponse.json(
      {
        error: "Pipeline failed",
        message,
      },
      { status: 500 }
    );
  }
}
