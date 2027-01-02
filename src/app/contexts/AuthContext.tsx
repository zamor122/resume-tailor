"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  ReactNode,
} from "react";
import { getURL } from "@/app/utils/siteUrl";
import { captureEvidence, EVIDENCE_EVENTS } from "@/app/services/posthog";
import { clearAllUserDraftStorage } from "@/app/utils/dataPersistence";

export interface AuthUser {
  id: string;
  email?: string;
  emailConfirmed?: boolean;
  email_confirmed_at?: string | null;
  createdAt?: string;
  user_metadata?: {
    full_name?: string;
    name?: string;
  };
}

export interface AuthAccessSummary {
  hasAccess: boolean;
  tier: string | null;
  tierLabel: string | null;
  expiresAt: string | null;
  remainingTime: number | null;
  isExpired: boolean;
}

export interface AuthErrorLike {
  message: string;
  code?: string;
}

/**
 * Legacy-compatible session metadata placeholder. Never holds raw JWTs or refresh tokens (ART-024):
 * tokens remain strictly inside HttpOnly cookies managed by the server BFF.
 */
export interface SafeSessionMetadata {
  user: AuthUser;
  access_token?: never;
}

interface AuthContextType {
  user: AuthUser | null;
  session: SafeSessionMetadata | null;
  accessInfo: AuthAccessSummary | null;
  remainingAudits: number | null;
  loading: boolean;
  refreshSession: () => Promise<void>;
  signIn: (
    email: string,
    password: string,
    captchaToken?: string
  ) => Promise<{ error: AuthErrorLike | null }>;
  signUp: (
    email: string,
    password: string,
    captchaToken?: string
  ) => Promise<{ error: AuthErrorLike | null; message?: string }>;
  signOut: () => Promise<void>;
  signInWithOAuth: (provider: "google") => Promise<void>;
  resetPassword: (
    email: string,
    captchaToken?: string
  ) => Promise<{ error: AuthErrorLike | null }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function purgeLegacyLocalTokens() {
  if (typeof window === "undefined") return;
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith("sb-") && k.endsWith("-auth-token")) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // ignore storage access issues
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [accessInfo, setAccessInfo] = useState<AuthAccessSummary | null>(null);
  const [remainingAudits, setRemainingAudits] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const lastUserIdRef = useRef<string | null>(null);
  const inflightSessionRef = useRef<Promise<void> | null>(null);

  const refreshSession = useCallback(async () => {
    if (inflightSessionRef.current) {
      return inflightSessionRef.current;
    }

    const run = (async () => {
      try {
        const res = await fetch("/api/auth/session", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) {
          setUser(null);
          setAccessInfo(null);
          setRemainingAudits(null);
          return;
        }
        const data = await res.json();
        if (data?.authenticated && data?.user?.id) {
          const nextUser: AuthUser = {
            id: data.user.id,
            email: data.user.email,
            emailConfirmed: data.user.emailConfirmed ?? true,
            email_confirmed_at: data.user.emailConfirmed ? "confirmed" : null,
            createdAt: data.user.createdAt,
            user_metadata: data.user.user_metadata,
          };
          if (lastUserIdRef.current && lastUserIdRef.current !== nextUser.id) {
            clearAllUserDraftStorage();
          }
          lastUserIdRef.current = nextUser.id;
          setUser(nextUser);
          setAccessInfo(data.accessInfo ?? null);
          setRemainingAudits(
            typeof data.remainingAudits === "number" ? data.remainingAudits : null
          );
        } else {
          setUser(null);
          setAccessInfo(null);
          setRemainingAudits(null);
        }
      } catch (err) {
        console.warn("[AuthContext] session check failed:", err);
      } finally {
        setLoading(false);
        inflightSessionRef.current = null;
      }
    })();

    inflightSessionRef.current = run;
    return run;
  }, []);

  useEffect(() => {
    purgeLegacyLocalTokens();
    refreshSession();
  }, [refreshSession]);

  const signIn = async (email: string, password: string, captchaToken?: string) => {
    try {
      const res = await fetch("/api/auth/signin", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, captchaToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: { message: data?.error || "Sign in failed.", code: data?.code } };
      }
      purgeLegacyLocalTokens();
      await refreshSession();
      return { error: null };
    } catch {
      return { error: { message: "Network error while signing in." } };
    }
  };

  const signUp = async (email: string, password: string, captchaToken?: string) => {
    try {
      const baseUrl = getURL().replace(/\/$/, "");
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          captchaToken,
          redirectTo: `${baseUrl}/auth/callback`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: { message: data?.error || "Sign up failed.", code: data?.code } };
      }
      purgeLegacyLocalTokens();
      await refreshSession();
      // Evidence stack: account created. No email/identity props — count only.
      captureEvidence(EVIDENCE_EVENTS.SIGNUP_COMPLETED, { source: "auth_signup" });
      return {
        error: null,
        message: data?.message,
        requiresConfirmation: Boolean(data?.requiresConfirmation),
      };
    } catch {
      return { error: { message: "Network error while creating account." } };
    }
  };

  const signOut = async () => {
    try {
      await fetch("/api/auth/signout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // ignore network failure on signout
    } finally {
      clearAllUserDraftStorage();
      lastUserIdRef.current = null;
      setUser(null);
      setAccessInfo(null);
      setRemainingAudits(null);
    }
  };

  const signInWithOAuth = async (provider: "google") => {
    const baseUrl = getURL().replace(/\/$/, "");
    const { supabase } = await import("@/app/lib/supabase/client");
    await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${baseUrl}/auth/callback`,
      },
    });
  };

  const resetPassword = async (email: string, captchaToken?: string) => {
    try {
      const baseUrl = getURL().replace(/\/$/, "");
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          captchaToken: captchaToken || undefined,
          redirectTo: `${baseUrl}/auth/reset-password`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { error: { message: data?.error || "Could not send reset email." } };
      }
      return { error: null };
    } catch {
      return { error: { message: "Network error sending reset email." } };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        session: user ? { user } : null,
        accessInfo,
        remainingAudits,
        loading,
        refreshSession,
        signIn,
        signUp,
        signOut,
        signInWithOAuth,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
