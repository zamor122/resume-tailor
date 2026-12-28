import { describe, expect, it } from "vitest";
import {
  analyzeBullet,
  analyzeKeywordGap,
  buildCtaHref,
  buildEmbedSnippet,
  buildShareText,
  buildShareUrl,
  capInput,
  decodeJobPost,
  INPUT_CAPS,
  isMicroToolId,
  runLieDetector,
  sanitizeAttributionCode,
  sanitizeBrandName,
  scoreBand,
} from "@/app/tools/microTools";
import sitemap from "@/app/sitemap";

const STRONG_BULLET =
  "Led migration to Kubernetes, cutting deploy time 62% and saving $48k yearly across 14 services";
const WEAK_BULLET = "Responsible for various projects and helped with team tasks";
const STUFFED_RESUME = [
  "Results-driven dynamic team player, world-class expert.",
  "SQL, Python, AWS, Kubernetes, Docker, Terraform, React, TypeScript, GraphQL, Salesforce, Tableau, Excel",
  "SQL SQL SQL SQL SQL SQL SQL SQL",
].join("\n");
const JOB_POST =
  "Requirements: SQL, Python, AWS, Kubernetes, React, TypeScript. SQL reporting required.";

describe("ART-153 Bullet X-Ray", () => {
  it("scores a strong quantified bullet high with all checks passing", () => {
    const r = analyzeBullet(STRONG_BULLET);
    expect(r.score).toBeGreaterThanOrEqual(85);
    expect(r.checks.every((c) => c.pass)).toBe(true);
    expect(r.checks.every((c) => c.fix === undefined)).toBe(true);
  });

  it("scores a weak filler bullet low and gives one fix per miss", () => {
    const r = analyzeBullet(WEAK_BULLET);
    expect(r.score).toBeLessThan(40);
    for (const check of r.checks.filter((c) => !c.pass)) {
      expect(check.fix).toBeTruthy();
    }
    expect(r.checks.find((c) => c.id === "clean")?.fix).toContain("responsible for");
  });

  it("is deterministic and caps input", () => {
    expect(analyzeBullet(STRONG_BULLET)).toEqual(analyzeBullet(STRONG_BULLET));
    const long = analyzeBullet("Led " + "x ".repeat(1000));
    expect(long.truncated).toBe(true);
    expect(capInput("a".repeat(INPUT_CAPS.bullet + 5), INPUT_CAPS.bullet).text).toHaveLength(
      INPUT_CAPS.bullet
    );
  });
});

describe("ART-154 Keyword Gap", () => {
  it("reports matched/missing with a progress percent and honesty note", () => {
    const r = analyzeKeywordGap(
      "Operations manager. Led inventory management in Excel, trained 12 staff.",
      "Requirements: inventory management, SQL, Salesforce. SQL reporting required. Salesforce dashboards required."
    );
    expect(r.matched.map((k) => k.toLowerCase())).toContain("inventory management");
    expect(r.missing.map((k) => k.toLowerCase())).toContain("sql");
    expect(r.matchPercent).toBeGreaterThan(0);
    expect(r.matchPercent).toBeLessThan(100);
    expect(r.honestyNote).toMatch(/only add/i);
  });

  it("is deterministic under hard input caps", () => {
    const resume = "SQL ".repeat(10_000);
    const a = analyzeKeywordGap(resume, JOB_POST);
    const b = analyzeKeywordGap(resume, JOB_POST);
    expect(a).toEqual(b);
    expect(a.truncated).toBe(true);
  });
});

describe("ART-155 Job Post Decoder", () => {
  const POST = [
    "Entry level rockstar wanted for our fast-paced team — we are like a family.",
    "Requirements",
    "- 5+ years of experience in operations",
    "- Must have SQL and Excel",
    "Nice to have",
    "- Salesforce preferred",
    "Competitive salary. Unlimited PTO. Wear many hats.",
  ].join("\n");

  it("extracts must-haves, nice-to-haves, years, and red flags", () => {
    const r = decodeJobPost(POST);
    expect(r.mustHaves.join(" ")).toMatch(/SQL/);
    expect(r.niceToHaves.join(" ")).toMatch(/Salesforce/);
    expect(r.yearsRequired).toBe(5);
    expect(r.salaryMentioned).toBe(false);
    const flags = r.redFlags.map((f) => f.flag).join(" | ");
    expect(flags).toMatch(/many hats/);
    expect(flags).toMatch(/Entry level/);
    expect(flags).toMatch(/No salary/);
    for (const f of r.redFlags) expect(f.plain.length).toBeGreaterThan(10);
  });

  it("does not invent red flags for a clean posting with a salary band", () => {
    const r = decodeJobPost(
      "Requirements\n- 3+ years of experience with SQL\nSalary range $90k–$110k. Hybrid, 2 days in office."
    );
    expect(r.salaryMentioned).toBe(true);
    expect(r.redFlags).toEqual([]);
  });

  it("is deterministic", () => {
    expect(decodeJobPost(POST)).toEqual(decodeJobPost(POST));
  });
});

