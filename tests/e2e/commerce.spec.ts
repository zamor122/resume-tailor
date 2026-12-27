import { test, expect } from "@playwright/test";
test.describe("commerce guards", () => {
  test("affiliates page states payouts not yet active", async ({ page }) => {
    await page.goto("/affiliates");
    await expect(page.getByTestId("affiliate-payouts-inactive")).toContainText(/Payouts not yet active/i);
  });
  test("owner-pass endpoint rejects unauthenticated requests", async ({ request }) => {
    const res = await request.post("/api/admin/owner-pass", { data: { action: "grant", email: "synthetic@example.com" } });
    expect(res.status()).toBe(401);
  });
});
