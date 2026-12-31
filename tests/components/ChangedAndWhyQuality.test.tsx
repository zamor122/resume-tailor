import { describe, expect, it } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import ChangedAndWhy from "@/app/components/ChangedAndWhy";
import type { ResumeSuggestion } from "@/app/agent/state";

const suggestions: ResumeSuggestion[] = [
  {
    id: "trivial-old", section: "RetailHub – Associate",
    originalText: "Responsible for stocking shelves and helping customers",
    suggestedText: "Stocked shelves and helped customers",
    reason: "Recent tenure strategic ownership", keywords: [], status: "accepted", jobIndex: 1,
  },
  {
    id: "evidence-new", section: "BrightPath – Ops Coordinator",
    originalText: "Coordinated inventory counts and vendor deliveries",
    suggestedText: "Coordinated inventory counts across 12 stores and vendor deliveries",
    reason: "Added what you told us: “12 stores”", keywords: [], status: "accepted", jobIndex: 0,
    evidenceFacts: [{ question: "How many stores?", answer: "12 stores" }],
  },
];

describe("ChangedAndWhy Dec 30 quality", () => {
  it("recent role first, trivial suppressed, zero delta shows 0 pts (56->56)", () => {
    render(<ChangedAndWhy suggestions={suggestions} beforeScore={56} matchScore={56} missingKeywords={["SQL"]} />);
    expect(screen.getAllByText(/12 stores/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Stocked shelves and helped customers/)).not.toBeInTheDocument();
    expect(screen.getByText(/0 pts of the overall score change/)).toBeInTheDocument();
    expect(screen.queryByText(/\+16% Match/)).not.toBeInTheDocument();
    expect(screen.getByText(/Why the score stayed at 56%/)).toBeInTheDocument();
  });
});
