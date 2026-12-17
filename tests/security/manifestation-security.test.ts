import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import fs from "node:fs";
import path from "node:path";
import { extractIPAddress } from "@/app/utils/clientIp";
import { POST as coverLetterPost } from "@/app/api/cover-letter/generate/route";
import { POST as linkedInReviewPost } from "@/app/api/linkedin/review/route";
import { computeBulkBatchTotalCents } from "@/app/api/b2b/bulk-codes/route";
import { POST as accountDelete } from "@/app/api/account/delete/route";

describe("ART-022..ART-038, ART-062, ART-073..ART-075 Manifestation Security Suite", () => {
  it("ART-062: ignores spoofed X-Forwarded-For and relies only on trusted proxy headers", () => {
    const req = new NextRequest("https://airesumetailor.com/api/tailor", {
      headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" },
    });
    expect(extractIPAddress(req)).not.toBe("1.2.3.4");
  });

  it("ART-029: publishes RFC-9116 security.txt with contact info", () => {
    const txtPath = path.join(process.cwd(), "public", ".well-known", "security.txt");
    expect(fs.existsSync(txtPath)).toBe(true);
    const body = fs.readFileSync(txtPath, "utf8");
    expect(body).toMatch(/Contact:/i);
  });

  it("ART-024: Supabase browser client disables localStorage token persistence", () => {
    const clientCode = fs.readFileSync(
      path.join(process.cwd(), "src/app/lib/supabase/client.ts"),
      "utf8"
    );
    expect(clientCode).toContain("persistSession: false");
    expect(clientCode).toContain("autoRefreshToken: false");
  });

  it("ART-030: account deletion requires authenticated session & confirmation", async () => {
    const req = new NextRequest("https://airesumetailor.com/api/account/delete", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://airesumetailor.com",
      },
      body: JSON.stringify({ confirmText: "DELETE" }),
    });
    const res = await accountDelete(req);
    expect([401, 403]).toContain(res.status);
  });

  it("ART-075 / ART-022: cover-letter preview redacts closing paragraphs server-side for free guests", async () => {
    const req = new NextRequest("https://airesumetailor.com/api/cover-letter/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        resumeText:
          "Jordan Lee | jordan@example.com | (555) 010-2847\nSUMMARY\nExperienced Operations Manager with 6 years in warehouse logistics.\nEXPERIENCE\nOperations Manager, Apex Logistics (2021 - Present)\n- Managed 14 warehouse associates and weekly inventory reconciliation across 3 facilities.\n- Executed pre-shipment quality audits during peak seasonal volume.\nEDUCATION\nB.S. Supply Chain Management, 2018",
        jobDescription:
          "About the Role\nWe are seeking an experienced Operations Manager to join our fulfillment team.\nResponsibilities\n- Oversee daily warehouse scheduling, SOP compliance, and team coaching.\n- Run weekly inventory reconciliation and purchase-order replenishment.\nRequirements\n- 3+ years operations management experience, Excel, ERP workflows, and carrier quality audits.",
        tone: "direct",
      }),
    });
    const res = await coverLetterPost(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.isUnlocked).toBe(false);
    expect(typeof json.opening).toBe("string");
    expect(json.paragraphs).toEqual([]);
    expect(json.closing).toBeNull();
    expect(json.fullText).toBeUndefined();
  });

  it("ART-075: LinkedIn review rejects profile URL scraping with 422 guidance", async () => {
    const req = new NextRequest("https://airesumetailor.com/api/linkedin/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        headline: "https://www.linkedin.com/in/example-profile",
      }),
    });
    const res = await linkedInReviewPost(req);
    expect(res.status).toBe(422);
    const json = await res.json();
    expect(json.error).toMatch(/scrape|Paste/i);
  });

  it("ART-074: coach bulk pass packs apply 40% / 50% / 60% discounts accurately", () => {
    const p10 = computeBulkBatchTotalCents(10);
    const p25 = computeBulkBatchTotalCents(25);
    const p100 = computeBulkBatchTotalCents(100);
    expect(p10.discountPercent).toBe(40);
    expect(p25.discountPercent).toBe(50);
    expect(p100.discountPercent).toBe(60);
    expect(p100.unitPriceCents).toBeLessThan(p25.unitPriceCents);
    expect(p25.unitPriceCents).toBeLessThan(p10.unitPriceCents);
  });
});
