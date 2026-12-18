import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import {
  getVersionForUser,
  upsertLinkedInSyncProfile,
} from "@/app/services/myResumeStore";
import { analyzeAndSyncLinkedIn } from "@/app/services/linkedinSyncAgent";

export const runtime = "nodejs";
export const maxDuration = 60;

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
        { error: "versionId is required to score LinkedIn alignment." },
        { status: 400 }
      );
    }

    const importSource: "pdf" | "paste" =
      body?.importSource === "pdf" ? "pdf" : "paste";
    const headline = typeof body?.headline === "string" ? body.headline.trim() : "";
    const about = typeof body?.about === "string" ? body.about.trim() : "";
    const experienceText =
      typeof body?.experienceText === "string" ? body.experienceText.trim() : "";
    const rawTextInput =
      typeof body?.rawText === "string" ? body.rawText.trim() : "";

    const combinedLinkedIn =
      rawTextInput ||
      [
        headline ? `Headline: ${headline}` : "",
        about ? `About:\n${about}` : "",
        experienceText ? `Experience:\n${experienceText}` : "",
      ]
        .filter(Boolean)
        .join("\n\n");

    if (combinedLinkedIn.length < 80) {
      return NextResponse.json(
        {
          error:
            "Please upload your LinkedIn Save-to-PDF or paste at least 80 characters of your LinkedIn Headline, About, and Experience.",
        },
        { status: 400 }
      );
    }

    const version = await getVersionForUser(authResult.userId, versionId);
    if (!version) {
      return NextResponse.json(
        { error: "Selected resume version was not found." },
        { status: 404 }
      );
    }

    const accessInfo = await getAccessInfoServer(authResult.userId);
    const isUnlocked = Boolean(accessInfo?.hasAccess && !accessInfo.isExpired);

    const analysis = await analyzeAndSyncLinkedIn({
      resumeText: version.content,
      linkedinText: combinedLinkedIn,
      headline: headline || null,
      about: about || null,
      experienceText: experienceText || null,
      attachedJobTitle: version.attachedJobTitle,
      attachedCompany: version.attachedCompany,
    });

    const linkedinProfile = await upsertLinkedInSyncProfile({
      userId: authResult.userId,
      importSource,
      headline: headline || null,
      about: about || null,
      experienceText: experienceText || null,
      rawText: combinedLinkedIn,
      versionId: version.id,
      alignmentScore: analysis.alignmentScore,
      resumeStrengthScore: analysis.resumeStrengthScore,
      scoreBreakdown: analysis.scoreBreakdown,
      driftItems: analysis.driftItems,
      syncedDraft: analysis.syncedDraft,
      isUnlocked,
    });

    return NextResponse.json({
      linkedinProfile,
      isUnlocked,
    });
  } catch (error) {
    console.error("[my-resume/linkedin/sync][POST] Error:", error);
    return NextResponse.json(
      {
        error:
          "Failed to score and sync your LinkedIn profile. Please try again in a moment.",
      },
      { status: 500 }
    );
  }
}
