import { getTierConfig } from "@/app/config/pricing";

export interface AccessInfo {
  hasAccess: boolean;
  tier: string | null;
  tierLabel: string | null;
  expiresAt: Date | null;
  remainingTime: number | null; // milliseconds
  isExpired: boolean;
}

/**
 * Check if user has active time-based access (client-side via HttpOnly-cookie BFF endpoint)
 */
export async function hasActiveAccess(userId: string): Promise<boolean> {
  const info = await getAccessInfo(userId);
  return Boolean(info?.hasAccess && !info.isExpired);
}

/**
 * Get access information for a user (client-side via /api/access/status)
 */
export async function getAccessInfo(userId: string): Promise<AccessInfo | null> {
  // Empty userId still checks: a guest-checkout pass cookie may entitle
  // this browser even with no signed-in account.
  void userId;

  try {
    const res = await fetch("/api/access/status", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!res.ok) {
      return {
        hasAccess: false,
        tier: null,
        tierLabel: null,
        expiresAt: null,
        remainingTime: null,
        isExpired: true,
      };
    }
    const data = await res.json();
    if (!data?.hasAccess) {
      return {
        hasAccess: false,
        tier: null,
        tierLabel: null,
        expiresAt: null,
        remainingTime: null,
        isExpired: true,
      };
    }

    const expiresAt = data.expiresAt ? new Date(data.expiresAt) : null;
    const tierConfig = data.tier
      ? getTierConfig(data.tier as Parameters<typeof getTierConfig>[0])
      : null;
    return {
      hasAccess: Boolean(data.hasAccess && !data.isExpired),
      tier: data.tier ?? null,
      tierLabel: data.tierLabel ?? tierConfig?.label ?? null,
      expiresAt,
      remainingTime:
        data.remainingTime ?? (expiresAt ? Math.max(0, expiresAt.getTime() - Date.now()) : null),
      isExpired: Boolean(data.isExpired),
    };
  } catch (error) {
    console.error("Error getting access info:", error);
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
 * Get remaining time in human-readable format
 */
export function formatRemainingTime(expiresAt: Date | null): string {
  if (!expiresAt) {
    return "Expired";
  }

  const now = new Date();
  const diff = expiresAt.getTime() - now.getTime();

  if (diff <= 0) {
    return "Expired";
  }

  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  if (days > 0) {
    return `${days} day${days !== 1 ? "s" : ""}, ${hours} hour${hours !== 1 ? "s" : ""} remaining`;
  } else if (hours > 0) {
    return `${hours} hour${hours !== 1 ? "s" : ""}, ${minutes} minute${minutes !== 1 ? "s" : ""} remaining`;
  } else {
    return `${minutes} minute${minutes !== 1 ? "s" : ""} remaining`;
  }
}

/**
 * Check if access has expired
 */
export function isAccessExpired(expiresAt: Date | null): boolean {
  if (!expiresAt) {
    return true;
  }
  return expiresAt <= new Date();
}

/**
 * Get upgrade options (uses upgradeCalculator)
 */
export { getUpgradeOptions } from "@/app/utils/upgradeCalculator";
