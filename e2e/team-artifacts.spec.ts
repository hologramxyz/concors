import { tmpdir } from "node:os";
import type { Page } from "@playwright/test";
import { seedProject } from "./support/projects";
import { expect, signedIn, test } from "./signed-in";
import type { TeamCommand, TeamView } from "@concors/api-client";
import { chooseOption } from "./support/select";

async function setup(page: Page) {
  await signedIn(page, "Morgan", undefined, { teamPilot: true });
  type Item = TeamView["artifacts"][number];
  const note = { id: crypto.randomUUID(), title: "Launch", body: "Check mobile", url: null };
  const link = {
    id: crypto.randomUUID(),
    title: "Demo",
    body: null,
    url: "https://example.com/demo",
  };
  const items: Record<string, Item[]> = { mine: [note, link], design: [], studio: [] };
  let retry = true;
  await page.route("**/api/v1/team/**", async (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fallback();
    const [space, endpoint] = new URL(req.url()).pathname.slice("/api/v1/team/".length).split("/");
    if (!space)
      return route.fulfill({
        json: {
          personalSpaceId: "mine",
          teams: [
            { id: "design", name: "Design", owner: null },
            { id: "studio", name: "Studio", owner: null },
          ],
          invitations: [],
          models: [],
          turnReserve: 250000,
          micros: 0,
          held: 0,
          spent: 0,
          ledger: [],
        },
      });
    const list = items[space];
    if (!list) throw new Error("Unexpected artifact space " + space);
    if (!endpoint)
      return route.fulfill({
        json: { members: [], rooms: [], bots: [], tasks: [], pulls: [], artifacts: list },
      });
    if (endpoint !== "commands") return route.fallback();
    const command: TeamCommand = req.postDataJSON();
    if (command.kind === "share_artifact" && "url" in command.source) {
      const id = crypto.randomUUID();
      list.push({ id, ...command.source, body: null });
      return route.fulfill({ json: { id } });
    }
    if (command.kind === "share_artifact" && "id" in command.source) {
      const { id } = command.source;
      const item = items.mine?.find((a) => a.id === id);
      if (!item) throw new Error("Missing personal source");
      const copy = { ...item, id: crypto.randomUUID() };
      list.push(copy);
      return route.fulfill({ json: { id: copy.id } });
    }
    if (command.kind === "delete_artifact" || command.kind === "update_artifact") {
      const index = list.findIndex((a) => a.id === command.id);
      const item = list[index];
      if (!item) throw new Error("Missing artifact in " + space);
      if (command.kind === "delete_artifact") list.splice(index, 1);
      else {
        if (retry) {
          retry = false;
          return route.fulfill({ status: 503, json: { message: "Try again" } });
        }
        list[index] = { ...item, title: command.title, ...command.content };
      }
      return route.fulfill({ json: { id: command.id } });
    }
    return route.fallback();
  });

  return items;
}

