import { spawn } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";
import type { Page } from "@playwright/test";

const PORT = 7431;

/** A daemon of one test's own, which it can stop and start again without the other specs losing theirs. */
export async function restartableDaemon(directory: string) {
  const launch = async () => {
    const daemon = spawn(process.execPath, [join("e2e", "support", "daemon.ts")], {
      env: {
        ...process.env,
        CONCORS_DATA_DIR: directory,
        CONCORS_E2E_DAEMON_PORT: String(PORT),
      },
      stdio: ["ignore", "ignore", "inherit"],
    });
    const exited = once(daemon, "exit");
    while (!(await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null))) {
      if (daemon.exitCode !== null) throw new Error("The test's daemon did not start");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return async () => {
      daemon.kill("SIGTERM");
      await exited;
    };
  };
  let stop = await launch();
  const url = `ws://127.0.0.1:${PORT}/ws`;
  return {
    url,
    /** Puts this daemon behind the machine that `managedHost` lists. Call it after that. */
    serve: (page: Page) =>
      page.routeWebSocket("wss://second.example/ws", (client) => {
        const server = new WebSocket(url);
        const pending: (string | Buffer)[] = [];
        client.onMessage((message) => {
          if (server.readyState === WebSocket.OPEN) server.send(message);
          else pending.push(message);
        });
        server.addEventListener("open", () => {
          for (const message of pending) server.send(message);
        });
        server.addEventListener("message", (event) => client.send(String(event.data)));
        server.addEventListener("close", () => client.close());
        client.onClose(() => server.close());
      }),
    stop: () => stop(),
    start: async () => {
      stop = await launch();
    },
  };
}
