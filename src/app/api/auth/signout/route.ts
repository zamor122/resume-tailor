import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  ACCESS_TOKEN_COOKIE,
  clearAuthCookies,
} from "@/app/lib/authCookies";
import { isTrustedSameOriginMutation } from "@/app/utils/apiSecurity";

export const runtime = "nodejs";
export const maxDuration = 15;

export async function POST(req: NextRequest) {
  if (!isTrustedSameOriginMutation(req)) {
    return NextResponse.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const token = req.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  if (token) {
    try {
      const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
      const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
      if (url && key && !url.includes("placeholder")) {
        const client = createClient(url, key, {
          global: { headers: { Authorization: `Bearer ${token}` } },
          auth: { persistSession: false, autoRefreshToken: false },
        });
        await client.auth.signOut();
      }
    } catch {
      // Clear cookies regardless
    }
  }

  const res = NextResponse.json({ ok: true }, { status: 200, headers: { "Cache-Control": "no-store" } });
  clearAuthCookies(res);
  return res;
}
