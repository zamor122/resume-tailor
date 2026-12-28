"use client";

import { useEffect, useRef } from "react";

export const TURNSTILE_SITE_KEY =
  process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || "";

/**
 * Cloudflare Turnstile widget (ART-112/026). Renders nothing when no site key
 * is configured (dev); in production the server fails closed without keys, so
 * a missing widget there means misconfiguration, not a bypass.
 */
export default function TurnstileWidget({
  onToken,
  resetSignal = 0,
}: {
  onToken: (token: string) => void;
  /** Increment to force a fresh challenge (tokens are single-use). */
  resetSignal?: number;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;

    const renderWidget = () => {
      if (cancelled || !containerRef.current) return;
      const ts = (
        window as unknown as {
          turnstile?: {
            render: (
              el: HTMLElement,
              opts: {
                sitekey: string;
                callback: (token: string) => void;
                "expired-callback": () => void;
                "error-callback": () => void;
              }
            ) => string;
            remove?: (id: string) => void;
          };
        }
      ).turnstile;
      if (!ts) return;
      if (widgetIdRef.current && ts.remove) {
        try {
          ts.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
      }
      widgetIdRef.current = ts.render(containerRef.current, {
        sitekey: TURNSTILE_SITE_KEY,
        callback: (token: string) => onTokenRef.current(token),
        "expired-callback": () => onTokenRef.current(""),
        "error-callback": () => onTokenRef.current(""),
      });
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src^="https://challenges.cloudflare.com/turnstile/"]'
    );
    if ((window as unknown as { turnstile?: unknown }).turnstile) {
      renderWidget();
    } else if (existingScript) {
      existingScript.addEventListener("load", renderWidget, { once: true });
    } else {
      const script = document.createElement("script");
      script.src =
        "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.addEventListener("load", renderWidget, { once: true });
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      const ts = (
        window as unknown as { turnstile?: { remove?: (id: string) => void } }
      ).turnstile;
      if (widgetIdRef.current && ts?.remove) {
        try {
          ts.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = null;
      }
    };
  }, [resetSignal]);

  if (!TURNSTILE_SITE_KEY) return null;
  return (
    <div
      ref={containerRef}
      className="min-h-[65px] flex items-center justify-center"
    />
  );
}
