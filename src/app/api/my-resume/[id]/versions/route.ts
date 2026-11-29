import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import { appendMasterResumeVersion } from "@/app/services/myResumeStore";
import type { ResumeSourceType } from "@/app/utils/myResumeSanitizer";

export const runtime = "nodejs";
export const maxDuration = 20;

const VALID_SOURCES = new Set<ResumeSourceType>([
  "upload",
  "manual_edit",
  "tailor",
  "futureproof",
  "linkedin_sync",
]);

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json().catch(() => null);
    const authResult = await requireAuth(req, {
      accessToken: typeof body?.accessToken === "string" ? body.accessToken : undefined,
    });
    if ("error" in authResult) return authResult.error;

    const content = typeof body?.content === "string" ? body.content.trim() : "";
    if (content.length < 80) {
      return NextResponse.json(
        { error: "Version content must be at least 80 characters." },
        { status: 400 }
      );
    }

    const sourceType: ResumeSourceType = VALID_SOURCES.has(body?.sourceType)
      ? body.sourceType
      : "manual_edit";

    const version = await appendMasterResumeVersion({
      userId: authResult.userId,
      masterResumeId: id,
      content: content.slice(0, 40000),
      sourceType,
      label: typeof body?.label === "string" ? body.label.slice(0, 120) : undefined,
      setAsDefault: Boolean(body?.setAsDefault),
      attachedResumeId:
        typeof body?.attachedResumeId === "string" ? body.attachedResumeId : null,
      attachedJobTitle:
        typeof body?.attachedJobTitle === "string"
          ? body.attachedJobTitle.slice(0, 160)
          : null,
      attachedCompany:
        typeof body?.attachedCompany === "string"
          ? body.attachedCompany.slice(0, 120)
          : null,
      attachedMatchScore:
        typeof body?.attachedMatchScore === "number"
          ? body.attachedMatchScore
          : null,
    });

    if (!version) {
      return NextResponse.json(
        { error: "Main resume not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ version }, { status: 201 });
  } catch (error) {
    console.error("[my-resume/[id]/versions][POST] Error:", error);
    return NextResponse.json(
      { error: "Failed to save new resume version." },
      { status: 500 }
    );
  }
}
