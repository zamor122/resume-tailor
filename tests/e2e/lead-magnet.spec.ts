import { test, expect } from "./fixtures";

/**
 * Lead-magnet funnel e2e (/free-guide + /api/leads/guide).
 * Hermetic: the capture POST is intercepted and fulfilled locally, so no
 * real lead is stored and no email is sent. The PDF is a committed static
 * asset and is fetched for real from the local dev server.
 */

test.describe("lead magnet — Beat the ATS Honestly", () => {
  test("landing page shows the guide offer and capture form", async ({ page }) => {
    await page.goto("/free-guide");
    await expect(page.getByRole("heading", { name: "Beat the ATS Honestly", exact: true })).toBeVisible();
    await expect(page.getByLabel("Email address for the free guide")).toBeVisible();
    await expect(page.getByRole("button", { name: "Email Me the Guide" })).toBeVisible();
    await expect(page.getByText("How the score is really calculated")).toBeVisible();
    await expect(page.getByText("The worked example: 54 → 81")).toBeVisible();
  });

  test("submitting the form posts only email + consent and shows the double opt-in message", async ({ page }) => {
    let requestBody: Record<string, unknown> | null = null;
    await page.route("**/api/leads/guide", async (route) => {
      requestBody = route.request().postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          doubleOptIn: true,
          message:
            "Check your inbox to confirm your email — your download of “Beat the ATS Honestly” unlocks right after.",
        }),
      });
    });

    await page.goto("/free-guide");
    await page.getByLabel("Email address for the free guide").fill("reader@example.com");
    await page
      .getByLabel(/Send me the confirmation email for the free guide/)
      .check();
    await page.getByRole("button", { name: "Email Me the Guide" }).click();

    await expect(page.getByRole("status")).toContainText("Check your inbox to confirm");
    expect(requestBody).toEqual({ email: "reader@example.com", consent: true });
  });

  test("submitting without consent is blocked client-side and sends nothing", async ({ page }) => {
    let posted = false;
    await page.route("**/api/leads/guide", async (route) => {
      posted = true;
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
    });

    await page.goto("/free-guide");
    await page.getByLabel("Email address for the free guide").fill("reader@example.com");
    await page.getByRole("button", { name: "Email Me the Guide" }).click();

    await expect(page.getByText("Please check the consent box so we can send your confirmation link.")).toBeVisible();
    expect(posted).toBe(false);
  });

  test("confirmed state unlocks the PDF download", async ({ page }) => {
    await page.goto("/free-guide?confirmed=1");
    const download = page.getByRole("link", { name: /Download the Free Guide \(PDF\)/ });
    await expect(download).toBeVisible();
    await expect(download).toHaveAttribute("href", "/guides/beat-the-ats-honestly.pdf");
  });

  test("invalid confirmation link explains itself and keeps the form available", async ({ page }) => {
    await page.goto("/free-guide?confirmed=invalid");
    await expect(page.getByText(/confirmation link was invalid or expired/)).toBeVisible();
    await expect(page.getByLabel("Email address for the free guide")).toBeVisible();
  });

  test("the guide PDF is served as a static asset", async ({ request }) => {
    const res = await request.get("/guides/beat-the-ats-honestly.pdf");
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toContain("application/pdf");
    const body = await res.body();
    expect(body.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(body.length).toBeGreaterThan(10_000);
  });
});
