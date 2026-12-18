import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearAuthCookies,
  setAuthCookies,
} from "@/app/lib/authCookies";
import { getAuthenticatedUserDetailed } from "@/app/utils/auth";
import { getAccessInfoServer } from "@/app/utils/accessManagerServer";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import { FREE_AUDIT_LIMIT } from "@/app/config/pricing";

export const runtime = "nodejs";
export const maxDuration = 20;

// Single-flight refresh map keyed by hashed refresh token to prevent parallel-tab rotation races (ART-024 / ART-039)
const inflightRefreshes = new Map<
  string,
  Promise<{
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
    user: { id: string; email?: string; emailConfirmed?: boolean; createdAt?: string };
  } | null>
>();

async function refreshWithSingleFlight(refreshToken: string) {
  const existing = inflightRefreshes.get(refreshToken);
  if (existing) return existing;

  const task = (async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();
    if (!url || !key || url.includes("placeholder")) return null;

    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) return null;

    const confirmed = Boolean(
      data.user.email_confirmed_at || (data.user as { confirmed_at?: string }).confirmed_at
    );
    return {
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresIn: data.session.expires_in || 3600,
      user: {
        id: data.user.id,
        email: data.user.email ?? undefined,
        emailConfirmed: confirmed,
        createdAt: data.user.created_at,
      },
    };
  })().finally(() => {
    inflightRefreshes.delete(refreshToken);
  });

  inflightRefreshes.set(refreshToken, task);
  return task;
}

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = req.cookies.get(REFRESH_TOKEN_COOKIE)?.value;

  let user = accessToken ? await getAuthenticatedUserDetailed(accessToken) : null;
  let refreshed: Awaited<ReturnType<typeof refreshWithSingleFlight>> = null;

  if (!user && refreshToken) {
    refreshed = await refreshWithSingleFlight(refreshToken);
    if (refreshed) {
      user = refreshed.user;
    }
  }

  if (!user) {
    const res = NextResponse.json(
      { authenticated: false, user: null, accessInfo: null, remainingAudits: null },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
    if (accessToken || refreshToken) {
      clearAuthCookies(res);
    }
    return res;
  }

  let accessInfo = null;
  let remainingAudits: number | null = null;
  try {
    accessInfo = await getAccessInfoServer(user.id);
    if (!accessInfo?.hasAccess || accessInfo.isExpired) {
      const { count } = await supabaseAdmin
        .from("resumes")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .eq("counted_against_quota", true);
      remainingAudits = Math.max(0, FREE_AUDIT_LIMIT - (count ?? 0));
    }
  } catch {
    // Non-fatal
  }

  const res = NextResponse.json(
    {
      authenticated: true,
      user: {
        id: user.id,
        email: user.email,
        emailConfirmed: user.emailConfirmed ?? true,
        createdAt: user.createdAt,
      },
      accessInfo: accessInfo
        ? {
            hasAccess: accessInfo.hasAccess && !accessInfo.isExpired,
            tier: accessInfo.tier,
            tierLabel: accessInfo.tierLabel,
            expiresAt: accessInfo.expiresAt?.toISOString() ?? null,
            remainingTime: accessInfo.remainingTime,
            isExpired: accessInfo.isExpired,
          }
        : null,
      remainingAudits,
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );

  if (refreshed) {
    setAuthCookies(res, refreshed.accessToken, refreshed.refreshToken, refreshed.expiresIn);
  }

  return res;
}
