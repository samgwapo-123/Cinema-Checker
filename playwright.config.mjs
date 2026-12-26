import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  timeout: 240000,
  use: {
    baseURL: "http://127.0.0.1:4186",
    launchOptions: process.platform === "win32" ? { channel: "chrome" } : {},
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4186 --strictPort",
    url: "http://127.0.0.1:4186",
    env: {
      VITE_SUPABASE_URL: "https://cinema.test",
      VITE_SUPABASE_PUBLISHABLE_KEY: "mock-key",
    },
  },
});
