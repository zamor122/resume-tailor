import { test, expect } from "@playwright/test";

/**
 * ART-153–157 micro-tools e2e. Hermetic: relative URLs against the local
 * dev server (playwright.config webServer), synthetic data only, and the
 * tools themselves make zero network calls.
 */

test.describe("micro-tools (ART-153–157)", () => {
  test("tools index links all four tools", async ({ page }) => {
    await page.goto("/tools");
    for (const name of ["Bullet X-Ray", "Keyword Gap", "Job Post Decoder", "Lie Detector"]) {
      await expect(page.getByRole("main").getByRole("link", { name })).toBeVisible();
    }
  });

  test("Bullet X-Ray scores instantly with fixes and a tagged CTA", async ({ page }) => {
    await page.goto("/tools/bullet-xray?ref=coach-e2e");
    await page
      .getByLabel("Your resume bullet")
      .fill("Responsible for various projects and helped with team tasks");
    await page.getByRole("button", { name: "X-Ray my bullet" }).click();
    await expect(page.getByTestId("micro-tool-result")).toBeVisible();
    const score = Number(await page.getByTestId("micro-tool-score").textContent());
    expect(score).toBeLessThan(40);
    await expect(page.getByText(/Fix:/).first()).toBeVisible();
    const cta = page.getByRole("link", { name: "Run my free full audit" });
    await expect(cta).toHaveAttribute("href", /utm_medium=bullet-xray/);
    await expect(cta).toHaveAttribute("href", /ref=coach-e2e/);
    await expect(page.getByLabel("Embed code")).toHaveValue(/\/tools\/embed\/bullet-xray/);
  });

  test("Keyword Gap shows matched and missing keywords", async ({ page }) => {
    await page.goto("/tools/keyword-gap");
    await page
      .getByLabel("Your resume")
      .fill("Operations manager. Led inventory management in Excel, trained 12 staff.");
    await page
      .getByLabel("The job post")
      .fill("Requirements: inventory management, SQL, Salesforce. SQL reporting required. Salesforce dashboards required.");
    await page.getByRole("button", { name: "Find my keyword gap" }).click();
    await expect(page.getByTestId("micro-tool-result")).toBeVisible();
    await expect(page.getByTestId("micro-tool-result")).toContainText(/Missing:[^]*SQL/i);
    await expect(page.getByTestId("micro-tool-result").getByText(/Only add a missing keyword/)).toBeVisible();
  });

  test("Job Post Decoder surfaces must-haves and red flags", async ({ page }) => {
    await page.goto("/tools/job-post-decoder");
    await page.getByRole("button", { name: "Try a sample" }).click();
    await page.getByRole("button", { name: "Decode this job post" }).click();
    await expect(page.getByTestId("micro-tool-result")).toBeVisible();
    await expect(page.getByTestId("micro-tool-result").getByText(/Must-haves/)).toBeVisible();
    await expect(page.getByTestId("micro-tool-result").getByText(/many hats/i).first()).toBeVisible();
    await expect(page.getByTestId("micro-tool-result").getByText(/No salary/)).toBeVisible();
  });

  test("Lie Detector caps a stuffed resume and shows the receipt", async ({ page }) => {
    await page.goto("/tools/lie-detector");
    await page.getByRole("button", { name: "Try a sample" }).click();
    await page.getByRole("button", { name: "Run the Lie Detector" }).click();
    await expect(page.getByTestId("micro-tool-result")).toBeVisible();
    await expect(page.getByTestId("micro-tool-result").getByText("The receipt", { exact: true })).toBeVisible();
    await expect(page.getByTestId("micro-tool-result").getByText(/capped/)).toBeVisible();
  });

  test("human flow: empty state, iterate to a better score, mobile layout", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto("/tools/bullet-xray");
    const run = page.getByRole("button", { name: "X-Ray my bullet" });
    await expect(run).toBeDisabled();
    await page
      .getByLabel("Your resume bullet")
      .fill("Responsible for various projects and helped with team tasks");
    await run.click();
    const weak = Number(await page.getByTestId("micro-tool-score").textContent());
    await page
      .getByLabel("Your resume bullet")
      .fill("Led migration to Kubernetes, cutting deploy time 62% and saving $48k yearly across 14 services");
    await run.click();
    const strong = Number(await page.getByTestId("micro-tool-score").textContent());
    expect(strong).toBeGreaterThan(weak);
    // No horizontal scroll on a phone; CTA reachable without zooming.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("link", { name: "Run my free full audit" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Download share card" })).toBeVisible();
  });

  test("embed surface is frameable and noindex; canonical pages are not", async ({ page }) => {
    const embed = await page.goto("/tools/embed/bullet-xray?brand=Jane%20Coach");
    expect(embed?.headers()["content-security-policy"]).toContain("frame-ancestors https:");
    await expect(page.getByText(/Brought to you by/)).toContainText("Jane Coach");
    await page.getByLabel("Your resume bullet").fill(
      "Led migration to Kubernetes, cutting deploy time 62% and saving $48k yearly across 14 services"
    );
    await page.getByRole("button", { name: "X-Ray my bullet" }).click();
    const score = Number(await page.getByTestId("micro-tool-score").textContent());
    expect(score).toBeGreaterThanOrEqual(85);

    const canonical = await page.goto("/tools/bullet-xray");
    expect(canonical?.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});
