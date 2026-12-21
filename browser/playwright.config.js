import { defineConfig } from "@playwright/test";

export default defineConfig({
  use: { browserName: "chromium", baseURL: process.env.SHOP_URL || "http://localhost:8080" },
  workers: 1,
  timeout: 90_000,
});
