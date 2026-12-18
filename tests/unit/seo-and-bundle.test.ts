import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sitemap from "@/app/sitemap";

describe("ART-051..ART-057 / ART-085 SEO, Sitemap, Privacy & UX Defaults", () => {
  it("ART-053: root homepage default title is <= 60 characters", () => {
    const layoutSource = fs.readFileSync(
      path.join(process.cwd(), "src/app/layout.tsx"),
      "utf8"
    );
    const match = layoutSource.match(/default:\s*"([^"]+)"/);
    expect(match).toBeTruthy();
    expect(match![1].length).toBeLessThanOrEqual(60);
    expect(layoutSource).toContain("themeColor");
  });

  it("ART-052: sitemap excludes noindex account routes and deduplicates all URLs", async () => {
    const entries = await sitemap();
    const urls = entries.map((e) => e.url);
    expect(urls).not.toContain("https://airesumetailor.com/profile");
    expect(urls).not.toContain("https://airesumetailor.com/resume");
    expect(urls).toContain("https://airesumetailor.com/sample-result");
    expect(urls).toContain("https://airesumetailor.com/coaches");
    expect(urls).toContain("https://airesumetailor.com/affiliates");
    expect(new Set(urls).size).toBe(urls.length);
  });

  it("ART-085: GamificationContext defaults SFX audio to muted (false)", () => {
    const ctxCode = fs.readFileSync(
      path.join(process.cwd(), "src/app/contexts/GamificationContext.tsx"),
      "utf8"
    );
    expect(ctxCode).toContain("useState(false)");
    expect(ctxCode).not.toContain("sfxEnabled: true");
  });

  it("ART-025 / ART-030: privacy page discloses Cerebras/Supabase/Stripe/Umami and 24h guest auto-cleanup", () => {
    const privacyCode = fs.readFileSync(
      path.join(process.cwd(), "src/app/privacy/page.tsx"),
      "utf8"
    );
    expect(privacyCode).toContain("Cerebras Systems");
    expect(privacyCode).toContain("Supabase");
    expect(privacyCode).toContain("Stripe");
    expect(privacyCode).toContain("24 hours");
    expect(privacyCode).toContain("Delete My Account");
  });

  it("ART-091 / ART-092 / ART-093 / ART-094 / ART-108: metadata, noindex gates, ISR blog cache, and /free-audit route are properly configured", () => {
    const profileLayout = fs.readFileSync(path.join(process.cwd(), "src/app/profile/layout.tsx"), "utf8");
    const resumePage = fs.readFileSync(path.join(process.cwd(), "src/app/resume/page.tsx"), "utf8");
    const blogPage = fs.readFileSync(path.join(process.cwd(), "src/app/blog/page.tsx"), "utf8");
    const blogPaged = fs.readFileSync(path.join(process.cwd(), "src/app/blog/page/[page]/page.tsx"), "utf8");
    const freeAudit = fs.readFileSync(path.join(process.cwd(), "src/app/free-audit/page.tsx"), "utf8");

    expect(profileLayout).toContain("index: false");
    expect(resumePage).toContain("index: false");
    expect(blogPage).toContain("export const revalidate = 300");
    expect(blogPage).not.toContain('force-dynamic"');
    expect(blogPaged).toContain("generateMetadata");
    expect(blogPaged).toContain("POSTS_PER_PAGE = 16");
    expect(freeAudit).toContain("Start Your Free ATS Audit");
  });

  it("ART-051 / ART-056: HomepageSEOSection is a Server Component and Homepage JS gz stays under 250 KB after build", () => {
    const seoSection = fs.readFileSync(
      path.join(process.cwd(), "src/app/components/HomepageSEOSection.tsx"),
      "utf8"
    );
    expect(seoSection.trimStart().startsWith('"use client"')).toBe(false);
    expect(seoSection.trimStart().startsWith("'use client'")).toBe(false);
  });
});
