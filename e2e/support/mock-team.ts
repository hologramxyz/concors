import type { Page } from "@playwright/test";
import { signedIn } from "../signed-in.ts";
import { openFullBot } from "./bot-dock.ts";

const user = "e2e-user";
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

export const mockMessage = (
  id: string,
  from: { userId?: string; botId?: string },
  text: string,
  minutes: number,
  threadId: string | null = null,
) => ({
  id,
  userId: from.userId ?? null,
  botId: from.botId ?? null,
  threadId,
  text,
  cards: [],
  createdAt: at(minutes),
});

/** A bot task in #design whose message is `work`. */
export function mockTask(change: object = {}) {
  return {
    id: "task",
    origin: "mention",
    messageId: "work",
    threadId: "work",
    botId: "scout",
    hostId: user,
    turnId: "turn",
    name: "Prepare a release checklist",
    status: "working",
    progress: "Reading files.",
    waiting: null,
    error: null,
    offline: false,
    activity: "reading",
    step: { now: 2, total: 4 },
    provider: "codex",
    createdAt: at(8),
    updatedAt: at(1),
    actions: [],
    ...change,
  };
}

/** Answers the team requests of a page that is already signed in. Later changes to the arrays show. */
export async function mockTeam(
  page: Page,
  messages: Record<"design" | "scout", ReturnType<typeof mockMessage>[]>,
  visibility: "public" | "private" = "public",
  /** The bot tasks in #design, as the server lists them. */
  tasks?: object[],
  /** The phone checks that a team and its rooms have the server's kind of ID. */
  ids = { team: "northwind", design: "design", scout: "scout" },
  /** Features the control plane turns on for the team, as its home reports them. */
  features: Record<string, boolean> = {},
) {
  const people = [user, "sam"];
  const view = {
    members: [
      { id: user, name: "Riley Park", image: null },
      { id: "sam", name: "Samantha Okafor-Lindqvist", image: null },
    ],
    rooms: [
      { id: ids.design, name: "design", kind: "channel", people, bots: ["scout"] },
      { id: ids.scout, name: "scout", kind: "dm", people: [user], bots: ["scout"] },
    ].map((room) => ({ ...room, topic: "", description: "", visibility, lastAt: at(1) })),
    bots: [
      {
        id: "scout",
        name: "scout",
        owner: user,
        model: "openai/gpt-5",
        appearance: null,
        sharedWith: [],
        canDm: true,
        role: "",
        instructions: "Keep the board current.",
      },
    ],
    tasks: [],
    pulls: [],
    artifacts: [],
    actions: [],
    invites: [],
  };
  await page.route("**/api/v1/team/**", async (route) => {
    if (route.request().method() === "OPTIONS") return route.fallback();
    // The phone's page is served from another port than the API it asks for.
    const headers = {
      "access-control-allow-origin": route.request().headers()["origin"] ?? "*",
      "access-control-allow-credentials": "true",
    };
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== "GET") return route.fulfill({ headers, json: { id: "sent" } });
    if (path.endsWith("/team/"))
      return route.fulfill({
        headers,
        json: {
          teams: [{ id: ids.team, name: "Northwind", owner: user }],
          invitations: [],
          models: ["openai/gpt-5"],
          turnReserve: 250000,
          micros: 1000000,
          spent: 0,
          held: 0,
          ledger: [],
          ...features,
        },
      });
    if (path.endsWith("/team/" + ids.team)) return route.fulfill({ headers, json: view });
    const room = (["design", "scout"] as const).find((name) =>
      path.endsWith("/rooms/" + ids[name]),
    );
    if (!room) return route.fallback();
    return route.fulfill({
      headers,
      json: {
        messages: messages[room],
        reactions: [],
        turns: [],
        actions: [],
        ...(tasks && room === "design" ? { tasks } : {}),
      },
    });
  });
}

/** Signed in, in a made-up team with a channel (#design) and a bot's direct message (scout). */
export async function openMockTeam(
  page: Page,
  messages: Record<"design" | "scout", ReturnType<typeof mockMessage>[]>,
  visibility: "public" | "private" = "public",
  tasks?: object[],
  features: Record<string, boolean> = {},
  /** The team's id, for what a machine records about it: a machine only takes a UUID. */
  team = "northwind",
) {
  await signedIn(page, "Riley Park", undefined, { teamPilot: true });
  await page.addInitScript(() => localStorage.setItem("concors.mobile-app-ios.dismissed", "true"));
  await mockTeam(
    page,
    messages,
    visibility,
    tasks,
    { team, design: "design", scout: "scout" },
    features,
  );
  await page.goto("/");
  const personal = page.getByRole("button", { name: "Workspace: Personal" });
  await personal.click();
  await page.getByRole("menuitem", { name: "Northwind", exact: true }).click();
}

/** Channels stay in the sidebar. Bot conversations expand from the global dock. */
export async function openRoom(page: Page, name: "design" | "scout") {
  if (name === "scout") {
    await openFullBot(page, "scout");
    await page.getByPlaceholder("Message @scout").waitFor();
    return;
  }
  await page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("button", { name: /^design/ })
    .first()
    .click();
}
