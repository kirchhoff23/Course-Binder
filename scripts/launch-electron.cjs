#!/usr/bin/env node

const { spawn } = require("node:child_process");

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const electronArgs = [];

if (process.platform === "linux") {
  env.ELECTRON_DISABLE_SANDBOX = env.ELECTRON_DISABLE_SANDBOX || "1";
  env.LIBGL_ALWAYS_SOFTWARE = env.LIBGL_ALWAYS_SOFTWARE || "1";
  env.GDK_BACKEND = env.GDK_BACKEND || "x11";
  electronArgs.push("--no-sandbox", "--disable-dev-shm-usage");

  if (env.WSL_DISTRO_NAME) {
    electronArgs.push("--ozone-platform=x11");
  }
}

const electronBinary = require("electron");
const child = spawn(electronBinary, [...electronArgs, ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
  windowsHide: false
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});
