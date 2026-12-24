import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, parse } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { AgentInfo, WorkspaceOperation } from "@concors/protocol";
import { WorkspaceStore } from "../workspace/store.ts";
import { AgentManager } from "../agents/manager.ts";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import type { AgentToolContext } from "../agents/providers/index.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { ScheduleStore } from "../schedules/store.ts";
import { ScheduleManager } from "../schedules/manager.ts";
import { ScheduleTools } from "../schedules/tools.ts";
import { PROJECT_FOLDER_TOOL, ProjectAnchor } from "./anchor.ts";

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});
const ignore = () => undefined;

/** A project in the home folder with a chat in it, and the tools that chat is given. */
async function setup(directoryMode?: "follow") {
  const data = realpathSync.native(mkdtempSync(join(tmpdir(), "concors-anchor-")));
  const home = join(data, "home");
  mkdirSync(home);
  const store = new WorkspaceStore(join(data, "workspace.sqlite"));
  store.home = home;
  const registry = new ProviderRegistry(join(data, "providers"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  const tools = new ScheduleTools();
  const providers: TestAgentProvider[] = [];
  const agents = new AgentManager(
    store,
    ignore,
    ignore,
    (_cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      providers.push(provider);
      return provider;
    },
    registry,
    undefined,
    (info) => tools.context(info),
  );
  const schedules = new ScheduleManager(
    new ScheduleStore(":memory:"),
    store,
    agents,
    registry,
    ignore,
  );
  const changed = vi.fn();
  await tools.start(schedules, undefined, new ProjectAnchor(store, changed));
  cleanups.push(async () => {
    await tools.close();
    await schedules.close();
    await agents.close();
    registry.close();
    store.close();
    rmSync(data, { recursive: true, force: true });
  });
  const epoch = store.snapshot().epoch;
  const run = (operation: WorkspaceOperation) => {
    const { outcome } = store.execute({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch,
      operation,
    }).result;
    if (outcome.status === "rejected") throw new Error(outcome.message);
  };
  const projectId = randomUUID(),
    tabId = randomUUID(),
    paneId = randomUUID();
  run({
    kind: "project.add",
    projectId,
    name: "Project 1",
    directory: home,
    ...(directoryMode ? { directoryMode } : {}),
  });
  run({
    kind: "tab.create",
    projectId,
    expectedVersion: 0,
    tabId,
    paneId,
    name: "Tab 1",
    profile: "chat",
  });
  const request = (operation: Parameters<AgentManager["request"]>[0]["operation"]) =>
    agents.request({ type: "agent.request", requestId: randomUUID(), operation });
  await request({ kind: "start", epoch, projectId, tabId, paneId, expectedVersion: 1 });
  const chat = (): AgentInfo => store.agents()[0]!;
  await expect.poll(() => store.agents()[0]?.status).toBe("idle");
  /** Sends a message and returns everything the CLI was given with it. */
  const send = async (text: string) => {
    const turns = () =>
      providers.flatMap((p) => p.requests.filter(({ method }) => method === "turn/start"));
    const before = turns().length;
    await request({ kind: "send", sessionId: chat().id, text });
    await expect.poll(() => turns().length).toBe(before + 1);
    await expect.poll(() => chat().status, { timeout: 5000 }).toBe("done");
    return JSON.stringify(turns().at(-1)?.params);
  };
  const context: AgentToolContext = tools.context(chat());
  const mcp = context.mcp;
  if (mcp?.type !== "http") throw new Error("No tools");
  const anchor = async (directory: string) => {
    const response = await fetch(mcp.url, {
      method: "POST",
      headers: {
        ...mcp.headers,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: PROJECT_FOLDER_TOOL, arguments: { directory } },
      }),
    });
    const { result } = (await response.json()) as {
      result: { isError?: boolean; content: { text: string }[] };
    };
    return { failed: !!result.isError, text: result.content[0]?.text ?? "" };
  };
  const project = () => store.snapshot().projects[0]!;
  return { home, store, run, projectId, paneId, project, send, anchor, changed, context };
}

it("a chat gives a project still in home the folder it made, once", async () => {
  const f = await setup("follow");
  expect(await f.send("Build me a job application tracker")).toContain(PROJECT_FOLDER_TOOL);

  const repo = join(f.home, "job-application");
  mkdirSync(join(repo, "src"), { recursive: true });
  execFileSync("git", ["init", repo], { stdio: "ignore" });
  // A folder inside it gives the repository's root, as a terminal's `cd` does.
  expect(await f.anchor(join(repo, "src"))).toMatchObject({ failed: false });
  expect(f.changed).toHaveBeenCalledOnce();
  expect(f.project()).toMatchObject({
    directory: repo,
    directoryMode: "pinned",
    name: "job-application",
  });
  expect(f.project().followPaneId).toBeUndefined();

  // It is not asked again, and nothing moves the project afterwards.
  expect(await f.send("Now add a page")).not.toContain(PROJECT_FOLDER_TOOL);
  expect(await f.anchor(repo)).toMatchObject({ failed: false });
  const other = join(f.home, "other");
  mkdirSync(other);
  expect(await f.anchor(other)).toMatchObject({ failed: true });
  expect(f.changed).toHaveBeenCalledOnce();
  expect(f.project().directory).toBe(repo);

  // The chat's CLI is still in home, but a tab opened beside it is in the project.
  f.run({
    kind: "tab.create",
    projectId: f.projectId,
    expectedVersion: f.project().version,
    tabId: randomUUID(),
    paneId: randomUUID(),
    sourcePaneId: f.paneId,
    name: "Tab 2",
    profile: "shell",
  });
  expect(f.project().tabs[1]?.nodes[0]).toMatchObject({ directory: repo });
});

