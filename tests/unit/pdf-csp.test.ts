import { describe, it, expect } from "vitest";
import { buildContentSecurityPolicy } from "@/middleware";
import React from "react";
import { pdf } from "@react-pdf/renderer";
import ResumePdfDocument from "@/app/components/ResumePdfDocument";
import { markdownToResumeBlocks, parseResumeSections } from "@/app/utils/resumePdfStructure";
import { buildBlocksForTemplate } from "@/app/utils/resumePdfTransforms";
import { PDF_TEMPLATES } from "@/app/constants/pdfTemplates";

const MD = `# Jordan Ellis
jordan@example.com | 555-0100

## Summary
Operations coordinator — “cozy” • café.

## Experience
### Operations Coordinator — Northwind Logistics (2022–Present)
- Built dashboards for 6 managers
- Audited 2,400 records weekly

### Associate — Cascade Retail (2020–2022)
- Helped customers

## Skills
Salesforce, Zendesk, Excel
`;

describe("PDF export (Dec 30 live failure)", () => {
  it("CSP permits yoga WASM compilation without JS eval", () => {
    const csp = buildContentSecurityPolicy("nonce123", []);
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).toMatch(/connect-src[^;]*\bdata:/);
  });

  for (const t of PDF_TEMPLATES) {
    it(`generates a real PDF for template ${t.id}`, async () => {
      const sections = parseResumeSections(MD);
      let blocks = markdownToResumeBlocks(MD);
      let extra: ReturnType<typeof buildBlocksForTemplate> | undefined;
      if (sections && sections.experience.length > 0) {
        extra = buildBlocksForTemplate(sections, t.id);
        blocks = extra.blocks;
      }
      const blob = await pdf(
        React.createElement(ResumePdfDocument, {
          blocks,
          templateId: t.id,
          keyAchievements: extra?.keyAchievements,
          clusters: extra?.clusters,
          workHistoryFooter: extra?.workHistoryFooter,
        }) as never
      ).toBlob();
      expect(blob.type).toBe("application/pdf");
      expect(blob.size).toBeGreaterThan(1000);
      const head = Buffer.from(await blob.arrayBuffer()).subarray(0, 4).toString();
      expect(head).toBe("%PDF");
    });
  }
});
