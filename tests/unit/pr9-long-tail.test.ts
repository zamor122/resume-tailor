import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("PR-9 long-tail sweep", () => {
  it("ART-160: anonymous unlock opens pricing/guest checkout, not signup", () => {
    const src = read("src/app/components/SplitScreenTailorView.tsx");
    expect(src).toContain("onUnlockRequest={() => setShowTierModal(true)}");
    expect(src).not.toContain('onUnlockRequest={() => setShowAuthModalMode("signup")}');
    // Save CTA remains signup and derives the audit count, never hardcodes it.
    expect(src).toContain("GET {FREE_AUDIT_LIMIT} FREE AUDITS");
  });

  it("branded 404 offers recovery paths and is noindex", () => {
    const src = read("src/app/not-found.tsx");
    for (const href of ['href="/"', 'href="/pricing"', 'href="/tools"', 'href="/profile"']) {
      expect(src).toContain(href);
    }
    expect(src).toContain("index: false");
    expect(src).toContain("min-h-[44px]");
  });

  it("ART-082: export buttons/dropdown items meet 44px; failures are inline, not alert()", () => {
    const src = read("src/app/components/ResumeDownloadButton.tsx");
    expect(src).not.toContain("alert(");
    expect(src).toContain('role="alert"');
    expect(src).toContain("min-h-[44px]");
    expect(src).toContain('aria-haspopup="menu"');
    expect(src).toContain("aria-expanded={dropdownOpen}");
  });

  it("signup/signin inputs support password managers and avoid iOS focus zoom", () => {
    const src = read("src/app/components/AuthModal.tsx");
    expect(src).toContain('autoComplete="email"');
    expect(src).toContain('"new-password"');
    expect(src).toContain('"current-password"');
    expect(src).toContain("text-base sm:text-xs");
    expect(src).toContain('role="alert"');
  });

  it("coaches checkout failure is inline with not-charged reassurance, not alert()", () => {
    const src = read("src/app/coaches/page.tsx");
    expect(src).not.toContain("alert(");
    expect(src).toContain("you have not been charged");
    expect(src).toContain('role="alert"');
  });

  it("error boundary actions meet 44px tap targets", () => {
    const src = read("src/app/error.tsx");
    expect(src.match(/min-h-\[44px\]/g)?.length).toBeGreaterThanOrEqual(3);
  });
});
