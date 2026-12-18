import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import {
  createMasterResume,
  getMyResumeWorkspace,
} from "@/app/services/myResumeStore";
import type { ResumeSourceType } from "@/app/utils/myResumeSanitizer";

export const runtime = "nodejs";
export const maxDuration = 30;

const VALID_SOURCES = new Set<ResumeSourceType>([
  "upload",
  "manual_edit",
  "tailor",
  "futureproof",
  "linkedin_sync",
]);

export async function GET(req: NextRequest) {
  try {
    const authResult = await requireAuth(req);
    if ("error" in authResult) return authResult.error;

    const accessInfo = await getAccessInfoServer(authResult.userId);
    const isUnlocked = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);

    const workspace = await getMyResumeWorkspace(authResult.userId, isUnlocked);
    return NextResponse.json(workspace);
  } catch (error) {
    console.error("[my-resume][GET] Error:", error);
    return NextResponse.json(
      { error: "Failed to load My Resume workspace." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const authResult = await requireAuth(req, {
      accessToken: typeof body?.accessToken === "string" ? body.accessToken : undefined,
    });
    if ("error" in authResult) return authResult.error;

    const title =
      typeof body?.title === "string" && body.title.trim().length > 0
        ? body.title.trim().slice(0, 120)
        : "My Main Resume";
    const content = typeof body?.content === "string" ? body.content.trim() : "";

    if (content.length < 80) {
      return NextResponse.json(
        { error: "Please provide resume content (at least 80 characters)." },
        { status: 400 }
      );
    }

    const sourceType: ResumeSourceType = VALID_SOURCES.has(body?.sourceType)
      ? body.sourceType
      : "upload";

    const masterResume = await createMasterResume({
      userId: authResult.userId,
      title,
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

    return NextResponse.json({ masterResume }, { status: 201 });
  } catch (error) {
    console.error("[my-resume][POST] Error:", error);
    return NextResponse.json(
      { error: "Failed to save main resume." },
      { status: 500 }
    );
  }
}
