import { describe, it, expect, vi } from "vitest";
import React from "react";
import { render, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import ResumeInput from "@/app/components/ResumeInput";
import JobDescriptionInput from "@/app/components/JobDescriptionInput";
import PdfTemplateSelectModal from "@/app/components/PdfTemplateSelectModal";
import HomepageSEOSection from "@/app/components/HomepageSEOSection";

describe("ART-059 / ART-060 / ART-061 Accessibility & Modal Dialog Audit (axe-core)", () => {
  it("ResumeInput, JobDescriptionInput, and HomepageSEOSection pass axe-core with 0 critical/serious violations", async () => {
    const { container } = render(
      <main>
        <ResumeInput
          label="Your Resume"
          placeholder="Paste resume..."
          value=""
          onChange={() => {}}
        />
        <JobDescriptionInput
          label="Target Job Description"
          placeholder="Paste job..."
          value=""
          onChange={() => {}}
        />
        <HomepageSEOSection />
      </main>
    );

    const results = await axe.run(container);
    const severe = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );
    expect(severe).toEqual([]);
  });

  it("ART-043 / ART-059: PdfTemplateSelectModal sets accessible dialog role and dismisses cleanly on Escape", async () => {
    const onClose = vi.fn();
    const onSelect = vi.fn();
    const { container, getByRole } = render(
      <PdfTemplateSelectModal isOpen={true} onClose={onClose} onSelect={onSelect} />
    );

    expect(getByRole("dialog")).toBeTruthy();
    const results = await axe.run(container);
    const severe = results.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious"
    );
    expect(severe).toEqual([]);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
