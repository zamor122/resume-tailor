import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { render } from "@testing-library/react";
import VsTealPage from "@/app/vs/teal/page";
import HowScoringWorksPage from "@/app/how-scoring-works/page";
import FAQPage from "@/app/faq/page";
import sitemap from "@/app/sitemap";
import { RUBRIC_VERSION } from "@/app/utils/deterministicScorer";

const ROOT = path.resolve(__dirname, "../..");

describe("/vs/teal renders the full deep dive (not the thin version)", () => {
  it("includes strengths, who-it-is-for, better-choice and key-facts sections", () => {
    const { container } = render(<VsTealPage />);
    const text = container.textContent || "";
    // Regression guard: the deep dive keys content by "Teal" while this page
    // passes "Teal HQ" — a lookup miss used to silently render nothing.
    expect(text).toContain("Where Teal HQ is strong");
    expect(text).toContain("Who Teal HQ is actually for");
    expect(text).toContain("When Teal HQ is the better choice");
    expect(text).toContain("Key facts: Teal HQ vs AI Resume Tailor");
    expect(text).toContain("feature-by-feature");
  });
});

describe("/how-scoring-works is the canonical methodology page", () => {
  it("states the four rubric factors with their weights", () => {
    const { container } = render(<HowScoringWorksPage />);
    const text = container.textContent || "";
    expect(text).toContain("Keyword alignment — 45 of 100 points");
    expect(text).toContain("Concrete impact — 20 of 100 points");
    expect(text).toContain("Role & section fit — 20 of 100 points");
    expect(text).toContain("ATS cleanliness — 15 of 100 points");
  });

  it("states determinism, the honesty gate, the live rubric version, and the worked sample", () => {
    const { container } = render(<HowScoringWorksPage />);
    const text = container.textContent || "";
    expect(text).toContain("same input, same score");
    expect(text).toContain("honesty gate");
    expect(text).toContain("Only Add If True");
    expect(text).toContain(RUBRIC_VERSION);
    expect(text).toContain("54 → 81");
    expect(text).toContain("0 fabrications");
  });

  it("is listed in the sitemap", async () => {
    const entries = await sitemap();
    expect(entries.map((e) => e.url)).toContain(
      "https://airesumetailor.com/how-scoring-works"
    );
  });
});

describe("disambiguation line is published", () => {
  it("appears on /faq", () => {
    const { container } = render(<FAQPage />);
    expect(container.textContent).toContain(
      "not affiliated with any free browser extension or .app tool of a similar name"
    );
  });

  it("appears in llms.txt alongside the methodology link", () => {
    const llms = readFileSync(path.join(ROOT, "public/llms.txt"), "utf8");
    expect(llms).toContain(
      "not affiliated with any free browser extension or .app tool of a similar name"
    );
    expect(llms).toContain("https://airesumetailor.com/how-scoring-works");
  });
});
