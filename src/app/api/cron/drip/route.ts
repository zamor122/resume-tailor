import { NextRequest, NextResponse } from "next/server";
import { processDripSequence } from "@/app/services/dripSequenceService";
import { timingSafeEqualString } from "@/app/utils/timingSafe";
import { supabaseAdmin } from "@/app/lib/supabase/server";

export const maxDuration = 60;

async function purgeExpiredGuestRuns(): Promise<number> {
  try {
    const { data, error } = await supabaseAdmin.rpc("purge_expired_guest_runs");
    if (!error && typeof data === "number") return data;
    const { data: deleted } = await supabaseAdmin
      .from("resumes")
      .delete()
      .is("user_id", null)
      .lt("guest_expires_at", new Date().toISOString())
      .select("id");
    return deleted?.length ?? 0;
  } catch {
    return 0;
  }
}

function requireCronAuth(req: NextRequest): NextResponse | null {
  const authHeader = req.headers.get("authorization");
  const expectedAuth = process.env.CRON_SECRET ? `Bearer ${process.env.CRON_SECRET}` : null;

  // Fail closed when CRON_SECRET is missing, and use constant-time comparison
  if (!expectedAuth || !timingSafeEqualString(authHeader, expectedAuth)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return null;
}

export async function GET(req: NextRequest) {
  const authError = requireCronAuth(req);
  if (authError) return authError;

  try {
    const [summary, purgedGuestRuns] = await Promise.all([
      processDripSequence(),
      purgeExpiredGuestRuns(),
    ]);
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      purgedGuestRuns,
      summary,
    });
  } catch (error: any) {
    console.error("[Cron:drip] Execution error:", error);
    return NextResponse.json(
      { error: "Failed to process scheduled tasks" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const authError = requireCronAuth(req);
  if (authError) return authError;

  try {
    const body = await req.json().catch(() => ({}));
    const { dryRun, targetEmail } = body;

    const summary = await processDripSequence({ dryRun, targetEmail });
    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      summary,
    });
  } catch (error: any) {
    console.error("[API:drip] POST error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to process drip sequence" },
      { status: 500 }
    );
  }
}
