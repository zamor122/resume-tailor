import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import {
  ACCESS_TOKEN_COOKIE,
  clearAuthCookies,
} from "@/app/lib/authCookies";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { extractAuthToken } from "@/app/utils/auth";
import { isTrustedSameOriginMutation } from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(req: NextRequest) {
  if (!isTrustedSameOriginMutation(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const token = extractAuthToken(req) || req.cookies.get(ACCESS_TOKEN_COOKIE)?.value || null;
  if (token) {
    try {
      const tokenHash = createHash("sha256").update(token).digest("hex");
      // Mark token revoked immediately in server blocklist + revoke GoTrue refresh/access sessions globally (ART-114)
      let userId: string | null = null;
      try {
        const { data } = await supabaseAdmin.auth.getUser(token);
        userId = data?.user?.id ?? null;
      } catch {
        // Ignore decode lookup error
      }
      await supabaseAdmin.rpc("revoke_auth_token", {
        p_token_hash: tokenHash,
        p_user_id: userId,
        p_expires_at: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      });
      await supabaseAdmin.auth.admin.signOut(token, "global");
    } catch {
      // Clear cookies regardless
    }
  }

  const res = NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
  clearAuthCookies(res);
  return res;
}
