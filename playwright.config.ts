import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: "*.spec.ts",
  workers: 1,
  timeout: 180_000,
  use: { baseURL: process.env.REPFORGE_TEST_URL ?? "http://127.0.0.1:3000", channel: process.env.REPFORGE_TEST_BROWSER, actionTimeout: 15_000, navigationTimeout: 30_000, viewport: { width: 1280, height: 900 }, trace: "retain-on-failure", screenshot: "only-on-failure" },
  reporter: "list",
});
