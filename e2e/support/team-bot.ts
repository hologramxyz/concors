import type { Page } from "@playwright/test";
import { expect, signedIn } from "../signed-in";

export async function openBot(page: Page, owned = true) {
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  const user = "e2e-user";
  const modelDetails = [
    {
      id: "deepseek/deepseek-v4-flash",
      provider: "DeepSeek",
      name: "DeepSeek V4 Flash",
      inputPerMillion: 0.09,
      outputPerMillion: 0.18,
      contextWindow: 1048576,
    },
    {
      id: "moonshotai/kimi-k2.7-code",
      provider: "Moonshot AI",
      name: "Kimi K2.7 Code",
      inputPerMillion: 0.63,
      outputPerMillion: 3.5,
      contextWindow: 262144,
    },
    {
      id: "z-ai/glm-4.7-flash",
      provider: "Z.ai",
      name: "GLM 4.7 Flash",
      inputPerMillion: 0.0605,
      outputPerMillion: 0.4,
      contextWindow: 131072,
    },
  ];
  let model = "deepseek/deepseek-v4-flash";
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          teams: [{ id: "pilot", name: "Design", owner: user }],
          invitations: [],
          models: modelDetails.map((m) => m.id),
          modelDetails,
          turnReserve: 250000,
          micros: 1000000,
          spent: 0,
          held: 0,
          ledger: [],
        },
      });
    if (path.endsWith("/pilot"))
      return route.fulfill({
        json: {
          members: [{ id: user, name: "Pilot member" }],
          rooms: [{ id: "chat", name: "chief", kind: "dm", people: [user], bots: ["chief"] }],
          bots: [
            {
              id: "chief",
              name: "chief",
              owner: owned ? user : "other",
              model,
              sharedWith: [],
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.endsWith("/rooms/chat"))
      return route.fulfill({ json: { messages: [], turns: [], actions: [] } });
    if (path.endsWith("/commands")) {
      const body = route.request().postDataJSON();
      if (body.kind === "configure_bot") {
        expect(body.botId).toBe("chief");
        model = body.model;
      }
      return route.fulfill({ json: { id: "chat" } });
    }
    return route.fallback();
  });
  await page.goto("/?view=teams");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await button("chief").click();
  return button;
}