it("keeps a name the person chose, and works once the first tab is gone", async () => {
  const f = await setup("follow");
  f.run({
    kind: "project.rename",
    projectId: f.projectId,
    expectedVersion: f.project().version,
    name: "Job Application",
  });
  f.run({
    kind: "tab.close",
    projectId: f.projectId,
    expectedVersion: f.project().version,
    tabId: f.project().tabs[0]!.id,
  });
  expect(f.project().directoryMode).toBe("pinned");
  const folder = join(f.home, "applications");
  mkdirSync(folder);
  expect(await f.anchor(folder)).toMatchObject({ failed: false });
  expect(f.project()).toMatchObject({ name: "Job Application", directory: folder });
});

it("refuses drive roots, home, its ancestors and folders that do not exist", async () => {
  const f = await setup("follow");
  // Home kept in a repository of its own does not make every folder in it home.
  execFileSync("git", ["init", f.home], { stdio: "ignore" });
  const alias = join(f.home, "..", "alias");
  symlinkSync(f.home, alias, "junction");
  for (const directory of [
    f.home,
    alias,
    join(f.home, ".."),
    parse(f.home).root,
    "/", // The working drive can differ from the home drive on Windows.
    join(f.home, "missing"),
    "relative",
  ])
    expect((await f.anchor(directory)).failed, directory).toBe(true);
  expect(f.project().directory).toBe(f.home);
  const folder = join(f.home, "notes");
  mkdirSync(folder);
  await f.anchor(folder);
  expect(f.project().directory).toBe(folder);
});

it("leaves alone a project the person opened on home themselves", async () => {
  const f = await setup();
  expect(f.context.projectFolder?.()).toBeUndefined();
  const folder = join(f.home, "app");
  mkdirSync(folder);
  expect((await f.anchor(folder)).failed).toBe(true);
  expect(f.project().directory).toBe(f.home);
});

it("opens tabs and splits in a project outside home without moving the running chat", async () => {
  const f = await setup("follow");
  const folder = join(f.home, "..", "external-drive");
  mkdirSync(folder);
  expect(await f.anchor(folder)).toMatchObject({ failed: false });
  const original = f.project().tabs[0]!;
  f.run({
    kind: "tab.create",
    projectId: f.projectId,
    expectedVersion: f.project().version,
    sourcePaneId: f.paneId,
    tabId: randomUUID(),
    paneId: randomUUID(),
    name: "Tab 2",
    profile: "shell",
  });
  const split = randomUUID();
  f.run({
    kind: "pane.split",
    projectId: f.projectId,
    expectedVersion: f.project().version,
    tabId: original.id,
    paneId: f.paneId,
    newPaneId: split,
    splitId: randomUUID(),
    axis: "horizontal",
    profile: "chat",
  });
  const tabs = f.project().tabs;
  expect(f.store.agents()[0]?.directory).toBe(f.home);
  expect(tabs[1]?.nodes[0]).toMatchObject({ directory: folder });
  expect(tabs[0]?.nodes.find((node) => node.id === split)).toMatchObject({ directory: folder });
});

it("rejects an oversized folder update without pinning the project", async () => {
  const f = await setup("follow");
  // One valid path can take the workspace above its byte limit when copied to every idle pane.
  for (let i = 0; i < 6; i++) {
    const tabId = randomUUID();
    const paneId = randomUUID();
    f.run({
      kind: "tab.create",
      projectId: f.projectId,
      expectedVersion: f.project().version,
      tabId,
      paneId,
      name: "Pending",
      profile: "chat",
    });
    for (let n = 1; n < 24; n++)
      f.run({
        kind: "pane.split",
        projectId: f.projectId,
        expectedVersion: f.project().version,
        tabId,
        paneId,
        newPaneId: randomUUID(),
        splitId: randomUUID(),
        axis: "horizontal",
        profile: "chat",
      });
  }
  const before = f.store.snapshot();
  const deep = join(f.home, ...Array.from({ length: 19 }, () => "x".repeat(200)));
  expect(() => f.store.anchorProject(f.projectId, deep)).toThrow("512 KiB");
  expect(f.store.snapshot()).toEqual(before);
  expect(f.store.anchorProject(f.projectId, join(f.home, "app"))).toBe(true);
});
