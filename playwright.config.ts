import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";

process.env.E2E_DIR ??= mkdtempSync(join(tmpdir(), "refugee-routes-"));
process.env.E2E_PORT ??= "8798";
process.env.E2E_JOB_PORT ??= "8799";
const baseURL = `http://localhost:${process.env.E2E_PORT}`;

export default defineConfig({
  testDir: "e2e", timeout: 60_000, forbidOnly: !!process.env.CI, reporter: "list",
  // Uses the Chrome that's already installed, on this computer and on GitHub's.
  use: { baseURL, channel: "chrome", trace: "retain-on-failure" },
  webServer: { command: "node e2e/serve.mjs", url: baseURL, timeout: 90_000, gracefulShutdown: { signal: "SIGTERM", timeout: 5000 } },
});
