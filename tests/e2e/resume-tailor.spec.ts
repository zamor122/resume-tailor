import { test, expect } from "./fixtures";

test.describe("Resume Tailor End-to-End Flow", () => {
  // Relative goto resolves against the config baseURL (local dev server).
  // Never hardcode a deployment URL here: this suite must not hit production.
  test("loads tailoring interface and displays inputs", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("textarea#resume")).toBeVisible();
    await expect(page.locator("textarea#jobDescription")).toBeVisible();
  });

  test("allows input of resume and job description and enables tailor button", async ({ page }) => {
    await page.goto("/");

    const resumeArea = page.locator("textarea#resume");
    const jobArea = page.locator("textarea#jobDescription");

    await resumeArea.fill(
      "Experienced Senior Full Stack Engineer with 6 years of expertise in TypeScript, React, Next.js, Node.js, and AWS cloud architecture. Led multiple distributed system projects."
    );

    await jobArea.fill(
      "We are seeking a Senior Full Stack Engineer proficient in TypeScript, React, Node.js, and AWS to architect high-performance web applications and cloud microservices."
    );

    const tailorButton = page.locator('[data-testid="tailor-button"]');
    await expect(tailorButton).toBeEnabled();
  });

  test("auto-fetches job description when URL is pasted", async ({ page }) => {
    // Hermetic: mock the fetch-job-url route instead of hitting the real
    // job board (or the real server-side fetcher) from the test.
    const fetchedJobDescription =
      "Staff Full Stack Engineer (Ruby, Vue.js) — Monetization Engineering. " +
      "Build purchase flows and billing surfaces used by millions of shoppers. " +
      "Requirements: 6+ years with Ruby on Rails and Vue.js, payment systems, " +
      "A/B testing, and high-throughput APIs.";
    let fetchJobUrlCalls = 0;
    await page.route("**/api/fetch-job-url", async (route) => {
      fetchJobUrlCalls += 1;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          jobDescription: fetchedJobDescription,
          method: "scraped",
        }),
      });
    });

    await page.goto("/");

    const jobArea = page.locator("textarea#jobDescription");
    await jobArea.fill("https://www.builtinla.com/job/staff-fullstack-engineer-ruby-vue-js-monetization-engineering-purchase/10944017");

    // The pasted URL is replaced by the fetched job description text and
    // the success badge from JobDescriptionInput is shown.
    await expect(page.getByText("Web parsed")).toBeVisible({ timeout: 15_000 });
    await expect(jobArea).toHaveValue(fetchedJobDescription);
    expect(fetchJobUrlCalls).toBe(1);
  });
});
