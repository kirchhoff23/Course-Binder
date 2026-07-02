#!/usr/bin/env node

const http = require("node:http");
const { spawn } = require("node:child_process");

const devServerUrl = process.env.VITE_DEV_SERVER_URL || "http://127.0.0.1:5173";
const maxAttempts = 50;
const retryDelayMs = 300;

function ping(url) {
  return new Promise((resolve) => {
    const request = http.get(url, (response) => {
      response.resume();
      resolve(response.statusCode && response.statusCode < 500);
    });

    request.on("error", () => resolve(false));
    request.setTimeout(1000, () => {
      request.destroy();
      resolve(false);
    });
  });
}

async function waitForDevServer() {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const ready = await ping(devServerUrl);
    if (ready) {
      console.log(`[dev-electron] Dev server ready at ${devServerUrl}`);
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
  }

  throw new Error(`Dev server did not become ready: ${devServerUrl}`);
}

async function main() {
  await waitForDevServer();

  const child = spawn(process.execPath, ["scripts/launch-electron.cjs", "."], {
    stdio: "inherit",
    env: process.env,
    windowsHide: false
  });

  child.on("exit", (code, signal) => {
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }

    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error("[dev-electron] Startup failed", error);
  process.exit(1);
});
