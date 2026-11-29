import { defineConfig, devices } from "@playwright/test";

/**
 * Browser suite for the external-transfer consent flow.
 *
 * A local stub answers the Responses API, so this exercises the real
 * client → server → provider path without a key and without spending. The stub
 * is not a model: the suite asserts consent, request shape, provenance and
 * single-call reuse, not inference quality.
 *
 * The stub port is separate so a leaked process is easy to identify; the app
 * uses its own port and data directory.
 */
const PORT = Number.parseInt(process.env.E2E_CONSENT_PORT ?? "3450", 10);
const STUB_PORT = Number.parseInt(process.env.AI_STUB_PORT ?? "3451", 10);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const STUB_URL = `http://127.0.0.1:${STUB_PORT}`;
const DATA_DIR = ".local/e2e-consent";

export default defineConfig({
  testDir: "./e2e-consent",
  fullyParallel: false,
  workers: 1,
  forbidOnly: true,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node scripts/ai-stub.mjs",
      url: `${STUB_URL}/count`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: { AI_STUB_PORT: String(STUB_PORT) },
    },
    {
      command: `node -e "require('node:fs').rmSync('${DATA_DIR}',{recursive:true,force:true})" && npm run build && npx next start --hostname 127.0.0.1 --port ${PORT}`,
      url: `${BASE_URL}/api/health`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: {
        CIVICPULSE_DATA_DIR: DATA_DIR,
        CIVICPULSE_AI_MODE: "openai",
        // Accepted by the local stub only; it is not a real credential.
        OPENAI_API_KEY: "consent-suite-local-stub",
        CIVICPULSE_AI_BASE_URL: `${STUB_URL}/v1`,
        CIVICPULSE_AI_DAILY_LIMIT: "10",
        CIVICPULSE_AI_USER_DAILY_LIMIT: "10",
      },
    },
  ],
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
