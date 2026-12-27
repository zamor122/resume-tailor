import { test as base, expect } from "@playwright/test";

/**
 * Hermetic e2e fixture.
 *
 * - Aborts every non-local request (analytics, ads, fonts, Turnstile,
 *   Supabase, ...) so the suite never touches the network and
 *   `networkidle`-style waits cannot hang on third-party beacons.
 * - Stubs the local API calls every page makes on load / interaction that
 *   are not the subject of a spec: auth session (signed-out guest),
 *   deterministic score recompute, and elicitation questions (none, so
 *   tailoring proceeds straight to the mocked stream).
 *
 * Specs register their own page.route mocks after this fixture runs;
 * Playwright matches routes last-registered-first, so spec mocks win.
 */
export const test = base.extend({
  page: async ({ page }, runTest) => {
    // The Next.js dev-tools overlay (nextjs-portal, bottom-left "N Issue"
    // badge) is dev-only chrome, not app UI, and it covers the mobile
    // bottom nav's first tab, intercepting its clicks. Hide it; uncaught
    // page errors are still asserted by specs via pageerror listeners.
    await page.addInitScript(() => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.addEventListener("DOMContentLoaded", () =>
        document.head.appendChild(style)
      );
    });

    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (
        url.protocol === "data:" ||
        url.protocol === "blob:" ||
        url.hostname === "localhost" ||
        url.hostname === "127.0.0.1"
      ) {
        await route.continue();
      } else {
        await route.abort();
      }
    });

    await page.route("**/api/auth/session", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ authenticated: false, user: null }),
      });
    });

    await page.route("**/api/resume/score", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ score: 89 }),
      });
    });

    await page.route("**/api/elicitation/questions", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ questions: [] }),
      });
    });

    // Job-title extraction is an LLM call server-side; stub it out.
    await page.route("**/api/tailor/job/title", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({}),
      });
    });

    await runTest(page);
  },
});

export { expect };