test("personal artifacts can be edited, copied to one team and deleted independently", async ({
  page,
}) => {
  const items = await setup(page);
  await page.goto("/?view=teams");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const action = async (title: string, name: string) => {
    await button("Actions for " + title).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const dialog = page.getByRole("dialog");
  await button("Artifacts").click();
  await action("Launch", "Edit…");
  await dialog.getByLabel("Title").fill("Release plan");
  await dialog.getByRole("textbox", { name: "Note", exact: true }).fill("Launch\nReview on mobile");
  await button("Save changes").click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Title")).toHaveValue("Release plan");
  await button("Save changes").click();
  await action("Release plan", "Share with team…");
  await expect(dialog.getByRole("combobox")).toHaveText("Choose a team");
  await chooseOption(dialog.getByRole("combobox"), "Studio");
  await button("Share").click();
  await expect(page.getByText("Shared with Studio")).toBeVisible();
  expect(items.design).toEqual([]);
  await page
    .getByRole("status")
    .filter({ hasText: "Shared with Studio" })
    .getByRole("button", { name: "View" })
    .click();
  const filter = page.getByLabel("Filter artifacts");
  await expect(filter).toHaveText("All");
  await expect(page.getByRole("heading", { name: "Release plan" })).toHaveCount(2);
  await chooseOption(filter, "Mine");
  await expect(page.getByRole("heading", { name: "Release plan" })).toHaveCount(1);
  await chooseOption(filter, "Team");
  const shared = page.getByRole("article").filter({ hasText: "Release plan" });
  await shared.getByRole("button", { name: "Read", exact: true }).click();
  await expect(page.getByText(/Review on mobile/)).toBeVisible();
  await shared.getByRole("button", { name: "Actions for Release plan" }).click();
  await expect(page.getByRole("menuitem", { name: /Share with team/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await expect(dialog).toContainText("everyone in Studio");
  await button("Cancel").click();
  await shared.getByRole("button", { name: "Actions for Release plan" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await button("Delete").click();
  await expect(page.getByText(/No artifacts yet/)).toBeVisible();
  await button("Workspace: Studio").click();
  await page.getByRole("menuitem", { name: "Personal", exact: true }).click();
  await expect(button("Actions for Release plan")).toBeVisible();
  await page.setViewportSize({ width: 375, height: 700 });
  await action("Demo", "Edit…");
  const url = dialog.getByLabel("HTTPS link");
  await url.fill("https://machine.example.com/#access_token=private");
  await button("Save changes").click();
  await expect(dialog.getByRole("alert")).toContainText("without credentials");
  await url.fill("https://example.com/new");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button("Save changes").click();
  await expect(page.getByText("https://example.com/new", { exact: true })).toBeVisible();
  await action("Demo", "Delete…");
  await button("Delete").click();
  await expect(button("Actions for Demo")).toHaveCount(0);
  await expect(button("Actions for Release plan")).toBeVisible();
});

test("sharing a personal preview only sends a separately supplied HTTPS link", async ({ page }) => {
  const items = await setup(page);
  let projectId: string | null = null;
  await page.routeWebSocket("ws://127.0.0.1:7429/ws", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((raw) => {
      const request = JSON.parse(String(raw));
      if (request.type !== "resource.request" || request.operation.kind !== "processes") {
        server.send(raw);
        return;
      }
      socket.send(
        JSON.stringify({
          type: "resource.result",
          requestId: request.requestId,
          outcome: {
            status: "processes",
            snapshot: {
              sampledAt: Date.now(),
              warnings: [],
              processes: [
                {
                  id: "11:100",
                  pid: 11,
                  parentPid: 1,
                  name: "Demo site",
                  directory: tmpdir(),
                  projectId,
                  memoryBytes: 100,
                  cpuPercent: 1,
                  state: "running",
                  ports: [5173],
                  previews: [{ port: 5173, protocol: "http" }],
                  stopBlocked: null,
                },
                {
                  id: "12:100",
                  pid: 12,
                  parentPid: 1,
                  name: "python3",
                  directory: null,
                  projectId: null,
                  memoryBytes: 100,
                  cpuPercent: 1,
                  state: "running",
                  ports: [5174],
                  previews: [{ port: 5174, protocol: "http", name: "Agent demo" }],
                  stopBlocked: null,
                },
              ],
            },
          },
        }),
      );
    });
  });
  await page.goto("/");
  await seedProject(page, "Preview project", tmpdir());
  projectId = await page
    .locator("button[data-workspace-id]")
    .first()
    .getAttribute("data-workspace-id");
  const artifacts = page.getByRole("button", { name: "Artifacts", exact: true });
  await artifacts.click();
  // Two saved artifacts, one workspace preview and one named preview outside any workspace.
  await expect(artifacts).toHaveText("Artifacts4");
  await expect(page.getByRole("button", { name: "Share Demo site with team" })).toBeVisible();
  await page.getByRole("button", { name: "Share Agent demo with team" }).click();
  const dialog = page.getByRole("dialog");
  const url = dialog.getByLabel("HTTPS link");
  await expect(url).toHaveValue("");
  await chooseOption(dialog.getByRole("combobox"), "Design");
  await url.fill("https://localhost:5174/");
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(items.design).toEqual([]);
  await url.fill("https://example.com/deployed");
  await dialog.getByRole("button", { name: "Share", exact: true }).click();
  await expect(page.getByText("Shared with Design")).toBeVisible();
  expect(items.design).toEqual([
    {
      id: expect.any(String),
      title: "Agent demo",
      url: "https://example.com/deployed",
      body: null,
    },
  ]);
});
