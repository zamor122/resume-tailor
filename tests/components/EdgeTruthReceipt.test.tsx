import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import ChangedAndWhy from "@/app/components/ChangedAndWhy";
import { serializeResumeResult } from "@/app/utils/resultSerializer";
import type { ResumeSuggestion } from "@/app/agent/state";

const sug = (id: string, o: string, s: string): ResumeSuggestion =>
  ({ id, section: "BrightPath – Ops", originalText: o, suggestedText: s, reason: "Clearer outcome", keywords: [], status: "pending" }) as ResumeSuggestion;

describe("ART-173 guest sample derivation", () => {
  it("reveals sample bullets from sectionGroups when top-level suggestions empty", () => {
    const groupSugs = [
      sug("a", "Built Excel trackers for the team", "Built Excel trackers adopted by 12 teammates to monitor daily orders"),
      sug("b", "Trained new hires", "Trained new hires on internal systems until they handled orders independently"),
      sug("c", "Coordinated shipments", "Coordinated daily regional shipments and resolved delivery exceptions"),
      sug("d", "Answered emails", "Answered customer emails about orders and returns"),
    ];
    const out = serializeResumeResult(
      { originalResume: "Jordan Ellis\n- Built Excel trackers for the team\n- Trained new hires", tailoredResume: groupSugs.map((s) => s.suggestedText).join("\n"), suggestions: [], sectionGroups: [{ id: "g1", title: "BrightPath", sectionType: "experience", suggestions: groupSugs }] as never },
      false
    );
    expect(out.sampleBullets.length).toBeGreaterThanOrEqual(1);
    expect(out.suggestions.length).toBe(4);
    expect(out.suggestions.some((s) => !s.isLocked)).toBe(true);
    expect(out.suggestions.some((s) => s.isLocked)).toBe(true);
  });
});

describe("ART-174/175/177 truth receipt, accept/deny, score rationale", () => {
  it("shows receipt, missing-evidence rationale, and accept/deny updates status", () => {
    const onChange = vi.fn();
    render(
      <ChangedAndWhy
        suggestions={[sug("a", "Built Excel trackers for the team", "Built Excel trackers adopted by teammates to monitor daily orders")]}
        originalResume="Built Excel trackers for the team"
        beforeScore={22}
        matchScore={22}
        matchedKeywords={["excel"]}
        missingKeywords={["sql", "python"]}
        rubricVersion="2026-12-26.v5"
        modelVersion="cerebras:llama-3.3-70b"
        inputHash="abcdef1234567890"
        onSuggestionsChange={onChange}
      />
    );
    expect(screen.getByTestId("truth-receipt")).toBeInTheDocument();
    expect(screen.getByText(/same input.*same score/i)).toBeInTheDocument();
    expect(screen.getByText(/2026-12-26\.v5/)).toBeInTheDocument();
    expect(screen.getByText(/abcdef12/)).toBeInTheDocument();
    expect(screen.getByText(/score stayed at 22%/i)).toBeInTheDocument();
    expect(screen.getByText(/add only if true/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /deny this change/i }));
    expect(onChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "a", status: "rejected" })]));
    fireEvent.click(screen.getByRole("button", { name: /accept this change/i }));
    expect(onChange).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ id: "a", status: "accepted" })]));
  });
});
