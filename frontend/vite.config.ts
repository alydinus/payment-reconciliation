import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Each service serves its own page. The base path is where that service publishes the assets.
const pages = {
  shop: { base: "/web/", backend: "http://localhost:8080", paths: ["/api", "/login", "/logout"] },
  operator: { base: "/demo/", backend: "http://localhost:8081", paths: ["/demo/payments", "/demo/mode", "/login"] },
};

export default defineConfig(({ mode }) => {
  if (mode === "test") return { test: { include: ["*/src/**/*.test.ts"] } };
  const page = mode === "operator" ? "operator" : "shop";
  const { base, backend, paths } = pages[page];
  return {
    root: page,
    base,
    plugins: [react()],
    build: { outDir: "../dist/" + page, emptyOutDir: true },
    server: { proxy: Object.fromEntries(paths.map((path) => [path, { target: backend }])) },
  };
});
