import { defineConfig } from "@playwright/test";
const live = process.env.CINEMA_LIVE === "1";
const preview = process.env.CINEMA_PREVIEW === "1";
if (preview && live) throw Error("Offline tests require simulated accounts.");
if (live) {
  process.loadEnvFile(".env.qa");
  if (!process.env.QA_A || !process.env.QA_PASS_A)
    throw Error("Missing QA fixture");
}
export default defineConfig({
  testDir: "e2e",
  timeout: 240000,
  use: {
    actionTimeout: 30000,
    baseURL: "http://127.0.0.1:4186",
    launchOptions: process.platform === "win32" ? { channel: "chrome" } : {},
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command:
      "npm run " +
      (preview ? "preview" : "dev") +
      " -- --host 127.0.0.1 --port 4186 --strictPort",
    url: "http://127.0.0.1:4186",
    env: live
      ? {}
      : {
          VITE_SUPABASE_URL: "https://cinema.test",
          VITE_SUPABASE_PUBLISHABLE_KEY: "mock-key",
        },
  },
});