describe("ART-156 Lie Detector", () => {
  it("refuses to inflate a stuffed resume and shows the receipt", () => {
    const r = runLieDetector(STUFFED_RESUME, JOB_POST);
    expect(r.rawMatchPercent).not.toBeNull();
    expect(r.honestScore).toBeLessThan(r.rawMatchPercent as number);
    expect(r.receipt.join(" ")).toMatch(/capped/);
    expect(r.stuffedTerms.map((t) => t.term)).toContain("sql");
    expect(r.verdict).toMatch(/Stuffed|padding/);
  });

  it("does not cap an honest, quantified resume", () => {
    const honest = [
      "Operations manager with 6 years in inventory management.",
      "Led a team of 12, cut stock-outs 18% using SQL reporting in Excel.",
      "Migrated reporting to Salesforce, saving 6 hours weekly.",
    ].join("\n");
    const r = runLieDetector(honest, "Requirements: SQL, Salesforce, inventory management.");
    expect(r.stuffedTerms).toEqual([]);
    expect(r.honestScore).toBe(r.rawMatchPercent);
  });

  it("is deterministic and works without a job post", () => {
    expect(runLieDetector(STUFFED_RESUME)).toEqual(runLieDetector(STUFFED_RESUME));
    expect(runLieDetector(STUFFED_RESUME).rawMatchPercent).toBeNull();
  });
});

describe("ART-157 embed + share layer", () => {
  it("CTA href is tagged by tool and preserves a sanitized ref", () => {
    const href = buildCtaHref("bullet-xray", "Coach-Jane_1");
    expect(href).toContain("/free-audit?");
    expect(href).toContain("utm_medium=bullet-xray");
    expect(href).toContain("ref=coach-jane_1");
    // Injection attempt is reduced to a plain attribution token.
    expect(buildCtaHref("bullet-xray", '"><script>')).not.toMatch(/[<>"']/);
  });

  it("share URL/text carry score band only, never resume content", () => {
    const url = buildShareUrl("lie-detector", 42, "coach1");
    expect(url).toContain("band=40-64");
    expect(url).toContain("ref=coach1");
    expect(buildShareText("lie-detector", 42)).toContain("42/100");
    expect(scoreBand(90)).toBe("85-100");
  });

  it("embed snippet points at the frameable surface with attribution", () => {
    const snippet = buildEmbedSnippet("keyword-gap", { ref: "blog42", brand: "Jane <b>Coach</b>" });
    expect(snippet).toContain("/tools/embed/keyword-gap?ref=blog42");
    expect(snippet).not.toContain("<b>");
    expect(snippet).toContain("<iframe");
  });

  it("sanitizers reject junk and cap length", () => {
    expect(sanitizeAttributionCode("a")).toBeNull();
    expect(sanitizeAttributionCode(null)).toBeNull();
    expect(sanitizeBrandName("<>\"'")).toBeNull();
    expect(sanitizeBrandName("x".repeat(100))).toHaveLength(40);
    expect(isMicroToolId("bullet-xray")).toBe(true);
    expect(isMicroToolId("nope")).toBe(false);
  });

  it("sitemap lists the tools index + 4 tools, never the embed surface", async () => {
    const urls = (await sitemap()).map((e) => e.url);
    for (const path of [
      "/tools",
      "/tools/bullet-xray",
      "/tools/keyword-gap",
      "/tools/job-post-decoder",
      "/tools/lie-detector",
    ]) {
      expect(urls).toContain(`https://airesumetailor.com${path}`);
    }
    expect(urls.some((u) => u.includes("/tools/embed"))).toBe(false);
  });
});
