import { test, expect } from "@playwright/test";
test.describe("funnel (ART-143-146)", () => {
  test("homepage offers instant free audit, no signup, and one-click sample", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Start Free Audit — No Signup/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /One-Click Sample/i }).first()).toBeVisible();
  });
  test("sample is cached with stuffing-refusal receipt and pricing visible", async ({ page }) => {
    await page.goto("/sample-result");
    await expect(page.getByTestId("stuffing-refusal-receipt")).toContainText(/stuffing refused/i);
    await expect(page.getByTestId("funnel-pricing-strip")).toContainText(/Unlock the full result/i);
    await expect(page.getByTestId("funnel-pricing-cta")).toHaveAttribute("href", "/pricing");
  });
});
