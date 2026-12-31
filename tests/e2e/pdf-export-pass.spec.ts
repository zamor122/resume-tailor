import { test, expect } from "./fixtures";
import * as fs from "fs";

/**
 * Dec 30 live failures: PDF export errored in browser, interview answers
 * must be visible on fresh runs, guest pass must show in nav.
 */
test("PDF downloads for every template, answers visible, pass badge shown", async ({ page }) => {
  const resume = `# Jordan Ellis
jordan@example.com

## Summary
Operations specialist.

## Experience
### BrightPath Logistics – Operations Coordinator
2022 - Present
- Coordinated inventory counts and vendor deliveries
- Prepared weekly reports in Excel for managers

### RetailHub – Store Associate
2019 - 2021
- Responsible for stocking shelves and helping customers

## Skills
Excel, inventory
`;
  const tailored = resume
    .replace("- Coordinated inventory counts and vendor deliveries", "- Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly")
    .replace("- Prepared weekly reports in Excel for managers", "- Prepared weekly data analysis reports in Excel for 8 managers (turnaround went from 3 days to 1 day)");

  await page.route("**/api/access/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({
      hasAccess: true, isExpired: false, tier: "7day", tierLabel: "7-Day Sprint Pass",
      expiresAt: new Date(Date.now() + 6 * 864e5).toISOString(), remainingTime: 6 * 864e5, remainingAudits: 2,
    })});
  });
  await page.route("**/api/elicitation/questions", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ questions: [
      { id: "q1", question: "How many stores did your inventory work cover?" },
      { id: "q2", question: "Roughly how many tickets did you resolve each week?" },
      { id: "q3", question: "What changed for report turnaround?" },
    ]})});
  });
  await page.route("**/api/humanize/stream", async (route) => {
    const payload = {
      tailoredResume: tailored, beforeScore: 56, matchScore: 63, isUnlocked: true,
      suggestions: [
        { id: "evidence-new", section: "BrightPath Logistics – Operations Coordinator",
          originalText: "Coordinated inventory counts and vendor deliveries",
          suggestedText: "Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly",
          reason: "Added what you told us: “12 stores”", keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 0,
          evidenceFacts: [{ question: "How many stores?", answer: "12 stores" }, { question: "How many tickets?", answer: "roughly 300 tickets weekly" }] },
        { id: "reports-new", section: "BrightPath Logistics – Operations Coordinator",
          originalText: "Prepared weekly reports in Excel for managers",
          suggestedText: "Prepared weekly data analysis reports in Excel for 8 managers (turnaround went from 3 days to 1 day)",
          reason: "Added what you told us: “turnaround went from 3 days to 1 day”", keywords: ["data analysis"], status: "accepted", jobIndex: 0, bulletIndex: 1,
          evidenceFacts: [{ question: "Turnaround?", answer: "turnaround went from 3 days to 1 day" }] },
      ],
      sectionGroups: [], sampleBullets: [], improvementMetrics: { scoreImprovement: 7 },
    };
    await route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream" }, body: `event: complete\ndata: ${JSON.stringify(payload)}\n\n` });
  });

  const consoleErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });

  await page.goto("/");
  await expect(page.getByText(/Pass Active/i).first()).toBeVisible({ timeout: 15_000 });

  const tailorButton = page.locator('[data-testid="tailor-button"]');
  await expect(async () => {
    await page.locator("textarea#resume").fill(resume);
    await page.locator("textarea#jobDescription").fill("Operations Analyst. Requirements: inventory management, data analysis, Excel, vendor coordination, reporting.");
    await expect(tailorButton).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await tailorButton.click();
  await expect(page.getByText(/How many stores/i)).toBeVisible({ timeout: 15_000 });
  await page.locator("#elicit-q1").fill("12 stores");
  await page.locator("#elicit-q2").fill("roughly 300 tickets weekly");
  await page.locator("#elicit-q3").fill("turnaround went from 3 days to 1 day");
  await page.getByRole("button", { name: /WEAVE MY METRICS/i }).click();
  await expect(page.getByRole("heading", { name: "TAILORED RESUME", exact: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/12 stores/).first()).toBeVisible();
  await expect(page.getByText(/300 tickets weekly/).first()).toBeVisible();
  await expect(page.getByText(/turnaround went from 3 days to 1 day/).first()).toBeVisible();

  const templates = ["Modern Hybrid", "Clean Reverse-Chronological", "Creative / Startup", "Functional (Skills-First)", "Targeted One-Pager"];
  for (const name of templates) {
    await page.getByRole("button", { name: "Download resume as PDF" }).first().click();
    await expect(page.getByText(/Select a layout/i)).toBeVisible();
    await page.getByRole("button", { name: new RegExp(name.replace(/[()]/g, "\\$&")) }).first().click();
    const downloadPromise = page.waitForEvent("download", { timeout: 20_000 });
    await page.getByRole("button", { name: /Download PDF/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    const path = await download.path();
    expect(path).toBeTruthy();
    const buf = fs.readFileSync(path!);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    expect(buf.length).toBeGreaterThan(1000);
    await expect(page.getByText(/PDF generation failed/i)).toHaveCount(0);
  }
  expect(consoleErrors.filter((e) => /PDF download failed/i.test(e))).toEqual([]);
});
