import { test, expect } from "./fixtures";

/**
 * Dec 30 guest-run quality issues, end to end in the browser:
 * interview answers visible, trivial older-role rewrite suppressed,
 * most recent role first, per-change points reconcile with 56 -> 63
 * (never an invented "+16% Match").
 */
test("evidence interview answers land in bullets and deltas reconcile", async ({ page }) => {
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
  const jd = "Operations Analyst. Requirements: inventory management, data analysis, Excel, vendor coordination, reporting.";

  await page.route("**/api/elicitation/questions", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        questions: [
          { id: "q1", question: "How many stores did your inventory work cover?" },
          { id: "q2", question: "Roughly how many tickets did you resolve each week?" },
          { id: "q3", question: "What changed for report turnaround?" },
        ],
      }),
    });
  });

  let streamFacts: unknown = null;
  await page.route("**/api/humanize/stream", async (route) => {
    streamFacts = route.request().postDataJSON()?.elicitationFacts;
    const payload = {
      tailoredResume: resume
        .replace("- Coordinated inventory counts and vendor deliveries", "- Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly")
        .replace("- Prepared weekly reports in Excel for managers", "- Prepared weekly data analysis reports in Excel for 8 managers (turnaround went from 3 days to 1 day)"),
      beforeScore: 56,
      matchScore: 63,
      isUnlocked: true,
      suggestions: [
        {
          id: "trivial-old", section: "RetailHub – Store Associate",
          originalText: "Responsible for stocking shelves and helping customers",
          suggestedText: "Stocked shelves and helped customers",
          reason: "Recent tenure strategic ownership", keywords: [], status: "accepted", jobIndex: 1, bulletIndex: 0,
          jevJudge: { isAuthentic: true, contentMatchScore: 4, toneOfVoiceRating: "strong_authentic", isBetterThanOriginal: true, overallImpactScore: 4, scoreDeltaPercent: 16 },
        },
        {
          id: "evidence-new", section: "BrightPath Logistics – Operations Coordinator",
          originalText: "Coordinated inventory counts and vendor deliveries",
          suggestedText: "Coordinated inventory counts across 12 stores and vendor deliveries, resolving roughly 300 tickets weekly",
          reason: "Added what you told us: “12 stores”; added what you told us: “roughly 300 tickets weekly”",
          keywords: [], status: "accepted", jobIndex: 0, bulletIndex: 0,
          evidenceFacts: [
            { question: "How many stores?", answer: "12 stores" },
            { question: "How many tickets?", answer: "roughly 300 tickets weekly" },
          ],
          jevJudge: { isAuthentic: true, contentMatchScore: 5, toneOfVoiceRating: "strong_authentic", isBetterThanOriginal: true, overallImpactScore: 5, scoreDeltaPercent: 16 },
        },
        {
          id: "reports-new", section: "BrightPath Logistics – Operations Coordinator",
          originalText: "Prepared weekly reports in Excel for managers",
          suggestedText: "Prepared weekly data analysis reports in Excel for 8 managers (turnaround went from 3 days to 1 day)",
          reason: "Added what you told us: “turnaround went from 3 days to 1 day”; shows the job's “data analysis” requirement in this bullet",
          keywords: ["data analysis"], status: "accepted", jobIndex: 0, bulletIndex: 1,
        },
      ],
      sectionGroups: [
        {
          id: "section-exp-0", sectionType: "experience", title: "BrightPath Logistics – Operations Coordinator",
          subtitle: "2022 - Present", jobIndex: 0, orderIndex: 0, status: "ready",
          auditRationale: "2 evidence-based changes in your BrightPath Logistics role (2022 - Present)",
          suggestions: [], hasChanges: true,
        },
        {
          id: "section-exp-1", sectionType: "experience", title: "RetailHub – Store Associate",
          subtitle: "2019 - 2021", jobIndex: 1, orderIndex: 1, status: "unchanged",
          auditRationale: "Left your RetailHub role (2019 - 2021) unchanged — no truthful improvement found",
          suggestions: [], hasChanges: false,
        },
      ],
      sampleBullets: [],
      improvementMetrics: { scoreImprovement: 7 },
    };
    await route.fulfill({
      status: 200,
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" },
      body: `event: complete\ndata: ${JSON.stringify(payload)}\n\n`,
    });
  });

  await page.goto("/");
  // Fill after hydration: a pre-hydration fill leaves React state at 0 chars
  // and the tailor button disabled forever. Poll until the button enables.
  const tailorButton = page.locator('[data-testid="tailor-button"]');
  await expect(async () => {
    await page.locator("textarea#resume").fill(resume);
    await page.locator("textarea#jobDescription").fill(jd);
    await expect(tailorButton).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await tailorButton.click();

  await expect(page.getByText(/How many stores/i)).toBeVisible({ timeout: 15_000 });
  await page.locator("#elicit-q1").fill("12 stores");
  await page.locator("#elicit-q2").fill("roughly 300 tickets weekly");
  await page.locator("#elicit-q3").fill("turnaround went from 3 days to 1 day");
  await page.getByRole("button", { name: /WEAVE MY METRICS/i }).click();

  await expect(page.getByRole("heading", { name: "TAILORED RESUME", exact: true })).toBeVisible({ timeout: 15_000 });
  expect(streamFacts).toEqual([
    { question: "How many stores did your inventory work cover?", answer: "12 stores" },
    { question: "Roughly how many tickets did you resolve each week?", answer: "roughly 300 tickets weekly" },
    { question: "What changed for report turnaround?", answer: "turnaround went from 3 days to 1 day" },
  ]);

  // Most recent role first; trivial older rewrite suppressed (2 changes, not 3).
  await expect(page.getByText("Change 1 of 2")).toBeVisible();
  await expect(page.getByText(/BrightPath Logistics/).first()).toBeVisible();
  await expect(page.getByText(/12 stores/).first()).toBeVisible();
  await expect(page.getByText(/300 tickets weekly/).first()).toBeVisible();
  // Reconciled points, never the invented Jev delta.
  await expect(page.getByText(/pts of the overall score change/).first()).toBeVisible();
  await expect(page.getByText(/\+16% Match/)).toHaveCount(0);
  await expect(page.getByText(/Stocked shelves and helped customers/)).toHaveCount(0);
});
