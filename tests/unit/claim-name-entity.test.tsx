import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { render } from "@testing-library/react";
import {
  RootStructuredData,
  ProductOfferStructuredData,
  OWNED_PROFILE_URLS,
} from "@/app/components/StructuredData";
import robots from "@/app/robots";

const ROOT = path.resolve(__dirname, "../..");

function parseJsonLd(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll('script[type="application/ld+json"]')
  ).map((s) => JSON.parse(s.textContent || "{}"));
}

describe("Organization entity lock (claim the name)", () => {
  it("emits Organization with the canonical URL and only owned profiles in sameAs", () => {
    const { container } = render(<RootStructuredData />);
    const blocks = parseJsonLd(container);
    const org = blocks.find((b) => b["@type"] === "Organization");
    expect(org).toBeTruthy();
    expect(org.url).toBe("https://airesumetailor.com");
    expect(org.sameAs).toEqual([
      "https://www.youtube.com/@airesumetailor1",
      "https://www.tiktok.com/@airesumetailor",
      "https://www.instagram.com/airesumetailor/",
      "https://www.producthunt.com/@shayne_zamora1",
    ]);
    expect(org.sameAs).toEqual([...OWNED_PROFILE_URLS]);
    // The namesake product must never be attributed as us.
    expect(org.sameAs.join(" ")).not.toContain("airesumetailor.app");
  });

  it("emits a WebSite schema tied to the same Organization", () => {
    const { container } = render(<RootStructuredData />);
    const blocks = parseJsonLd(container);
    const site = blocks.find((b) => b["@type"] === "WebSite");
    expect(site).toBeTruthy();
    expect(site.url).toBe("https://airesumetailor.com");
    expect(site.publisher.url).toBe("https://airesumetailor.com");
  });
});

describe("Offer schema tells the truth about price", () => {
  function expectFullLadder(offers: Array<Record<string, string>>) {
    const prices = offers.map((o) => o.price);
    // Free tier AND the full one-time ladder — never just "0".
    expect(prices).toEqual(["0", "9.00", "19.00", "29.00", "49.00", "79.00"]);
    for (const offer of offers) {
      expect(offer.priceCurrency).toBe("USD");
      expect(offer.description?.length).toBeGreaterThan(20);
      expect(offer.availability).toBe("https://schema.org/InStock");
    }
    const paid = offers.filter((o) => o.price !== "0");
    for (const offer of paid) {
      expect(offer.description).toMatch(/one-time/i);
    }
  }

  it("homepage SoftwareApplication carries the free tier plus the paid ladder", () => {
    const { container } = render(<RootStructuredData />);
    const blocks = parseJsonLd(container);
    const app = blocks.find((b) => b["@type"] === "SoftwareApplication");
    expect(app).toBeTruthy();
    expectFullLadder(app.offers);
  });

  it("pricing-page SoftwareApplication carries the same full ladder", () => {
    const { container } = render(<ProductOfferStructuredData />);
    const blocks = parseJsonLd(container);
    const app = blocks.find((b) => b["@type"] === "SoftwareApplication");
    expect(app).toBeTruthy();
    expectFullLadder(app.offers);
  });
});

describe("robots AI-crawler group", () => {
  it("names Perplexity-User and meta-externalagent explicitly with Allow: /", () => {
    const result = robots();
    const rules = result.rules as Array<{
      userAgent?: string | string[];
      allow?: string | string[];
    }>;
    const aiRule = rules.find(
      (r) => Array.isArray(r.userAgent) && r.userAgent.includes("GPTBot")
    );
    expect(aiRule).toBeTruthy();
    expect(aiRule?.userAgent).toContain("Perplexity-User");
    expect(aiRule?.userAgent).toContain("meta-externalagent");
    expect(aiRule?.allow).toBe("/");
  });
});

describe("public agent-facing files carry no stale facts", () => {
  const llms = readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
  const llmsFull = readFileSync(path.join(ROOT, "public/llms-full.txt"), "utf8");
  const agentCard = JSON.parse(
    readFileSync(path.join(ROOT, "public/.well-known/agent.json"), "utf8")
  );

  it("never label the 7-day pass with the legacy 2-day code", () => {
    expect(llms).not.toContain("(2D)");
    expect(llmsFull).not.toContain("(2D)");
    expect(llms).toContain("7-Day Sprint Pass (7DAY)");
    const ids = agentCard.pricing.tiers.map((t: { id: string }) => t.id);
    expect(ids).not.toContain("2D");
    const sprint = agentCard.pricing.tiers.find(
      (t: { priceUsd: number }) => t.priceUsd === 9.0
    );
    expect(sprint.id).toBe("7DAY");
    expect(sprint.durationDays).toBe(7);
    // …while checkoutTier preserves the exact code the checkout API accepts.
    expect(sprint.checkoutTier).toBe("2D");
  });

  it("does not advertise the inactive affiliate commission", () => {
    expect(llms).not.toContain("50% one-time commission");
    expect(llmsFull).not.toContain("50% one-time commission");
  });

  it("links the Rezi comparison that exists on the site", () => {
    expect(llms).toContain("https://airesumetailor.com/alternatives/rezi");
  });
});
