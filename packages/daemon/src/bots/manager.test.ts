import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  BOT_WAKE_LIMIT,
  SUPERVISOR_REFERENCES_MARKER,
  type AgentOperation,
  type Bot,
  type BotOperation,
  type SupervisorControlSchema,
} from "@concors/protocol";
import type { z } from "zod";
import { WorkspaceStore } from "../workspace/store.ts";
import { AgentManager } from "../agents/manager.ts";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { SupervisorManager } from "../supervisor/manager.ts";
import { BotManager } from "./manager.ts";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

async function setup() {
  const directory = await mkdtemp(join(tmpdir(), "concors-bots-"));
  const store = new WorkspaceStore(join(directory, "workspace.sqlite"));
  const registry = new ProviderRegistry(join(directory, "providers"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  const agents = new AgentManager(
    store,
    (event) => {
      queueMicrotask(() => {
        supervisor.observe(event);
        bots.observe(event);
      });
    },
    () => undefined,
    (cwd, handler, id) => {
      const provider = new TestAgentProvider(handler, id);
      provider.cwd = cwd;
      return provider;
    },
    registry,
  );
  const supervisor = new SupervisorManager(
    store,
    agents,
    registry,
    () => undefined,
    (command) => store.execute(command, { preserveSelection: true }).result,
  );
  const lists: Bot[][] = [];
  const bots = new BotManager(store, agents, registry, (list) => lists.push(list));
  agents.bots = bots;
  supervisor.bots = bots;
  const addProject = async (name: string) => {
    const projectId = randomUUID();
    const folder = join(directory, name);
    await mkdir(folder);
    store.execute({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: store.snapshot().epoch,
      operation: { kind: "project.add", projectId, name, directory: folder },
    });
    return { projectId, folder };
  };
  const home = await addProject("Marketing");
  const site = await addProject("Concors site");
  cleanups.push(async () => {
    supervisor.close();
    await agents.close();
    registry.close();
    store.close();
    await rm(directory, { recursive: true, force: true });
  });
  const request = (operation: AgentOperation) =>
    agents.request({ type: "agent.request", requestId: randomUUID(), operation });
  const bot = async (operation: BotOperation) => {
    const result = await bots.request({ type: "bot.request", requestId: randomUUID(), operation });
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome;
  };
  const create = async (name = "Search Guy", job = "Grow search traffic for concors.dev.") => {
    const { bot: made } = await bot({
      kind: "create",
      name,
      job,
      template: "seo-writer",
      projectId: home.projectId,
      provider: "codex",
      model: null,
    });
    return made!;
  };
  return {
    directory,
    store,
    agents,
    home,
    site,
    lists,
    request,
    bot,
    create,
    get bots() {
      return bots;
    },
    control: (sessionId: string, operation: z.input<typeof SupervisorControlSchema>["operation"]) =>
      supervisor.control(sessionId, { operation }),
    worker: (projectId: string) =>
      agents.startScheduled(randomUUID(), projectId, "codex", null, "Pricing fix"),
  };
}

it("makes a bot: writes its job and memory files, starts its chat and sends what it owns", async () => {
  const f = await setup();
  const made = await f.create();
  expect(made).toMatchObject({
    name: "Search Guy",
    projectId: f.home.projectId,
    scope: [],
    instructionsPath: "bots/search-guy.md",
    memoryPath: "bots/search-guy.memory.md",
  });
  const job = await readFile(join(f.home.folder, "bots/search-guy.md"), "utf8");
  expect(job).toContain("# Search Guy");
  expect(job).toContain("Grow search traffic for concors.dev.");
  expect(await readFile(join(f.home.folder, "bots/search-guy.memory.md"), "utf8")).toContain(
    "Nothing learned yet",
  );
  const chat = f.store.agent(made.sessionId!);
  expect(chat).toMatchObject({ botId: made.id, projectId: f.home.projectId, name: "Search Guy" });
  await expect
    .poll(() => f.store.agentPrompts(chat.id).map((item) => item.text))
    .toEqual(["Grow search traffic for concors.dev."]);
  // A second bot of the same name in the same place gets its own files.
  const again = await f.create("Search Guy", "");
  expect(again.instructionsPath).toBe("bots/search-guy-2.md");
  expect(again.color).not.toBe(made.color);
});

it("saves the character picked in New bot with the bot", async () => {
  const f = await setup();
  const look = { color: "olive", texture: "fuzzy", face: "plate" } as const;
  const { bot: made } = await f.bot({
    kind: "create",
    name: "Growthooor",
    job: "",
    projectId: f.home.projectId,
    provider: "codex",
    model: null,
    look,
  });
  expect(made?.look).toEqual(look);
  expect(f.store.bots().find((item) => item.id === made?.id)?.look).toEqual(look);
  // Made without one (an older app), it has none, and the app picks one from its id.
  expect((await f.create()).look).toBeUndefined();
});

it("keeps an existing job file when a bot is made again", async () => {
  const f = await setup();
  await mkdir(join(f.home.folder, "bots"));
  await writeFile(join(f.home.folder, "bots/search-guy.md"), "# Kept\n");
  await f.create();
  expect(await readFile(join(f.home.folder, "bots/search-guy.md"), "utf8")).toBe("# Kept\n");
});

it("lists Supervisor as the bot that reaches every workspace", async () => {
  const f = await setup();
  expect(f.bots.list()).toEqual([]);
  f.store.ensureSupervisor();
  const made = await f.create();
  expect(f.bots.list().map((b) => [b.name, b.scope, !!b.supervisor])).toEqual([
    ["Supervisor", "all", true],
    ["Search Guy", [], false],
  ]);
  const supervisorId = f.bots.list()[0]!.id;
  await expect(
    f.bot({ kind: "update", botId: supervisorId, expectedRevision: 0, noise: "low" }),
  ).rejects.toThrow("built in");
  expect(made.supervisor).toBeUndefined();
});

it("limits concors_control to the bot's scope until the person allows more", async () => {
  const f = await setup();
  const made = await f.create();
  const worker = await f.worker(f.site.projectId);
  const id = made.sessionId!;
  expect(await f.control(id, { kind: "workspaces" })).toMatchObject({
    workspaces: [],
    outside: [
      { projectId: f.home.projectId, name: "Marketing" },
      { projectId: f.site.projectId, name: "Concors site" },
    ],
  });
  expect(await f.control(id, { kind: "sessions" })).toMatchObject({ sessions: [] });
  await expect(f.control(id, { kind: "read", sessionId: worker.id })).rejects.toThrow(
    "outside what this bot can reach",
  );
  await expect(
    f.control(id, { kind: "send", sessionId: worker.id, text: "Fix the pricing page" }),
  ).rejects.toThrow("outside what this bot can reach");
  await expect(
    f.control(id, { kind: "start", projectId: f.site.projectId, provider: "codex" }),
  ).rejects.toThrow("outside what this bot can reach");
  await expect(f.control(id, { kind: "layout", projectId: f.site.projectId })).rejects.toThrow(
    "outside what this bot can reach",
  );
  const snapshot = f.store.snapshot();
  await expect(
    f.control(id, {
      kind: "workspace",
      command: {
        type: "workspace.command",
        commandId: randomUUID(),
        epoch: snapshot.epoch,
        operation: {
          kind: "project.rename",
          projectId: f.site.projectId,
          expectedVersion: snapshot.projects.find((p) => p.id === f.site.projectId)!.version,
          name: "Renamed",
        },
      },
    }),
  ).rejects.toThrow("outside what this bot can reach");
  await expect(
    f.control(id, {
      kind: "workspace",
      command: {
        type: "workspace.command",
        commandId: randomUUID(),
        epoch: snapshot.epoch,
        operation: { kind: "project.add", projectId: randomUUID(), name: "X", directory: "/tmp" },
      },
    }),
  ).rejects.toThrow("Only Supervisor adds workspaces");

  // The bot asks; a card appears in its chat; only the person's answer sets the scope.
  const asked = (await f.control(id, {
    kind: "request-access",
    projectIds: [f.home.projectId, f.site.projectId],
    reason: "So I can read the site code and open fixes.",
  })) as { accessId: string };
  const pending = f.bots.botById(made.id)!;
  expect(pending.scope).toEqual([]);
  expect(pending.access?.projectIds).toEqual([f.home.projectId, f.site.projectId]);
  const card = f.store.agentItem(id, `bot-access:${made.id}:${asked.accessId}`);
  expect(card).toMatchObject({ kind: "system", title: "Access request" });
  expect(card?.text).toContain("see and steer Marketing and Concors site");
  await f.bot({ kind: "access", botId: made.id, accessId: asked.accessId, decision: "allow" });
  expect(f.bots.botById(made.id)!.scope).toEqual([f.home.projectId, f.site.projectId]);
  expect(f.store.agentItem(id, `bot-access:${made.id}:${asked.accessId}`)?.title).toBe(
    "Access allowed",
  );
  await expect(
    f.bot({ kind: "access", botId: made.id, accessId: asked.accessId, decision: "allow" }),
  ).rejects.toThrow("already answered");
  expect(await f.control(id, { kind: "read", sessionId: worker.id })).toMatchObject({
    sessionId: worker.id,
  });
  expect(
    ((await f.control(id, { kind: "sessions" })) as { sessions: { id: string }[] }).sessions.map(
      (s) => s.id,
    ),
  ).toEqual([worker.id]);
});

it("lets the person narrow an access request or decline it", async () => {
  const f = await setup();
  const made = await f.create();
  const ask = async () =>
    (
      (await f.control(made.sessionId!, {
        kind: "request-access",
        projectIds: [f.home.projectId, f.site.projectId],
        reason: "Read code.",
      })) as { accessId: string }
    ).accessId;
  await f.bot({
    kind: "access",
    botId: made.id,
    accessId: await ask(),
    decision: "allow",
    projectIds: [f.home.projectId],
  });
  expect(f.bots.botById(made.id)!.scope).toEqual([f.home.projectId]);
  await f.bot({ kind: "access", botId: made.id, accessId: await ask(), decision: "decline" });
  expect(f.bots.botById(made.id)).toMatchObject({ scope: [f.home.projectId], access: null });
});

it("never lets a bot reach outside its chat's own powers", async () => {
  const f = await setup();
  const made = await f.create();
  await f.bot({
    kind: "update",
    botId: made.id,
    expectedRevision: f.bots.botById(made.id)!.revision,
    scope: [f.home.projectId],
  });
  // It cannot send work to itself, and its chat cannot be moved, forked or deleted as a chat.
  await expect(
    f.control(made.sessionId!, { kind: "send", sessionId: made.sessionId!, text: "Loop" }),
  ).rejects.toThrow();
  expect((await f.request({ kind: "delete", sessionId: made.sessionId! })).outcome).toMatchObject({
    status: "error",
    message: expect.stringContaining("belongs to a bot"),
  });
  // A chat that is not the bot's current one gets no bot powers.
  const ordinary = await f.worker(f.home.projectId);
  await expect(f.control(ordinary.id, { kind: "workspaces" })).rejects.toThrow();
});

it("caps how often bots can wake a bot, and records who started each run", async () => {
  const f = await setup();
  const searcher = await f.create();
  const helper = await f.create("Helper", "");
  await f.bot({
    kind: "update",
    botId: helper.id,
    expectedRevision: f.bots.botById(helper.id)!.revision,
    scope: [f.home.projectId],
  });
  for (let n = 0; n < BOT_WAKE_LIMIT; n++)
    await f.control(helper.sessionId!, {
      kind: "send",
      sessionId: searcher.sessionId!,
      text: `Check page ${n}`,
    });
  await expect(
    f.control(helper.sessionId!, {
      kind: "send",
      sessionId: searcher.sessionId!,
      text: "One more",
    }),
  ).rejects.toThrow(`woken by bots ${BOT_WAKE_LIMIT} times`);
  const runs = f.bots.botById(searcher.id)!.runs;
  expect(runs[0]).toMatchObject({ source: "bot", label: "Helper", blocked: true });
  expect(runs.filter((r) => r.source === "bot" && !r.blocked)).toHaveLength(BOT_WAKE_LIMIT);
  // The prompts it got say who sent them.
  await expect
    .poll(() =>
      f.store
        .agentPrompts(searcher.sessionId!)
        .map((item) => f.store.agentItem(searcher.sessionId!, item.id)?.startedBy?.label),
    )
    .toContain("Helper");
  expect(runs.some((r) => r.source === "you" && r.label === "You")).toBe(true);
});

it("wakes a bot that a person @-mentions, saying where", async () => {
  const f = await setup();
  const made = await f.create("Search Guy", "");
  const worker = await f.worker(f.site.projectId);
  const reference = JSON.stringify({ id: made.sessionId, kind: "Agent", label: "Search Guy" });
  await f.request({
    kind: "send",
    sessionId: worker.id,
    text: `@Search Guy check this page${SUPERVISOR_REFERENCES_MARKER}${reference}`,
  });
  await expect
    .poll(() => f.store.agentPrompts(made.sessionId!).map((item) => item.text))
    .toEqual([expect.stringContaining("> @Search Guy check this page")]);
  const prompt = f.store.agentPrompts(made.sessionId!)[0]!;
  expect(f.store.agentItem(made.sessionId!, prompt.id)?.startedBy).toEqual({
    kind: "mention",
    label: "Mentioned in Pricing fix",
  });
  expect(f.bots.botById(made.id)!.runs[0]).toMatchObject({
    source: "mention",
    fromSessionId: worker.id,
  });
});

it("wakes a bot only for its owner's words, never from a teammate's Only me chat", async () => {
  const f = await setup();
  const made = await f.create("Search Guy", "");
  const reference = JSON.stringify({ id: made.sessionId, kind: "Agent", label: "Search Guy" });
  const mention = (text: string) =>
    `@Search Guy ${text}${SUPERVISOR_REFERENCES_MARKER}${reference}`;
  const dashk = { id: "u-dashk", name: "Dashk" };
  // A teammate's private chat: its words never reach the owner's bot. (Sent here on the
  // machine's login so the test needs no account; the chat is still Dashk's Only me.)
  const hidden = await f.worker(f.site.projectId);
  f.store.saveAgent({ ...f.store.agent(hidden.id), onlyMe: true, createdBy: dashk });
  await f.request({ kind: "send", sessionId: hidden.id, text: mention("read my private notes") });
  // A teammate writing in a shared chat cannot message the owner's bot this way either.
  const shared = await f.worker(f.site.projectId);
  await f.agents.request(
    {
      type: "agent.request",
      requestId: randomUUID(),
      operation: { kind: "send", sessionId: shared.id, text: mention("run for me") },
    },
    "local",
    { person: dashk, owner: true },
  );
  await expect
    .poll(() => f.store.agentPrompts(shared.id).map((item) => item.by?.id))
    .toEqual(["u-dashk"]);
  // The owner's own Only me chat still wakes it.
  const mine = await f.worker(f.site.projectId);
  f.store.saveAgent({
    ...f.store.agent(mine.id),
    onlyMe: true,
    createdBy: { id: "u-tong", name: "Tong", owner: true },
  });
  await f.request({ kind: "send", sessionId: mine.id, text: mention("check this page") });
  await expect
    .poll(() => f.store.agentPrompts(made.sessionId!).map((item) => item.text))
    .toEqual([expect.stringContaining("> @Search Guy check this page")]);
  const prompts = JSON.stringify(f.store.agentPrompts(made.sessionId!));
  expect(prompts).not.toContain("private notes");
  expect(prompts).not.toContain("run for me");
  expect(f.bots.botById(made.id)!.runs.map((run) => run.fromSessionId)).toEqual([mine.id]);
});

it("labels schedule and webhook runs in a bot's chat", async () => {
  const f = await setup();
  const made = await f.create("Search Guy", "");
  f.bots.scheduleName = () => "Weekly check";
  const run = randomUUID();
  await f.agents.request(
    {
      type: "agent.request",
      requestId: run,
      operation: { kind: "send", sessionId: made.sessionId!, text: "Weekly run" },
    },
    "schedule",
  );
  await expect
    .poll(() => f.bots.botById(made.id)!.runs[0])
    .toMatchObject({ id: run, source: "schedule", label: "Schedule: Weekly check" });
});

it("forgets a deleted bot, leaving its chat and files as ordinary ones", async () => {
  const f = await setup();
  const made = await f.create();
  await f.bot({
    kind: "delete",
    botId: made.id,
    expectedRevision: f.bots.botById(made.id)!.revision,
  });
  expect(f.bots.list()).toEqual([]);
  await expect.poll(() => f.store.agent(made.sessionId!).botId).toBeUndefined();
  expect(await readFile(join(f.home.folder, "bots/search-guy.md"), "utf8")).toContain("Search");
  await expect(f.control(made.sessionId!, { kind: "workspaces" })).rejects.toThrow();
});

it("stores bots without changing the database format, so older daemons still open it", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-bots-format-"));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, "workspace.sqlite");
  // A database an older daemon wrote, before bots: format 4 and no bots table.
  const old = new DatabaseSync(path);
  old.exec("PRAGMA user_version = 4");
  old.close();
  const store = new WorkspaceStore(path);
  const now = new Date().toISOString();
  const bot: Bot = {
    id: randomUUID(),
    name: "Search Guy",
    color: "green",
    projectId: randomUUID(),
    provider: "codex",
    model: null,
    scope: [],
    noise: "low",
    instructionsPath: "bots/search-guy.md",
    memoryPath: "bots/search-guy.memory.md",
    sessionId: null,
    access: null,
    runs: [],
    revision: 0,
    createdAt: now,
    updatedAt: now,
  };
  store.saveBot(bot);
  store.close();
  const check = new DatabaseSync(path);
  expect(check.prepare("PRAGMA user_version").get()?.["user_version"]).toBe(4);
  check.close();
  const reopened = new WorkspaceStore(path);
  expect(reopened.bots()).toEqual([bot]);
  // A row a newer daemon wrote in a shape this one cannot read is skipped, not fatal.
  const raw = new DatabaseSync(path);
  raw.prepare("INSERT INTO bots (id, bot) VALUES (?, ?)").run(randomUUID(), '{"future":true}');
  raw.close();
  expect(reopened.bots()).toEqual([bot]);
  reopened.close();
});
