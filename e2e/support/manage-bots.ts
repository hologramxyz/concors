import type { Page } from "@playwright/test";
import { signedIn } from "../signed-in";

export const team = "497141d7-7756-46ad-a1f7-5af3dc35bc70";
const model = "deepseek/deepseek-v4.1-flash";
const appearances = [
  { body: "supervisor", palette: "blue", face: "face-pleading" },
  { body: "clover", palette: "lime", face: "face-01" },
  { body: "bear", palette: "yellow", face: "face-04" },
  { body: "ghost", palette: "red", face: "face-03" },
  { body: "quatrefoil", palette: "terracotta", face: "face-starry" },
  { body: "pebble", palette: "green", face: "face-goofy" },
];
const looks = appearances.map((look) => ({ version: 1, material: "flat", ...look }));

interface Fixture {
  /** The team's bots: the person's own, a teammate's (`theirs`) or connected ones. */
  bots?: {
    name: string;
    theirs?: boolean;
    provider?: "devin" | "grok-bot";
    noChat?: boolean;
    /** Without a role or responsibilities. */
    blank?: boolean;
    /** Without automations. */
    idle?: boolean;
  }[];
  /** The person's private bots in the team, and the ones in Personal. */
  privately?: string[];
  personal?: string[];
}

/** A team, Studio, with a #general channel, and the Personal workspace. Returns what is sent. */
export async function manageBots(
  page: Page,
  { bots = [], privately = [], personal = [] }: Fixture = {},
) {
  const sent: Record<string, unknown>[] = [];
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  const made = (name: string, at: number, more: object = {}) => ({
    id: name,
    name,
    owner: "e2e-user",
    model,
    appearance: looks[at % looks.length],
    sharedWith: [],
    canDm: true,
    role: "Plans the week",
    instructions:
      "Read the board every morning. List what is blocked and who can unblock it. Move anything " +
      "finished to Done, and ask before you close a task someone else opened.",
    ...more,
  });
  const dm = (name: string) => ({
    id: "chat-" + name,
    name,
    kind: "dm",
    visibility: "private",
    people: ["e2e-user"],
    bots: [name],
    topic: "",
    description: "",
    lastAt: null,
  });
  const channel = {
    id: "general",
    name: "general",
    kind: "channel",
    visibility: "public",
    people: [],
    bots: bots.filter((bot) => !bot.provider).map((bot) => bot.name),
    topic: "",
    description: "",
    lastAt: null,
  };
  const shared = {
    members: [
      { id: "e2e-user", name: "Morgan" },
      { id: "other", name: "Maya" },
    ],
    tasks: [],
    pulls: [],
    artifacts: [],
    actions: [],
    invites: [],
  };
  const teamBots = bots.map(({ name, theirs, provider, blank }, at) =>
    made(name, at, {
      ...(blank ? { role: "", instructions: "" } : {}),
      ...(theirs ? { owner: "other", sharedWith: ["e2e-user"] } : {}),
      ...(provider
        ? {
            externalProvider: provider,
            appearance: { mark: provider },
          }
        : {}),
    }),
  );
  await page.route("**/api/v1/team/**", (route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fallback();
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET") {
      const command = request.postDataJSON() as Record<string, unknown>;
      sent.push(command);
      const bot = teamBots.find((one) => one.id === command["botId"]);
      if (command["kind"] === "configure_bot" && bot) {
        const { kind: _, botId: __, ...change } = command;
        Object.assign(bot, change);
      }
      return route.fulfill({ json: { id: "made" } });
    }
    if (path.endsWith("/team/"))
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          privateBotWorkspaces: true,
          externalBots: true,
          externalSharing: true,
          teams: [{ id: team, name: "Studio", owner: "e2e-user" }],
          invitations: [],
          models: [model],
          modelDetails: [
            {
              id: model,
              provider: "deepseek",
              name: "DeepSeek V4.1 Flash",
              inputPerMillion: 0.3,
              outputPerMillion: 1.2,
              contextWindow: 128000,
            },
          ],
          turnReserve: 250000,
          micros: 0,
          spent: 0,
          held: 0,
          ledger: [],
        },
      });
    if (path.endsWith(`/${team}`))
      return route.fulfill({
        json: {
          ...shared,
          bots: teamBots,
          rooms: [channel, ...bots.filter((bot) => !bot.noChat).map((bot) => dm(bot.name))],
        },
      });
    if (path.endsWith("/mine"))
      return route.fulfill({
        json: {
          ...shared,
          members: shared.members.slice(0, 1),
          bots: [
            ...privately.map((name, at) => made(name, at + 3, { workspaceId: team })),
            ...personal.map((name, at) => made(name, at + 1)),
          ],
          rooms: [...privately, ...personal].map(dm),
        },
      });
    if (path.endsWith("/automations"))
      return route.fulfill({
        json: {
          webhookBase: "https://example.com/",
          items: bots.some((bot) => bot.idle && path.includes("/chat-" + bot.name + "/"))
            ? []
            : [
                {
                  id: "morning",
                  name: "Morning briefing",
                  prompt: "Summarize the board and flag anything blocked since yesterday.",
                  trigger: {
                    kind: "weekly",
                    days: [1, 2, 3, 4, 5],
                    time: "09:00",
                    timezone: "UTC",
                  },
                  enabled: true,
                  nextAt: null,
                  lastAt: null,
                  lastError: null,
                  status: null,
                },
              ],
        },
      });
    return route.fulfill({
      json: {
        messages: path.includes("/rooms/general")
          ? [
              {
                id: "m1",
                userId: "other",
                botId: null,
                text: "The release notes are ready for a last look.",
                createdAt: "2026-12-29T15:00:00.000Z",
              },
            ]
          : [],
        reactions: [],
        turns: [],
        actions: [],
        ...(bots.some((bot) => bot.provider && path.endsWith("/chat-" + bot.name))
          ? { external: { state: "ready", replyState: "off", sessionUrl: null, detail: null } }
          : {}),
      },
    });
  });
  return sent;
}

export const manageRow = (page: Page) =>
  page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: "Manage bots", exact: true });

export async function openStudio(page: Page) {
  await page.getByRole("button", { name: "Workspace: Personal" }).click();
  await page.getByRole("menuitem", { name: "Studio", exact: true }).click();
}
