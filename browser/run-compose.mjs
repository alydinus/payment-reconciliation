import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = fileURLToPath(new URL("./node_modules/@playwright/test/cli.js", import.meta.url));
const project = "payment-browser-" + randomBytes(5).toString("hex");
const env = {
  ...process.env,
  SHOP_PORT: process.env.BROWSER_SHOP_PORT || "18080",
  OPERATOR_PORT: process.env.BROWSER_OPERATOR_PORT || "18081",
  SCHEDULER_DISABLED: "true",
  OPERATOR_AUTO_DELAY: "5s",
  BROWSER_COMPOSE_PROJECT: project,
};
env.SHOP_URL = "http://127.0.0.1:" + env.SHOP_PORT;
env.OPERATOR_URL = "http://127.0.0.1:" + env.OPERATOR_PORT;
for (const name of [
  "POSTGRES_PASSWORD", "SHOP_DB_PASSWORD", "OPERATOR_DB_PASSWORD", "SERVICE_TOKEN",
  "WEBHOOK_SECRET", "SHOPPER_PASSWORD", "OTHER_PASSWORD", "ADMIN_PASSWORD",
]) {
  env[name] = randomBytes(32).toString("hex");
}

function compose(...args) {
  return spawnSync("docker", [
    "compose", "--env-file", ".env.example", "-p", project, ...args,
  ], { cwd: root, env, stdio: "inherit" });
}

let status = 1;
try {
  const up = compose("up", "--build", "--wait");
  if (up.status === 0) {
    // Extra arguments go to Playwright, e.g. npm run test:compose -- storefront.spec.js:404 --repeat-each=10
    const tests = spawnSync(process.execPath, [cli, "test", ...process.argv.slice(2)], { env, stdio: "inherit" });
    status = tests.status ?? 1;
  }
} finally {
  const down = compose("down", "--volumes", "--rmi", "local");
  if (down.status !== 0) status = 1;
}
process.exitCode = status;
