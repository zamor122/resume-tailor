import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import { getDefaultResumeForUser } from "@/app/services/myResumeStore";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function GET(req: NextRequest) {
  try {
    const authResult = await requireAuth(req);
    if ("error" in authResult) return authResult.error;

    const { searchParams } = new URL(req.url);
    const versionId = searchParams.get("versionId");

    const defaultResume = await getDefaultResumeForUser(
      authResult.userId,
      versionId
    );

    return NextResponse.json({ defaultResume });
  } catch (error) {
    console.error("[my-resume/default][GET] Error:", error);
    return NextResponse.json(
      { error: "Failed to fetch default resume." },
      { status: 500 }
    );
  }
}
