import { TIME_BASED_TIERS, FREE_AUDIT_LIMIT } from "@/app/config/pricing";

export type LimitAction = "upgrade" | "auth" | null;

export interface ClassifiedTailorError {
  message: string;
  errorType: string;
  limitAction: LimitAction;
  openUpgradeModal: boolean;
  openAuthModal: boolean;
  /**
   * Retry contract (ART-086): true when re-running the SAME inputs can
   * plausibly succeed (timeout, transient network, rate limit, or the
   * server explicitly sent canRetry:true). False for limit/auth/upgrade
   * states, where a blind retry would just fail again (or burn allowance).
   */
  canRetry: boolean;
}

export function classifyTailorError(err: unknown): ClassifiedTailorError {
  const rawMessage = err instanceof Error ? err.message : "An error occurred";
  const isAbort = err instanceof Error && err.name === "AbortError";
  const isNetwork =
    err instanceof TypeError &&
    (rawMessage.includes("fetch") ||
      rawMessage.includes("network") ||
      rawMessage.includes("Failed to fetch"));
  const typedErr = err as Error & {
    statusCode?: number;
    anonymousLimitExceeded?: boolean;
    requireUpgrade?: boolean;
    canRetry?: boolean;
  };
  const serverCanRetry = typedErr?.canRetry;
  const statusCode = typedErr?.statusCode;
  const anonymousLimitExceeded = typedErr?.anonymousLimitExceeded;
  const requireUpgrade = typedErr?.requireUpgrade;

  const entryPriceLabel = Math.min(...TIME_BASED_TIERS.map((t) => t.price)).toFixed(2);

  if (statusCode === 402 || requireUpgrade) {
    return {
      message: rawMessage,
      errorType: "upgrade_required",
      limitAction: "upgrade",
      openUpgradeModal: true,
      openAuthModal: false,
      canRetry: false,
    };
  }

  if (statusCode === 401 && anonymousLimitExceeded) {
    return {
      message:
        rawMessage ||
        `You've used your 1 free preview. Create a free account for ${FREE_AUDIT_LIMIT} ATS audits & previews, or purchase a pass from $${entryPriceLabel} for full downloads.`,
      errorType: "anonymous_limit",
      limitAction: "auth",
      openUpgradeModal: false,
      openAuthModal: true,
      canRetry: false,
    };
  }

  if (isAbort) {
    return {
      message: "Request timed out. Please try again with a shorter resume or job description.",
      errorType: "timeout",
      limitAction: null,
      openUpgradeModal: false,
      openAuthModal: false,
      canRetry: true,
    };
  }

  if (isNetwork) {
    return {
      message: "Network error. Please check your connection and try again.",
      errorType: "network",
      limitAction: null,
      openUpgradeModal: false,
      openAuthModal: false,
      canRetry: true,
    };
  }

  if (statusCode === 504) {
    return {
      message: "Request timed out. Please try again.",
      errorType: "timeout",
      limitAction: null,
      openUpgradeModal: false,
      openAuthModal: false,
      canRetry: true,
    };
  }

  if (statusCode === 429) {
    return {
      message: rawMessage,
      errorType: "rate_limit",
      limitAction: null,
      openUpgradeModal: false,
      openAuthModal: false,
      canRetry: true,
    };
  }

  return {
    message: rawMessage,
    errorType: "unknown",
    limitAction: null,
    openUpgradeModal: false,
    openAuthModal: false,
    // Honor the server's explicit contract when present (ART-086).
    canRetry: serverCanRetry ?? false,
  };
}
