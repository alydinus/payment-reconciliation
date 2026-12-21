import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

// Each service serves its own page. The base path is where that service publishes the assets.
const pages = {
  shop: { base: "/web/", port: ["SHOP_PORT", "8080"] as const, paths: ["/api", "/login", "/logout"] },
  operator: { base: "/demo/", port: ["OPERATOR_PORT", "8081"] as const, paths: ["/demo/payments", "/demo/mode", "/login"] },
};

export default defineConfig(({ mode }) => {
  if (mode === "test") return { test: { include: ["*/src/**/*.test.ts"] } };
  const page = mode === "operator" ? "operator" : "shop";
  const { base, port: [variable, fallback], paths } = pages[page];
  const target = "http://localhost:" + (loadEnv(mode, "..", variable)[variable] || fallback);
  return {
    root: page,
    base,
    plugins: [react()],
    build: { outDir: "../dist/" + page, emptyOutDir: true },
    server: { proxy: Object.fromEntries(paths.map((path) => [path, { target }])) },
  };
});
