import { defineConfig } from "@playwright/test";

const shopUrl = process.env.SHOP_URL || "http://localhost:8080";
const operatorUrl = process.env.OPERATOR_URL || "http://localhost:8081";

// Russian is the pages' default (spec 003). The 001 and 002 suites assert English text, so every
// context starts with English saved for both origins. i18n.spec.js clears this to test Russian.
const english = (url) => ({ origin: new URL(url).origin, localStorage: [{ name: "ui-lang", value: "en" }] });

export default defineConfig({
  use: {
    browserName: "chromium",
    baseURL: shopUrl,
    storageState: { cookies: [], origins: [english(shopUrl), english(operatorUrl)] },
  },
  workers: 1,
  timeout: 90_000,
});
