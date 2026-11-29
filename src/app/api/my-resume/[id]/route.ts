import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/app/utils/auth";
import {
  deleteMasterResume,
  updateMasterResume,
} from "@/app/services/myResumeStore";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function PATCH(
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

    const updated = await updateMasterResume({
      userId: authResult.userId,
      masterResumeId: id,
      title: typeof body?.title === "string" ? body.title.slice(0, 120) : undefined,
      activeVersionId:
        typeof body?.activeVersionId === "string"
          ? body.activeVersionId
          : undefined,
      isDefault: typeof body?.isDefault === "boolean" ? body.isDefault : undefined,
    });

    if (!updated) {
      return NextResponse.json(
        { error: "Main resume not found." },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: updated.id,
      title: updated.title,
      isDefault: updated.is_default,
      activeVersionId: updated.active_version_id,
      updatedAt: updated.updated_at,
    });
  } catch (error) {
    console.error("[my-resume/[id]][PATCH] Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Failed to update main resume.",
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const authResult = await requireAuth(req);
    if ("error" in authResult) return authResult.error;

    const result = await deleteMasterResume(authResult.userId, id);
    if (!result.deleted) {
      return NextResponse.json(
        { error: "Main resume not found." },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("[my-resume/[id]][DELETE] Error:", error);
    return NextResponse.json(
      { error: "Failed to delete main resume." },
      { status: 500 }
    );
  }
}
