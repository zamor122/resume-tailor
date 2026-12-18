import "server-only";
import { getTierConfig, FREE_RESUME_LIMIT } from "@/app/config/pricing";
import { supabaseAdmin } from "@/app/lib/supabase/server";
import type { AccessInfo } from "@/app/utils/accessManager";

/**
 * Get access information for a user (server-side only — ART-115).
 */
export async function getAccessInfoServer(userId: string): Promise<AccessInfo | null> {
  if (!userId) return null;

  try {
    const { data, error } = await supabaseAdmin
      .from("access_grants")
      .select("tier_purchased, expires_at, is_active")
      .eq("user_id", userId)
      .eq("is_active", true)
      .gt("expires_at", new Date().toISOString())
      .order("expires_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) {
      return {
        hasAccess: false,
        tier: null,
        tierLabel: null,
        expiresAt: null,
        remainingTime: null,
        isExpired: true,
      };
    }

    const expiresAt = new Date(data.expires_at);
    const now = new Date();
    const remainingTime = expiresAt.getTime() - now.getTime();
    const tierConfig = getTierConfig(data.tier_purchased as "2D" | "7D" | "14D" | "30D" | "90D" | "BUNDLE");

    return {
      hasAccess: true,
      tier: data.tier_purchased,
      tierLabel: tierConfig?.label || null,
      expiresAt,
      remainingTime: remainingTime > 0 ? remainingTime : 0,
      isExpired: expiresAt <= now,
    };
  } catch (error) {
    console.error("Error getting access info (server):", error);
    return {
      hasAccess: false,
      tier: null,
      tierLabel: null,
      expiresAt: null,
      remainingTime: null,
      isExpired: true,
    };
  }
}

/**
 * Get IDs of the user's first N resumes by created_at (oldest first).
 */
export async function getFreeResumeIdsServer(userId: string): Promise<string[]> {
  if (!userId || FREE_RESUME_LIMIT <= 0) return [];
  try {
    const { data, error } = await supabaseAdmin
      .from("resumes")
      .select("id")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(FREE_RESUME_LIMIT);
    if (error || !data) return [];
    return data.map((r) => r.id);
  } catch {
    return [];
  }
}

/**
 * Check if a resume is within the user's first N free resumes (server-side).
 */
export async function isWithinFreeResumeLimitServer(
  resumeId: string,
  userId: string
): Promise<boolean> {
  if (!resumeId || !userId) return false;
  const ids = await getFreeResumeIdsServer(userId);
  return ids.includes(resumeId);
}
