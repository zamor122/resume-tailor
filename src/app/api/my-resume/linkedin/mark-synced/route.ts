import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { markLinkedInSynced } from "@/app/services/myResumeStore";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const authResult = await requireAuth(req, {
      accessToken: typeof body?.accessToken === "string" ? body.accessToken : undefined,
    });
    if ("error" in authResult) return authResult.error;

    const versionId = typeof body?.versionId === "string" ? body.versionId.trim() : "";
    if (!versionId) {
      return NextResponse.json(
        { error: "versionId is required." },
        { status: 400 }
      );
    }

    const accessInfo = await getAccessInfoServer(authResult.userId);
    const isUnlocked = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);

    const linkedinProfile = await markLinkedInSynced({
      userId: authResult.userId,
      versionId,
      isUnlocked,
    });

    if (!linkedinProfile) {
      return NextResponse.json(
        { error: "No LinkedIn profile or matching resume version found." },
        { status: 404 }
      );
    }

    return NextResponse.json({ linkedinProfile });
  } catch (error) {
    console.error("[my-resume/linkedin/mark-synced][POST] Error:", error);
    return NextResponse.json(
      { error: "Failed to update LinkedIn sync status." },
      { status: 500 }
    );
  }
}
