import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E configuration for Resume Tailor.
 *
 * Hermetic by construction: the suite only ever runs against a local dev
 * server (started below via webServer). A non-local PLAYWRIGHT_BASE_URL is
 * rejected outright so tests can never point at production or a preview
 * deployment; external APIs are mocked/blocked per-spec (see fixtures.ts).
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:3000";
const { hostname } = new URL(baseURL);
if (hostname !== "localhost" && hostname !== "127.0.0.1") {
  throw new Error(
    `Refusing to run e2e against non-local baseURL "${baseURL}". ` +
      "E2E must target the local dev server, never production/preview."
  );
}

export default defineConfig({
  testDir: "./tests/e2e",
  // A single dev server compiles routes on demand; parallel workers contend
  // for it and produced spurious 60s timeouts. Serial is deterministic.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // CI also emits the HTML report (uploaded as a failure artifact by the
  // e2e workflow job); local runs keep the plain list reporter.
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never" }]]
    : "list",
  timeout: 120_000,
  expect: { timeout: process.env.CI ? 20_000 : 10_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_BASE_URL
    ? undefined
    : {
        command: "npm run dev -- --hostname 127.0.0.1 --port 3000",
        url: "http://127.0.0.1:3000",
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          // VM TLS interception: dev server needs the system CA store.
          NEXT_TURBOPACK_EXPERIMENTAL_USE_SYSTEM_TLS_CERTS: "1",
          NODE_OPTIONS: "--use-system-ca",
        },
      },
});
