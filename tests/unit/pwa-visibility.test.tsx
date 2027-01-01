import { describe, it, expect, beforeEach, vi } from "vitest";
import { existsSync, readFileSync, statSync } from "fs";
import path from "path";
import { render, screen, fireEvent, act } from "@testing-library/react";
import PwaSetup from "@/app/components/PwaSetup";
import robots from "@/app/robots";

const ROOT = path.resolve(__dirname, "../..");

describe("PWA manifest contract", () => {
  const manifest = JSON.parse(
    readFileSync(path.join(ROOT, "public/manifest.json"), "utf8")
  );

  it("is installable-shaped: name, standalone display, root start_url", () => {
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBe("/");
    expect(manifest.theme_color).toBeTruthy();
    expect(manifest.background_color).toBeTruthy();
  });

  it("declares 192 and 512 icons that actually exist in public/", () => {
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    for (const icon of manifest.icons) {
      const file = path.join(ROOT, "public", icon.src.replace(/^\//, ""));
      expect(existsSync(file), icon.src).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(1000);
      expect(icon.purpose).toContain("maskable");
    }
  });
});

describe("service worker contract", () => {
  const sw = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");

  it("exists (live /sw.js was 404 before this change)", () => {
    expect(sw.length).toBeGreaterThan(500);
  });

  it("never intercepts API calls or non-GET requests", () => {
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain('request.method !== "GET"');
  });

  it("caches only immutable static assets, not HTML pages", () => {
    expect(sw).toContain("/_next/static/");
    expect(sw).toContain("/manifest.json");
    expect(sw).not.toMatch(/cache\.addAll\(\["\/"\]\)/);
  });

  it("is versioned and cleans up old caches on activate", () => {
    expect(sw).toMatch(/CACHE_NAME = "art-static-v\d+"/);
    expect(sw).toContain("caches.delete");
    expect(sw).toContain("skipWaiting");
  });
});

describe("robots contract", () => {
  it("points crawlers at the production sitemap and blocks /api/", () => {
    const result = robots();
    expect(result.sitemap).toBe("https://airesumetailor.com/sitemap.xml");
    const star = (result.rules as Array<{ userAgent?: string | string[]; disallow?: string | string[] }>).find(
      (r) => r.userAgent === "*"
    );
    expect(star?.disallow).toContain("/api/");
  });
});

describe("PwaSetup install prompt", () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  function fireBeforeInstallPrompt(outcome: "accepted" | "dismissed" = "accepted") {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const event = new Event("beforeinstallprompt") as Event & {
      prompt: () => Promise<void>;
      userChoice: Promise<{ outcome: string }>;
    };
    event.prompt = prompt;
    event.userChoice = Promise.resolve({ outcome });
    act(() => {
      window.dispatchEvent(event);
    });
    return prompt;
  }

  it("shows the banner on beforeinstallprompt and Install calls prompt()", async () => {
    render(<PwaSetup />);
    const prompt = fireBeforeInstallPrompt();
    expect(await screen.findByText("Install AI Resume Tailor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("Not now dismisses and persists the dismissal", async () => {
    render(<PwaSetup />);
    fireBeforeInstallPrompt();
    expect(await screen.findByText("Install AI Resume Tailor")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Install AI Resume Tailor")).toBeNull();
    expect(window.localStorage.getItem("art-pwa-install-dismissed")).toBe("1");
  });

  it("stays hidden when previously dismissed", () => {
    window.localStorage.setItem("art-pwa-install-dismissed", "1");
    render(<PwaSetup />);
    fireBeforeInstallPrompt();
    expect(screen.queryByText("Install AI Resume Tailor")).toBeNull();
  });
});
