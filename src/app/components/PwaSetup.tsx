"use client";

import { useEffect, useState } from "react";

/**
 * PWA installability (free-visibility track):
 * - Registers /sw.js in production so the existing web app manifest actually
 *   makes the site installable (a manifest alone is not enough in Chromium).
 * - Captures `beforeinstallprompt` and shows a small, dismissible install
 *   banner instead of the browser's inconsistent mini-infobar.
 * - On iOS Safari (no beforeinstallprompt) shows the Share -> Add to Home
 *   Screen hint once. Dismissal persists in localStorage; never shown when
 *   already running standalone.
 */

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_KEY = "art-pwa-install-dismissed";

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isWebkit = /webkit/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
  return isIos && isWebkit;
}

export default function PwaSetup() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Installability is progressive enhancement; never break the app.
      });
    }
    if (isStandalone()) return;
    let stored: string | null = null;
    try {
      stored = window.localStorage.getItem(DISMISS_KEY);
    } catch {
      stored = null;
    }
    if (stored) return;
    setDismissed(false);

    const onPrompt = (event: Event) => {
      event.preventDefault();
      setDeferred(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    if (isIosSafari()) setShowIosHint(true);
    const onInstalled = () => {
      setDeferred(null);
      setShowIosHint(false);
    };
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, "1");
    } catch {
      // Private mode: dismissal lasts for this session only.
    }
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    const choice = await deferred.userChoice;
    if (choice.outcome === "accepted") {
      setDeferred(null);
    } else {
      dismiss();
    }
  };

  if (dismissed || (!deferred && !showIosHint)) return null;

  return (
    <div
      role="region"
      aria-label="Install AI Resume Tailor"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-4 sm:max-w-sm z-50 rounded-xl border-2 border-[var(--design-ink)] bg-[var(--design-surface)] shadow-[4px_4px_0_var(--design-ink)] p-4 flex items-start gap-3"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" width={40} height={40} className="rounded-lg shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-bold text-sm">Install AI Resume Tailor</p>
        {deferred ? (
          <p className="text-sm text-[var(--design-ink-muted)]">
            Add it to your home screen for one-tap access while you apply.
          </p>
        ) : (
          <p className="text-sm text-[var(--design-ink-muted)]">
            Tap the Share button, then &ldquo;Add to Home Screen&rdquo; for one-tap access while you apply.
          </p>
        )}
        <div className="mt-2 flex gap-2">
          {deferred && (
            <button
              type="button"
              onClick={install}
              className="min-h-[44px] px-4 rounded-lg bg-[var(--design-accent)] text-[var(--design-accent-ink)] font-bold text-sm"
            >
              Install
            </button>
          )}
          <button
            type="button"
            onClick={dismiss}
            className="min-h-[44px] px-4 rounded-lg border-2 border-[var(--design-ink)] font-bold text-sm"
          >
            Not now
          </button>
        </div>
      </div>
    </div>
  );
}
