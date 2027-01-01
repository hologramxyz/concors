import type { Page } from "@playwright/test";
import { signedIn } from "../signed-in";

export interface TeamPerson {
  id: string;
  name: string;
  email: string;
  token: string;
}
export interface TeamFixture {
  url: string;
  users: [TeamPerson, TeamPerson];
}

/** Signs a person in and sends their team requests to the control plane a test started. */
export async function connectPerson(
  page: Page,
  fixture: TeamFixture,
  person: TeamPerson,
  legacyReceipt = false,
) {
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
