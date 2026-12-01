import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The Supervisor bots prototype's local test build: a debug "Concors Bots" app beside the real one,
// signed every time with the same local "Concors Bots Dev" certificate, so macOS keeps the app's
// privacy answers (such as Documents access) across rebuilds instead of asking again. Ad hoc
// signatures change with every build, which macOS treats as a new app.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
execFileSync(
  process.execPath,
  [
    join(root, "apps/desktop/scripts/package-macos.ts"),
    "--debug",
    "--bundles",
    "app",
    "--config",
    JSON.stringify({ identifier: "dev.concors.desktop.bots", productName: "Concors Bots" }),
    ...process.argv.slice(2).filter((arg) => arg !== "--"),
  ],
  {
    cwd: root,
    stdio: "inherit",
    env: {
      ...process.env,
      APPLE_SIGNING_IDENTITY: process.env["APPLE_SIGNING_IDENTITY"] ?? "Concors Bots Dev",
      VITE_CONCORS_API_URL: process.env["VITE_CONCORS_API_URL"] ?? "http://127.0.0.1:9",
    },
  },
);
