"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/app/contexts/AuthContext";

function AuthCallbackPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, loading, refreshSession } = useAuth();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleCallback = async () => {
      const code = searchParams.get("code");
      const errorParam = searchParams.get("error");
      const hash = typeof window !== "undefined" ? window.location.hash : "";

      if (errorParam) {
        setError(errorParam);
        setTimeout(() => router.push("/?auth_error=true"), 2000);
        return;
      }

      const triggerWelcomeEmail = (name?: string) => {
        fetch("/api/email/welcome", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name }),
        }).catch(() => {});
      };

      if (code) {
        const res = await fetch("/api/auth/exchange", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setError(data?.error || "Verification link expired or invalid.");
          setTimeout(() => router.push("/?auth_error=true"), 2000);
          return;
        }
        await refreshSession();
        triggerWelcomeEmail(data?.user?.user_metadata?.full_name || data?.user?.user_metadata?.name);
        router.push("/");
        return;
      }

      if (hash && hash.includes("access_token=")) {
        const params = new URLSearchParams(hash.replace(/^#/, ""));
        const accessToken = params.get("access_token");
        const refreshToken = params.get("refresh_token");
        if (accessToken && refreshToken) {
          const res = await fetch("/api/auth/exchange", {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ accessToken, refreshToken }),
          });
          if (res.ok) {
            // Strip sensitive fragment tokens from the URL bar immediately
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
            await refreshSession();
            triggerWelcomeEmail();
            router.push("/");
            return;
          }
        }
      }

      if (!loading) {
        router.push(user ? "/" : "/?auth_error=true");
      }
    };

    handleCallback().catch(() => { setError("Sign-in could not be completed. Please try again."); setTimeout(() => router.push("/?auth_error=true"), 2000); });
  }, [searchParams, router, user, loading, refreshSession]);

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="text-red-400 mb-4">⚠️</div>
          <p className="text-gray-400 mb-2">Authentication Error</p>
          <p className="text-sm text-gray-500">{error}</p>
          <p className="text-xs text-gray-600 mt-4">Redirecting...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center">
      <div className="text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white mx-auto mb-4"></div>
        <p className="text-gray-400">Completing sign in...</p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 flex items-center justify-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-white" />
        </div>
      }
    >
      <AuthCallbackPageInner />
    </Suspense>
  );
}
