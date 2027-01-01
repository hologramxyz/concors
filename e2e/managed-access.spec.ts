import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "./signed-in";
import {
  botChoice,
  botSettings,
  chooseTemplate,
  newBot,
  openBotChat,
  openBotList,
  openFullBot,
} from "./support/bot-dock";
import { connectPerson, type TeamFixture } from "./support/team-server";

// Each choice has to reach the teammate, not just the owner's settings, so this runs against the
// real control plane with both people signed in.
test("each choice of who can message a Concors Cloud bot takes effect for a teammate", async ({
  page,
  browser,
  baseURL,
}, testInfo) => {
  const server = process.env["CONCORS_TEAM_SERVER_DIR"],
    database = process.env["TEST_TEAM_DATABASE_URL"];
  test.skip(
    !server || !database,
    "Set the control-plane checkout and a disposable PostgreSQL URL for this cross-repository test.",
  );
  if (!server || !database) return;
  test.setTimeout(180000);
  page.setDefaultTimeout(15000);
  const dir = await mkdtemp(join(tmpdir(), "team-access-")),
    path = join(dir, "sessions.json");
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
  const peer = await browser.newContext({ ...(baseURL ? { baseURL } : {}) });
  try {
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
    const fixture: TeamFixture = JSON.parse(await readFile(path, "utf8"));
    const [maya, leo] = fixture.users;
    const call = async (token: string, to: string, data: unknown) => {
      const response = await page.request.post(fixture.url + "/api/v1/team" + to, {
        headers: { authorization: "Bearer " + token },
        data,
      });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const team = await call(maya.token, "/", { name: "Holo" });
    await call(maya.token, `/${team.id}/commands`, { kind: "invite", email: leo.email });
    const home = await page.request.get(fixture.url + "/api/v1/team/", {
      headers: { authorization: "Bearer " + leo.token },
    });
    const invitation = (await home.json()).invitations[0];
    await call(leo.token, "/join", { id: invitation.id });

    const other = await peer.newPage();
    other.setDefaultTimeout(15000);
    for (const [client, person] of [
      [page, maya],
      [other, leo],
    ] as const) {
      await client.addInitScript(({ key, id }) => localStorage.setItem(key, id), {
        key: "concors:workspace:" + person.id,
        id: team.id,
      });
      await connectPerson(client, fixture, person);
    }

    // Made for everyone from the start.
    const dialog = await newBot(page);
    await botSettings(page);
    await botChoice(page, "Runs on", "Concors Cloud");
    const create = dialog.getByRole("region", { name: "Who has access" });
    await expect(create.getByText("Only you")).toBeVisible();
    await botChoice(page, "Direct messages", "Everyone in Holo");
    await expect(create.getByText("Anyone in the channel")).toBeVisible();
    await expect(create.getByText("Includes people who join later")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("create-everyone.png") });
    await dialog.getByRole("button", { name: "Done", exact: true }).click();
    await chooseTemplate(page, "Reviewer");
    await dialog.getByRole("button", { name: "Create bot", exact: true }).click();
    await expect(page.getByPlaceholder("Message @reviewer")).toBeVisible();

    const seen = async (there: boolean) => {
      await other.reload();
      const directory = await openBotList(other);
      const close = directory.getByRole("button", { name: "Close bot chats" });
      await expect(close).toBeVisible();
      await expect(directory.getByRole("button", { name: "reviewer", exact: true })).toHaveCount(
        there ? 1 : 0,
      );
      await close.click();
    };
    await seen(true);
    const chat = await openBotChat(other, "reviewer");
    await chat.getByPlaceholder("Message @reviewer").fill("What is blocked?");
    await chat.getByPlaceholder("Message @reviewer").press("Enter");
    await expect(chat.getByText(/Nothing is blocked/)).toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: "Bot settings", exact: true }).click();
    await page.getByRole("tab", { name: "Access" }).click();
    const access = page.getByRole("region", { name: "Who has access" });
    const direct = access.getByRole("combobox", { name: "Direct messages" });
    const choose = async (name: string) => {
      await direct.click();
      await page.getByRole("option", { name, exact: true }).click();
      await expect(access.getByRole("status")).toHaveText(
        name === "Specific people" ? "Only you for now" : "Saved",
      );
    };
    await expect(direct).toHaveText("Everyone in Holo");

    await choose("Only me");
    await expect(access.getByText("Private to you")).toBeVisible();
    await expect(access.getByText("Anyone in channels it joins")).toBeVisible();
    await seen(false);

    await choose("Specific people");
    await expect(access.getByText("No one picked yet")).toBeVisible();
    await seen(false);
    await access.getByRole("checkbox", { name: "Leo" }).check();
    await expect(access.getByText("1 of 1 teammates")).toBeVisible();
    await expect(access.getByRole("status")).toHaveText("Saved");
    await seen(true);

    await choose("Everyone in Holo");
    await seen(true);
    // What was saved is what opens next time.
    await page.reload();
    await openFullBot(page, "reviewer");
    await page.getByRole("button", { name: "Bot settings", exact: true }).click();
    await page.getByRole("tab", { name: "Access" }).click();
    await expect(direct).toHaveText("Everyone in Holo");
  } finally {
    await peer.close();
    child.kill("SIGTERM");
    await closed;
    await rm(dir, { recursive: true, force: true });
  }
});
