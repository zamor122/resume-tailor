"use client";

/**
 * Removed the legacy '$6 48H Launch Special' countdown banner per ART-009 / ART-047.
 * All pricing surfaces read directly from server-verified `TIME_BASED_TIERS` ($9 / $19 / $29 / $49 / $79).
 */
export interface LaunchOfferBannerProps {
  userCreatedAt?: string | null;
  hasActiveAccess?: boolean;
  onClaim?: () => void;
}

export default function LaunchOfferBanner(_props: LaunchOfferBannerProps) {
  return null;
}
