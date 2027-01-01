import { openFullBot } from "./bot-dock";
import type { Page } from "@playwright/test";
import { expect, signedIn } from "../signed-in";

export async function openBot(page: Page, owned = true, initialModel?: string) {
  await signedIn(page, "Pilot member", undefined, { teamPilot: true });
  const user = "e2e-user";
  const modelDetails = [
    {
      id: "deepseek/deepseek-v4.1-flash-1017",
      provider: "DeepSeek",
      name: "DeepSeek V4.1 Flash 1017",
      inputPerMillion: 0.045,
      outputPerMillion: 0.25,
      contextWindow: 1048576,
    },
    {
      id: "moonshotai/kimi-k3.1-pro",
      provider: "Moonshot AI",
      name: "Kimi K3.1 Pro",
      inputPerMillion: 0.253,
      outputPerMillion: 8.1,
      contextWindow: 770000,
    },
    {
      id: "z-ai/glm-5.4",
      provider: "Z.ai",
      name: "GLM 5.4",
      inputPerMillion: 1.4,
      outputPerMillion: 4.4,
      contextWindow: 1048576,
    },
    {
      id: "anthropic/claude-fable-5.2",
      provider: "Anthropic",
      name: "Claude Fable 5.2",
      inputPerMillion: 8,
      outputPerMillion: 40,
      contextWindow: 1000000,
    },
    {
      id: "openai/gpt-6.3-astra",
      provider: "OpenAI",
      name: "GPT-6.3 Astra",
      inputPerMillion: 8,
      outputPerMillion: 40,
      contextWindow: 1050000,
    },
    {
      id: "google/gemini-4-neon",
      provider: "Google",
      name: "Gemini 4 Neon",
      inputPerMillion: 3,
      outputPerMillion: 15,
      contextWindow: 1048576,
    },
  ];
  let model = initialModel ?? modelDetails[0]?.id;
  const profile = {
    name: "chief",
    role: "",
    instructions: "Coordinate QA",
    appearance: null as Record<string, unknown> | null,
  };
  const channels = [
    { id: "releases", name: "releases", kind: "channel", people: [user], bots: ["chief"] },
    {
      id: "design",
      name: "design",
      kind: "channel",
      visibility: "private",
      people: [user],
      bots: [] as string[],
    },
  ];
  let sharedWith: string[] = [],
    sharedWithTeam = false;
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
          teamSharing: true,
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
          members: [
            { id: user, name: "Pilot member" },
            { id: "other", name: "Maya" },
          ],
          rooms: [
            ...channels,
            { id: "chat", name: profile.name, kind: "dm", people: [user], bots: ["chief"] },
          ],
          bots: [
            {
              id: "chief",
              ...profile,
              owner: owned ? user : "other",
              model,
              sharedWith,
              sharedWithTeam,
              canDm: true,
            },
          ],
          tasks: [],
          pulls: [],
          artifacts: [],
        },
      });
    if (path.includes("/rooms/"))
      return route.fulfill({ json: { messages: [], turns: [], actions: [] } });
    if (path.endsWith("/commands")) {
      const body = route.request().postDataJSON();
      if (body.kind === "configure_bot") {
        expect(body.botId).toBe("chief");
        model = body.model ?? model;
        if (body.name && !profile.appearance) profile.appearance = { seed: profile.name };
        profile.name = body.name ?? profile.name;
        profile.role = body.role ?? profile.role;
        profile.instructions = body.instructions ?? profile.instructions;
      } else if (body.kind === "share") {
        expect(body.botId).toBe("chief");
        sharedWith = body.people;
        sharedWithTeam = body.everyone ?? sharedWithTeam;
      } else if (body.kind === "add") {
        expect(body).toMatchObject({ roomId: "design", bots: ["chief"], people: [] });
        channels.find((channel) => channel.id === body.roomId)?.bots.push(...body.bots);
      }
      return route.fulfill({ json: { id: "chat" } });
    }
    return route.fallback();
  });
  await page.goto("/?view=teams");
  await page.getByRole("button", { name: "Workspace: Personal", exact: true }).click();
  await page.getByRole("menuitem", { name: "Design", exact: true }).click();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await openFullBot(page, "chief");
  return button;
}
