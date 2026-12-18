"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import AuthModal from "./AuthModal";
import {
  AccessTierCode,
  COVER_LETTER_BUMP,
  MONEY_BACK_GUARANTEE_TEXT,
  TIME_BASED_TIERS,
  NON_SUBSCRIPTION_MESSAGE,
  formatPassEndDate,
} from "@/app/config/pricing";
import { getAccessInfo, formatRemainingTime } from "@/app/utils/accessManager";
import { getStoredUtmParams } from "@/app/utils/utm";
import { useGamification } from "@/app/contexts/GamificationContext";

function readAffiliateCookie(): string | undefined {
  if (typeof document === "undefined") return undefined;
  const match = document.cookie.match(/(?:^|;\s*)art_ref=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : undefined;
}

const XIcon = ({ size = 20 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

interface TierSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTier?: (tier: AccessTierCode | string) => void;
  onAlreadyHasAccess?: () => void;
  resumeId?: string;
}

export default function TierSelectionModal({
  isOpen,
  onClose,
  onSelectTier,
  onAlreadyHasAccess,
  resumeId,
}: TierSelectionModalProps) {
  const { user } = useAuth();
  const { playSfx } = useGamification();
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [guestEmail, setGuestEmail] = useState("");
  const [includeCoverLetterBump, setIncludeCoverLetterBump] = useState(false);
  const [pendingTier, setPendingTier] = useState<AccessTierCode | null>(null);
  const [checkingAccess, setCheckingAccess] = useState(false);
  const [activePass, setActivePass] = useState<{
    tierLabel: string | null;
    expiresAt: Date | null;
  } | null>(null);

  // Immediately check whether the signed-in user already has an active pass
  // (including right after they sign in via AuthModal inside this paywall).
  useEffect(() => {
    if (!isOpen || !user?.id) {
      setActivePass(null);
      return;
    }
    let cancelled = false;
    setCheckingAccess(true);
    getAccessInfo(user.id)
      .then((info) => {
        if (cancelled) return;
        if (info?.hasAccess && !info.isExpired) {
          setActivePass({
            tierLabel: info.tierLabel,
            expiresAt: info.expiresAt,
          });
        } else {
          setActivePass(null);
        }
      })
      .catch(() => {
        if (!cancelled) setActivePass(null);
      })
      .finally(() => {
        if (!cancelled) setCheckingAccess(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, user?.id]);

  const handleSelectTier = async (tier: AccessTierCode) => {
    playSfx("click");
    const trimmedGuestEmail = guestEmail.trim();
    const isGuestCheckout = !user?.id && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedGuestEmail);

    if (!user?.id && !isGuestCheckout) {
      setPendingTier(tier);
      setError("Enter your email above for instant guest checkout, or sign in.");
      return;
    }

    setLoading(tier);
    setError(null);

    try {
      if (user?.id) {
        const existingAccess = await getAccessInfo(user.id);
        if (existingAccess?.hasAccess && !existingAccess.isExpired) {
          setActivePass({
            tierLabel: existingAccess.tierLabel,
            expiresAt: existingAccess.expiresAt,
          });
          setLoading(null);
          return;
        }
      }

      const res = await fetch("/api/stripe/create-checkout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          tier,
          resumeId: resumeId || "",
          ...(user?.id
            ? { userId: user.id, email: user.email }
            : { guestCheckout: true, email: trimmedGuestEmail }),
          ...(includeCoverLetterBump && tier !== "BUNDLE"
            ? { includeCoverLetterBump: true }
            : {}),
          ...(readAffiliateCookie() ? { affiliateRef: readAffiliateCookie() } : {}),
          returnUrl: typeof window !== "undefined" ? window.location.href : undefined,
          utm: getStoredUtmParams(),
        }),
      });

      const data = await res.json();

      if (res.status === 409 && data?.alreadyHasAccess) {
        setActivePass({
          tierLabel: data.tierLabel || "Active Pass",
          expiresAt: data.expiresAt ? new Date(data.expiresAt) : null,
        });
        setLoading(null);
        return;
      }

      if (!res.ok) {
        throw new Error(data.error || "Failed to create checkout");
      }

      if (data.url) {
        window.location.href = data.url;
      } else {
        throw new Error("No checkout URL returned");
      }
    } catch (err) {
      playSfx("alert");
      setError(err instanceof Error ? err.message : "Something went wrong");
      setLoading(null);
    }

    onSelectTier?.(tier);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tier-modal-title"
    >
      <div className="neo-box bg-[#FAF7F0] border-2 border-[#1C2028] shadow-[6px_6px_0px_#1C2028] rounded-xl p-6 max-w-lg w-full max-h-[92vh] overflow-y-auto text-[#1C2028]">
        {/* Header */}
        <div className="flex justify-between items-center mb-3">
          <div className="flex items-center gap-2">
            <span className="neo-tag bg-[#FF5722] text-white text-xs px-2.5 py-0.5 font-mono font-bold uppercase">
              ALL-ACCESS PASS
            </span>
            <h2 id="tier-modal-title" className="text-lg font-mono font-bold text-[#1C2028]">
              Choose All-Access Period
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              playSfx("boop");
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center p-2 rounded-sm border border-[#1C2028] bg-white hover:bg-[#F4F1EA] text-[#1C2028] transition-colors"
            aria-label="Close modal"
          >
            <XIcon size={18} />
          </button>
        </div>

        <p className="text-[#374151] text-sm font-sans mb-3 leading-relaxed">
          {NON_SUBSCRIPTION_MESSAGE}
        </p>

        <div className="mb-4 p-3 rounded-lg bg-[#ECFDF5] border border-[#10B981] text-sm font-sans text-[#065F46]">
          <strong>Core Passes Unlock:</strong> Unlimited{" "}
          <strong>Resume Tailor</strong>, PDF/DOCX/Markdown exports, and{" "}
          <strong>Futureproof AI Builder</strong> + 30-sec interview scripts (Cover Letter +$7 add-on; LinkedIn Review &amp; Interview Pack included in Career Bundle).
        </div>

        {!user && !activePass && (
          <div className="mb-4 p-3.5 rounded-lg bg-[#F4F1EA] border-2 border-[#1C2028] space-y-2.5">
            <label htmlFor="modal-guest-email" className="block text-xs font-mono font-bold uppercase text-[#1C2028]">
              Guest Checkout Email (or sign in)
            </label>
            <input
              id="modal-guest-email"
              type="email"
              value={guestEmail}
              onChange={(e) => {
                setGuestEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@example.com"
              className="w-full px-3 py-2 text-sm border-2 border-[#1C2028] rounded bg-white text-[#1C2028] font-sans"
            />
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                setShowAuthModal(true);
              }}
              className="min-h-[44px] inline-flex items-center px-1 text-xs font-mono font-bold text-[#C8224A] hover:underline"
            >
              Already have an account? Sign In →
            </button>
          </div>
        )}

        {!activePass && !checkingAccess && (
          <label className="mb-4 flex items-start gap-2.5 cursor-pointer bg-white border border-[#1C2028] rounded-lg p-3">
            <input
              type="checkbox"
              checked={includeCoverLetterBump}
              onChange={(e) => setIncludeCoverLetterBump(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-[#FF5722]"
            />
            <span className="text-xs font-sans text-[#1C2028]">
              <strong className="font-mono">+${COVER_LETTER_BUMP.price.toFixed(0)} {COVER_LETTER_BUMP.label}</strong>{" "}
              <span className="text-[#4B5563]">— {COVER_LETTER_BUMP.description} (free with Career Bundle)</span>
            </span>
          </label>
        )}

        {checkingAccess ? (
          <div className="mb-5 p-4 rounded-lg bg-[#F4F1EA] border-2 border-[#1C2028] text-sm font-sans text-[#1C2028] text-center">
            Checking your account for an active pass...
          </div>
        ) : activePass ? (
          <div className="mb-5 p-4 rounded-xl bg-[#ECFDF5] border-2 border-[#10B981] space-y-3 text-[#065F46]">
            <div className="space-y-1">
              <p className="font-mono text-xs font-bold uppercase tracking-wider">
                ✓ ACTIVE PASS FOUND — NO PAYMENT NEEDED
              </p>
              <p className="text-sm font-sans font-semibold text-[#1C2028]">
                Your account already has an active{" "}
                <strong>{activePass.tierLabel || "Access Pass"}</strong>
                {activePass.expiresAt
                  ? ` (${formatRemainingTime(activePass.expiresAt)})`
                  : ""}
                .
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                playSfx("click");
                onAlreadyHasAccess?.();
                onClose();
              }}
              className="neo-btn w-full py-3 px-4 font-mono font-bold text-sm uppercase bg-[#10B981] hover:bg-[#059669] text-white border-2 border-[#1C2028] shadow-[2px_2px_0px_#1C2028]"
            >
              Continue With Your Active Pass →
            </button>
          </div>
        ) : (
        <div className="space-y-2.5 mb-4">
          {TIME_BASED_TIERS.map((tier) => {
            const displayPrice =
              includeCoverLetterBump && tier.tier !== "BUNDLE"
                ? tier.price + COVER_LETTER_BUMP.price
                : tier.price;
            return (
            <button
              key={tier.tier}
              type="button"
              onClick={() => handleSelectTier(tier.tier)}
              disabled={!!loading}
              className={`neo-btn w-full p-3.5 rounded-lg border-2 border-[#1C2028] text-left transition-all flex justify-between items-center gap-3 ${
                tier.popular
                  ? "bg-[#FF5722] text-white shadow-[3px_3px_0px_#1C2028] hover:bg-[#E64A19]"
                  : "bg-white text-[#1C2028] shadow-[2px_2px_0px_#1C2028] hover:bg-[#F4F1EA]"
              } disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-bold text-sm sm:text-base">{tier.label}</span>
                  {tier.popular && (
                    <span className="bg-black/25 text-white text-[11px] px-2 py-0.5 rounded-xs font-mono font-bold">
                      POPULAR
                    </span>
                  )}
                  {tier.badge && !tier.popular && (
                    <span className="bg-[#1C2028] text-white text-[11px] px-2 py-0.5 rounded-xs font-mono font-bold">
                      {tier.badge}
                    </span>
                  )}
                </div>
                <span className={`text-xs block font-sans mt-0.5 ${tier.popular ? "text-white/95" : "text-[#374151]"}`}>
                  {tier.description} · Active until {formatPassEndDate(tier.durationDays)}
                </span>
              </div>
              <span className="font-mono font-extrabold text-base shrink-0">
                ${displayPrice.toFixed(0)}
              </span>
            </button>
            );
          })}
        </div>
        )}

        <p className="text-[11px] font-sans text-[#065F46] text-center mb-3">
          ✅ {MONEY_BACK_GUARANTEE_TEXT}
        </p>

        {error && (
          <p className="text-xs font-mono font-bold text-[#FF5722] mb-3 text-center">
            {error}
          </p>
        )}

        <button
          onClick={() => {
            playSfx("boop");
            onClose();
          }}
          className="w-full min-h-[44px] py-2 text-xs font-mono text-[#4B5563] hover:text-[#1C2028] transition-colors text-center"
        >
          Cancel
        </button>
      </div>

      <AuthModal
        isOpen={showAuthModal}
        onClose={() => {
          setShowAuthModal(false);
          setPendingTier(null);
        }}
        onSuccess={() => {
          setShowAuthModal(false);
          if (pendingTier) {
            const tier = pendingTier;
            setPendingTier(null);
            setTimeout(() => handleSelectTier(tier), 150);
          }
        }}
        title="Sign in to sync your pass"
        description="Sign in to apply an existing pass or link this purchase to your account — or close and pay directly via guest email above."
      />
    </div>
  );
}
