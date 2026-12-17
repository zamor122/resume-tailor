"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/app/contexts/AuthContext";
import { analytics } from "@/app/services/analytics";
import { FREE_RESUME_LIMIT, FREE_AUDIT_LIMIT } from "@/app/config/pricing";
import AuthModal from "./AuthModal";

interface AuthGateProps {
  children: React.ReactNode | ((showAuthModal: () => void) => React.ReactNode);
  onAuthSuccess?: () => void;
  sessionId?: string;
  resumeId?: string;
  action?: string; // e.g., "save", "download"
}

export default function AuthGate({
  children,
  onAuthSuccess,
  sessionId,
  resumeId,
  action = "save",
}: AuthGateProps) {
  const { user, session, loading } = useAuth();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [isLinking, setIsLinking] = useState(false);

  const openAuthModal = () => {
    analytics.trackEvent(analytics.events.AUTH_PROMPT_SHOWN, {
      ...analytics.getTrackingContext({ element: "auth_modal", section: "tailorResume" }),
      trigger: action,
    });
    setShowAuthModal(true);
  };

  // Note (ART-025 / ART-002): Do NOT silently link anonymous session results on mount.
  // Guest runs are claimed only via explicit user action ("Save this result").
  useEffect(() => {
    setIsLinking(false);
  }, [user, sessionId, resumeId]);

  const handleAuthSuccess = () => {
    setShowAuthModal(false);
    onAuthSuccess?.();
  };

  const tailorCopy = action === "tailor";
  const title = tailorCopy ? "Sign in to tailor your resume" : `Sign in to ${action}`;
  const description = tailorCopy
    ? FREE_RESUME_LIMIT > 0
      ? `Your first ${FREE_RESUME_LIMIT} resume is free. No credit card required. Create a free account to get started.`
      : `Get ${FREE_AUDIT_LIMIT} free ATS audits & previews. No credit card required. Create a free account to get started.`
    : `Create a free account to ${action} your tailored resume and access it anytime. No credit card required.`;

  if (loading) {
    return (
      <div className="opacity-50 pointer-events-none">
        {typeof children === "function" ? children(openAuthModal) : children}
      </div>
    );
  }

  if (user) {
    // User is authenticated, render children normally
    return <>{typeof children === "function" ? children(openAuthModal) : children}</>;
  }

  // User not authenticated: use render prop so the button's onClick is explicitly
  // set to openAuthModal (avoids Safari onClickCapture/stopPropagation issues)
  if (typeof children === "function") {
    return (
      <>
        {children(openAuthModal)}
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          onSuccess={handleAuthSuccess}
          title={title}
          description={description}
        />
      </>
    );
  }

  // Fallback for non-function children: wrap with click handler
  return (
    <>
      <div
        onClickCapture={(e) => {
          e.preventDefault();
          e.stopPropagation();
          analytics.trackEvent(analytics.events.AUTH_PROMPT_SHOWN, {
            ...analytics.getTrackingContext({ element: "auth_modal", section: "tailorResume" }),
            trigger: action,
          });
          setShowAuthModal(true);
        }}
        className="cursor-pointer"
      >
        {children}
      </div>
      <AuthModal
        isOpen={showAuthModal}
        onClose={() => setShowAuthModal(false)}
        onSuccess={handleAuthSuccess}
        title={title}
        description={description}
      />
    </>
  );
}

