/**
 * Frontend residuals regression suite (ART-011, 055, 058, 082, 091, 095, 107).
 * Source-level audits: these prove the shipped code carries each fix, without
 * needing a live server or dashboard access.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// @ts-expect-error plain .mjs audit module
import { collectRoutes, audit } from "../../scripts/audit-metadata.mjs";
import { ROLE_PAGES } from "@/app/keywords/data/roles";

const root = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

function relLuminance(hex: string): number {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [relLuminance(a), relLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
function themeTokens(css: string, theme: "pomegranate" | "risograph"): Record<string, string> {
  const start = css.indexOf(`data-design="${theme}"`);
  const block = css.slice(start, css.indexOf("}", start));
  const tokens: Record<string, string> = {};
  for (const m of block.matchAll(/(--design-[a-z-]+):\s*(#[0-9A-Fa-f]{6})/g)) tokens[m[1]] = m[2];
  return tokens;
}

describe("ART-091 metadata audit", () => {
  it("all indexable routes pass: unique title <=60, unique description, self-canonical, page-specific og:title", () => {
    const routes = collectRoutes();
    expect(routes.size).toBeGreaterThanOrEqual(55);
    expect(audit(routes)).toEqual([]);
  });
  it("blog post titles are clamped so title + brand suffix stays <= 60 chars", () => {
    const src = read("src/app/blog/[slug]/page.tsx");
    expect(src).toContain("post.title.length > 37");
    expect(37 + " | AI Resume Tailor".length).toBeLessThanOrEqual(60);
  });
  it("no indexable page title contains a double brand suffix", () => {
    for (const [, e] of collectRoutes()) {
      expect(e.title).not.toContain("| AI Resume Tailor |");
    }
  });
});

describe("ART-095 contrast tokens", () => {
  const css = read("src/app/globals.css");
  for (const theme of ["pomegranate", "risograph"] as const) {
    it(`${theme}: text tokens meet 4.5:1 on canvas, surface and surface-tint`, () => {
      const t = themeTokens(css, theme);
      const backgrounds = [t["--design-canvas"], t["--design-surface"], t["--design-surface-tint"]];
      for (const fgKey of ["--design-ink", "--design-ink-muted", "--design-accent", "--design-accent-hover", "--design-success"]) {
        for (const bg of backgrounds) {
          expect(contrast(t[fgKey], bg), `${fgKey} on ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // accent-ink sits ON the accent background
      expect(contrast(t["--design-accent-ink"], t["--design-accent"])).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("risograph remap of legacy orange text (#FF5722) is >= 4.5:1", () => {
    const m = css.match(/html\[data-design="risograph"\]\) :not\(\[data-design-isolated="true"\] \*\)\.text-\\\[\\#FF5722\\\] \{[^}]*color: (#[0-9A-Fa-f]{6})/);
    expect(m, "risograph text override colour").toBeTruthy();
    expect(contrast(m![1], "#F6F0E4")).toBeGreaterThanOrEqual(4.5);
    expect(contrast(m![1], "#FFFDF8")).toBeGreaterThanOrEqual(4.5);
  });
  it("navigation active state no longer puts white text on #EA375D (4.04:1)", () => {
    const nav = read("src/app/components/Navigation.tsx");
    expect(nav).not.toContain("bg-[#EA375D] text-white");
    expect(contrast("#FFFFFF", "#C8224A")).toBeGreaterThanOrEqual(4.5);
  });
});

describe("ART-082 tap targets", () => {
  it("footer, site links, navigation and mobile nav carry >=44px hit areas", () => {
    expect(read("src/app/components/Footer.tsx").match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(10);
    expect(read("src/app/components/SiteLinks.tsx")).toContain("min-h-[44px]");
    expect(read("src/app/components/MobileBottomNav.tsx").match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(2);
    // Navigation: every small desktop/mobile-menu link pattern was padded
    expect(read("src/app/components/Navigation.tsx").match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(7);
  });
  it("blog pagination and keyword breadcrumb links are >=44px", () => {
    expect(read("src/app/blog/page/[page]/page.tsx").match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(2);
    expect(read("src/app/keywords/[role]/page.tsx").match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe("ART-058 fonts & anonymous HTML caching", () => {
  it("every font sets display: swap and at most one font is preloaded", () => {
    const layout = read("src/app/layout.tsx");
    const names = ["geistSans", "geistMono", "fredoka", "plusJakarta", "fraunces"];
    const fontBlocks = names.map((n) => {
      const i = layout.indexOf(`const ${n} =`);
      expect(i, `font ${n}`).toBeGreaterThan(-1);
      return layout.slice(i, layout.indexOf("});", i) + 3);
    });
    expect(fontBlocks.length).toBe(5);
    for (const b of fontBlocks) expect(b).toContain('display: "swap"');
    const preloaded = fontBlocks.filter((b) => !b.includes("preload: false"));
    expect(preloaded.length).toBe(1);
    expect(preloaded[0]).toContain("geistSans");
  });
  it("next.config caches anonymous marketing HTML and never lists auth/account/API routes", () => {
    const cfg = read("next.config.ts");
    expect(cfg).toContain("s-maxage=300, stale-while-revalidate=86400");
    const block = cfg.slice(cfg.indexOf("anonymousRoutes"), cfg.indexOf("return [", cfg.indexOf("anonymousRoutes")));
    for (const banned of ["/profile", "/resume'", "/api", "/auth", "/success"]) {
      expect(block).not.toContain(banned);
    }
    expect(block).toContain("'/pricing'");
    expect(block).toContain("'/blog/:path*'");
  });
});

describe("ART-011 honest social proof", () => {
  it("homepage and pricing surface the anonymized sample proof; no invented proof anywhere in it", () => {
    expect(read("src/app/page.tsx")).toContain("<SampleProof />");
    expect(read("src/app/pricing/page.tsx")).toContain("<SampleProof />");
    const proof = read("src/app/components/SampleProof.tsx");
    expect(proof).toContain("/sample-result");
    expect(proof).toContain("54/100");
    expect(proof).toContain("81/100");
    // No fabricated proof signals
    for (const banned of ["testimonial", "AggregateRating", "10,000+", "500K", "hired at Google", "3x more interviews"]) {
      expect(proof.toLowerCase()).not.toContain(banned.toLowerCase());
    }
    // The sample page itself stays public/indexable
    expect(read("src/app/sitemap.ts")).toContain("/sample-result");
  });
});

describe("ART-055 content coverage", () => {
  it("18 keyword roles each carry unique substantive per-role content", () => {
    expect(ROLE_PAGES.length).toBe(18);
    const contexts = new Set(ROLE_PAGES.map((r) => r.hiringContext));
    const seconds = new Set(ROLE_PAGES.map((r) => r.secondBullet));
    const samples = new Set(ROLE_PAGES.map((r) => r.sampleBullet));
    expect(contexts.size).toBe(18);
    expect(seconds.size).toBe(18);
    expect(samples.size).toBe(18);
    for (const r of ROLE_PAGES) {
      expect(r.hiringContext.split(/\s+/).length).toBeGreaterThanOrEqual(18);
      expect(r.keywords.length).toBeGreaterThanOrEqual(7);
    }
  });
  it("templates, cover-letter and linkedin pages exist and are in the sitemap", () => {
    const sitemap = read("src/app/sitemap.ts");
    for (const route of ["/templates", "/cover-letter", "/linkedin", "/ats-format-guide"]) {
      expect(sitemap).toContain(route);
    }
  });
  it("blog posts render contextual in-body links to money pages matched to the post text", () => {
    const blog = read("src/app/blog/[slug]/page.tsx");
    expect(blog).toContain("ROLE_PAGES.filter");
    expect(blog).toContain('href: "/cover-letter"');
    expect(blog).toContain('href: "/linkedin"');
    expect(blog).toContain('href: "/resume-checker"');
    expect(blog).toContain('aria-label="Related tools for this guide"');
  });
});

describe("ART-107 affiliates", () => {
  it("page publishes the repo-verified terms and renders the real application form (not mailto-only)", () => {
    const page = read("src/app/affiliates/page.tsx");
    expect(page).toContain("<AffiliateApplyForm />");
    expect(page).toContain("$25");
    expect(page).toContain("monthly");
    expect(page).toContain("Prohibited Methods");
    expect(page).toContain("7-day refund");
    // Honesty guard: payouts-inactive state is surfaced from config, not hidden
    expect(page).toContain("affiliatePayoutsActive");
    expect(page).toContain("AFFILIATE_PAYOUTS_INACTIVE_MESSAGE");
  });
  it("the form posts to the existing /api/affiliates/apply endpoint", () => {
    const form = read("src/app/affiliates/AffiliateApplyForm.tsx");
    expect(form).toContain('fetch("/api/affiliates/apply"');
    const route = read("src/app/api/affiliates/apply/route.ts");
    expect(route).toContain("export async function POST");
  });
});
