import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { expect, signedIn } from "../signed-in.ts";

export interface Person {
  id: string;
  name: string;
  email: string;
  token: string;
}
export interface Fixture {
  url: string;
  users: [Person, Person];
}

/** Signs a page in as one of the fixture people and sends its team requests to the real server. */
export async function connect(page: Page, fixture: Fixture, person: Person, legacyReceipt = false) {
  await signedIn(page, person.name, undefined, {
    teamPilot: true,
    userId: person.id,
    email: person.email,
  });
  await page.route("https://profiles.example.test/*", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="23" fill="teal"/></svg>',
    }),
  );
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const uri = new URL(route.request().url());
    const path = uri.pathname + uri.search;
    const response = await route.fetch({
      url: fixture.url + path,
      headers: { authorization: "Bearer " + person.token, "content-type": "application/json" },
    });
    let receipt: Record<string, unknown> | undefined;
    // The first client emulates a server with no bot attribution. The second
    // consumes unmodified receipts to test the actual bot and origin channel.
    if (legacyReceipt && response.ok() && uri.pathname.startsWith("/api/v1/team/actions/")) {
      const body = route.request().postDataJSON();
      const result = await response.json();
      if (result.operation?.kind === "start_session" && body.state === "claimed") {
        receipt = { ...result };
        delete receipt.botId;
        delete receipt.roomId;
      }
    }
    await route.fulfill({
      response,
      ...(receipt && { json: receipt }),
      headers: {
        ...response.headers(),
        "access-control-allow-origin":
          route.request().headers()["origin"] ?? new URL(page.url()).origin,
        "access-control-allow-credentials": "true",
      },
    });
  });
  await page.goto("/");
}

/** The real control plane, from its own checkout, on a disposable database. */
export function startControlPlane(server: string, database: string, dir: string) {
  const path = join(dir, "sessions.json");
  const child = spawn(
    process.execPath,
    ["--import", "tsx", "tests/support/team-browser.ts", path],
    {
      cwd: server,
      stdio: "inherit",
      env: {
        ...process.env,
        NODE_ENV: "test",
        DATABASE_URL: database,
        PUBLIC_API_URL: "http://localhost:3000",
        CORS_ORIGINS: "http://localhost:1420",
      },
    },
  );
  const closed = new Promise((resolve) => child.once("close", resolve));
  return {
    path,
    async ready(): Promise<Fixture> {
      await expect
        .poll(
          async () => {
            if (child.exitCode !== null) throw new Error("Control plane exited");
            return readFile(path, "utf8").then(
              () => true,
              () => false,
            );
          },
          { timeout: 20000 },
        )
        .toBe(true);
      return JSON.parse(await readFile(path, "utf8")) as Fixture;
    },
    async stop() {
      child.kill("SIGTERM");
      await closed;
    },
  };
}
