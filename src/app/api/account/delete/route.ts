import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { clearAuthCookies } from "@/app/lib/authCookies";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { requireAuthWithEmail } from "@/app/utils/auth";
import {
  apiErrorResponse,
  isTrustedSameOriginMutation,
  parseJsonBodyWithCap,
} from "@/app/utils/apiSecurity";
import { sendEmail } from "@/app/services/emailService";

export const runtime = "nodejs";
export const maxDuration = 30;

const DeleteAccountSchema = z.object({
  confirmText: z.literal("DELETE", {
    message: 'Please type "DELETE" to permanently delete your account and resume data.',
  }),
  reason: z.string().max(300).optional(),
  accessToken: z.string().optional(),
});

/**
 * Self-serve account & data deletion endpoint (ART-030).
 * Purges user resumes, master resumes, sessions, cached results, usage logs,
 * and the Supabase Auth user, records an audit entry, and emails confirmation.
 * Note: Stripe payment/tax records are retained per legal/tax obligations and disclosed in /privacy.
 */
export async function POST(req: NextRequest) {
  if (!isTrustedSameOriginMutation(req)) {
    return apiErrorResponse({
      code: "FORBIDDEN_ORIGIN",
      message: "Cross-origin request rejected.",
      status: 403,
    });
  }

  const parsed = await parseJsonBodyWithCap(req, DeleteAccountSchema, { maxBytes: 16 * 1024 });
  if (!parsed.ok) return parsed.response;

  const authResult = await requireAuthWithEmail(req, { accessToken: parsed.data.accessToken });
  if ("error" in authResult) return authResult.error;

  const { userId, email } = authResult;

  try {
    // Delete user-owned rows across all tables containing resume/profile data
    await Promise.allSettled([
      supabaseAdmin.from("resumes").delete().eq("user_id", userId),
      supabaseAdmin.from("master_resumes").delete().eq("user_id", userId),
      supabaseAdmin.from("linkedin_sync_profiles").delete().eq("user_id", userId),
      supabaseAdmin.from("sessions").delete().eq("user_id", userId),
      supabaseAdmin.from("tailor_result_cache").delete().eq("user_id", userId),
      supabaseAdmin.from("futureproof_usage").delete().eq("user_id", userId),
      supabaseAdmin
        .from("access_grants")
        .update({ is_active: false, revoked_at: new Date().toISOString(), revoked_reason: "account_deleted" })
        .eq("user_id", userId),
    ]);

    // Delete auth user via service-role admin client
    const { error: deleteErr } = await supabaseAdmin.auth.admin.deleteUser(userId);
    if (deleteErr) {
      console.error("[AccountDelete] Failed to delete auth user:", deleteErr);
      return apiErrorResponse({
        code: "DELETE_FAILED",
        message: "Unable to complete account deletion right now. Please contact hello@airesumetailor.com.",
        status: 500,
        requestId: parsed.requestId,
      });
    }

    await supabaseAdmin
      .from("account_deletions_audit")
      .insert({
        deleted_user_id: userId,
        reason: parsed.data.reason || "user_requested",
      })
      .then(() => {}, () => {});

    if (email) {
      await sendEmail({
        to: email,
        subject: "Your AI Resume Tailor account and data have been deleted",
        html: `<p>Your AI Resume Tailor account, saved resumes, and tailored results have been permanently deleted.</p><p>Any historical payment/tax records required by law remain retained by Stripe per our <a href="https://airesumetailor.com/privacy">Privacy Policy</a>.</p>`,
      }).catch(() => {});
    }

    const res = NextResponse.json(
      {
        deleted: true,
        message: "Your account and resume data have been permanently deleted.",
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    clearAuthCookies(res);
    return res;
  } catch (err) {
    console.error("[AccountDelete] Unexpected error:", err);
    return apiErrorResponse({
      code: "DELETE_FAILED",
      message: "Account deletion failed. Please try again.",
      status: 500,
      requestId: parsed.requestId,
    });
  }
}
