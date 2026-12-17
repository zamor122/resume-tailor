import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { generateResumeDocxBuffer } from "@/app/utils/docxGenerator";
import { TIME_BASED_TIERS, formatPassEndDate } from "@/app/config/pricing";

describe("ART-043 / ART-056 / ART-072 Exports & Canonical Tier Verification", () => {
  it("ART-043: generates valid ZIP-backed Microsoft Word (.docx) bytes", async () => {
    const bytes = await generateResumeDocxBuffer(
      "# Jordan Lee\njordan@example.com\n\n## EXPERIENCE\n### Store Lead, BrightHome\n- Managed 12 associates across daily shift schedules.\n- Audited outbound fulfillment quality during holiday peaks."
    );
    expect(bytes.length).toBeGreaterThan(500);
    // DOCX is an OpenXML ZIP archive starting with 'PK' (0x50, 0x4B)
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const ascii = Buffer.from(bytes).toString("latin1");
    expect(ascii).toContain("word/document.xml");
  });

  it("ART-056: resumeDownload.ts never statically imports @react-pdf/renderer or ResumePdfDocument", () => {
    const code = fs.readFileSync(
      path.join(process.cwd(), "src/app/utils/resumeDownload.ts"),
      "utf8"
    );
    expect(code).not.toMatch(/^import .*@react-pdf\/renderer/m);
    expect(code).not.toMatch(/^import ResumePdfDocument from/m);
    expect(code).toMatch(/import\(["']@react-pdf\/renderer["']\)/);
  });

  it("ART-072: TIME_BASED_TIERS covers $9 / $19 / $29 / $49 / $79 and formats pass end date", () => {
    const prices = TIME_BASED_TIERS.map((t) => t.price);
    expect(prices).toEqual([9, 19, 29, 49, 79]);
    const formatted = formatPassEndDate(14, new Date("2026-12-01T12:00:00Z"));
    expect(formatted).toContain("Dec");
    expect(formatted).toContain("15");
  });
});
