import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  BOT_WAKE_LIMIT,
  type AgentOperation,
  type Bot,
  type BotOperation,
  type BotTagOperation,
  type ClientMessage,
  type SupervisorControlSchema,
} from "@concors/protocol";
import type { z } from "zod";
import { WorkspaceStore } from "../workspace/store.ts";
import { AgentManager } from "../agents/manager.ts";
import { ProviderRegistry } from "../agents/providers/registry.ts";
import { supportsLockdown, type AgentToolContext } from "../agents/providers/index.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { SupervisorManager } from "../supervisor/manager.ts";
import { authorize, type AccessWorld } from "../access/policy.ts";
import { decodeIdentity, encodeIdentity, type Identity } from "../access/identity.ts";
import { BotManager } from "./manager.ts";

/*
 * A bot tagged in a direct message: it answers in a chat of its own for that conversation, for
 * the person who tagged it, reaching only what both its scope and that person's access allow.
 */

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  vi.restoreAllMocks();
});

const OWNER: Identity = {
  person: { id: "u-tong", name: "Tong", owner: true },
  owner: true,
  grants: [],
  channel: "dm",
};
const guest = (grants: Identity["grants"]): Identity => ({
  person: { id: "u-dashk", name: "Dashk" },
  owner: false,
  grants,
  channel: "dm",
});

async function setup(options: { answersTags?: boolean } = {}) {
  const directory = await mkdtemp(join(tmpdir(), "concors-dm-bots-"));
  const store = new WorkspaceStore(join(directory, "workspace.sqlite"));
  const registry = new ProviderRegistry(join(directory, "providers"));
  vi.spyOn(registry, "installed").mockReturnValue(true);
  const tools = new Map<string, AgentToolContext>();
  const agents: AgentManager = new AgentManager(
    store,
    (event) => {
      queueMicrotask(() => {
        supervisor.observe(event);
        bots.observe(event);
      });
    },
    () => undefined,
    (cwd, handler, id, context) => {
      const provider = new TestAgentProvider(handler, id, context);
      provider.cwd = cwd;
      return provider;
    },
    registry,
    undefined,
    (info): AgentToolContext => {
      const bot: Bot | undefined = info.botId ? bots.botById(info.botId) : undefined;
      const context: AgentToolContext = bot
        ? {
            instructions: bots.instructions(bot, info.id),
            ...(info.dmThread ? { lockdown: true } : {}),
          }
        : {};
      tools.set(info.id, context);
      return context;
    },
  );
  const supervisor = new SupervisorManager(
    store,
    agents,
    registry,
    () => undefined,
    (command) => store.execute(command, { preserveSelection: true }).result,
  );
  const bots: BotManager = new BotManager(store, agents, registry, () => undefined, {
    dmDirectory: join(directory, "direct-messages"),
    answersTags: () => options.answersTags ?? true,
  });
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
  const bot = async (operation: BotOperation) => {
    const result = await bots.request({ type: "bot.request", requestId: randomUUID(), operation });
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome;
  };
  const { bot: made } = await bot({
    kind: "create",
    name: "Growthooor",
    job: "",
    projectId: home.projectId,
    provider: "codex",
    model: null,
  });
  await writeFile(
    join(home.folder, made!.instructionsPath),
    "# Growthooor\n\nOwn the launch plan.\n",
  );
  // Tong let it reach both workspaces.
  const scoped = (
    await bot({
      kind: "update",
      botId: made!.id,
      expectedRevision: made!.revision,
      scope: [home.projectId, site.projectId],
    })
  ).bot!;
  const pricing = await agents.startScheduled(
    randomUUID(),
    site.projectId,
    "codex",
    null,
    "Pricing fix",
  );
  const secret = await agents.startScheduled(
    randomUUID(),
    home.projectId,
    "codex",
    null,
    "Salary plan",
  );
  const tag = (identity: Identity, text: string, extra: Partial<BotTagOperation> = {}) =>
    bots.request(
      {
        type: "bot.request",
        requestId: randomUUID(),
        operation: {
          kind: "answer-tag",
          tagId: randomUUID(),
          botId: scoped.id,
          conversationId: "77777777-7777-4777-8777-777777777777",
          conversationName: "Launch crew",
          text,
          by: { kind: "person", name: identity.person.name },
          context: [{ author: "Tong", body: "Pricing goes live Thursday." }],
          members: [
            { kind: "person", name: "Tong" },
            { kind: "person", name: "Dashk" },
            { kind: "bot", name: "Growthooor" },
          ],
          ...extra,
        },
      },
      identity,
    );
  const answer = async (identity: Identity, text: string, extra: Partial<BotTagOperation> = {}) => {
    const result = await tag(identity, text, extra);
    if (result.outcome.status === "error") throw new Error(result.outcome.message);
    return result.outcome.answer!;
  };
  const thread = () => store.agents().find((a) => a.botId === scoped.id && a.dmThread)?.id ?? "";
  return {
    store,
    agents,
    bots,
    home,
    site,
    pricing,
    secret,
    bot,
    tools,
    get scoped(): Bot {
      return bots.botById(scoped.id)!;
    },
    tag,
    answer,
    thread,
    control: (sessionId: string, operation: z.input<typeof SupervisorControlSchema>["operation"]) =>
      supervisor.control(sessionId, { operation }),
    interrupt: async (sessionId: string) => {
      await expect.poll(() => store.agent(sessionId).turnId?.startsWith("turn-")).toBe(true);
      const result = await agents.request({
        type: "agent.request",
        requestId: randomUUID(),
        operation: {
          kind: "interrupt",
          sessionId,
          turnId: store.agent(sessionId).turnId!,
        } as AgentOperation,
      });
      expect(result.outcome.status).toBe("ok");
    },
  };
}

it("answers a tag in a chat of its own for the conversation, and posts its reply", async () => {
  const f = await setup();
  const main = f.scoped.sessionId;
  const answer = await f.answer(
    guest([{ p: f.site.projectId, r: "watch" }]),
    "@Growthooor status?",
  );
  expect(answer).toEqual({ status: "answered", text: "Hello from Codex" });
  const thread = f.store.agent(f.thread());
  expect(thread).toMatchObject({
    botId: f.scoped.id,
    dmThread: { conversationName: "Launch crew" },
    onlyMe: true,
    createdBy: { owner: true },
  });
  // Not the bot's own chat, and not in a workspace folder: an empty one of its own.
  expect(thread.id).not.toBe(main);
  expect(f.bots.list().find((b) => b.id === f.scoped.id)?.sessionId).toBe(main);
  expect(thread.directory).not.toBe(f.home.folder);
  expect(thread.directory).toContain("direct-messages");
  // Locked down: the harness gets no tools of its own.
  expect(f.tools.get(thread.id)).toMatchObject({ lockdown: true });
  // The run says who tagged it, and where.
  expect(f.scoped.runs[0]).toMatchObject({
    source: "mention",
    label: "Tagged by Dashk in Launch crew",
  });
  // The prompt carries the conversation; a second tag there uses the same chat.
  const prompts = f.store.agentPrompts(thread.id).map((item) => item.text);
  expect(prompts[0]).toContain('Dashk tagged you in the direct message "Launch crew"');
  expect(prompts[0]).toContain("Pricing goes live Thursday.");
  await f.answer(guest([{ p: f.site.projectId, r: "watch" }]), "And the post?");
  expect(f.store.agents().filter((a) => a.dmThread)).toHaveLength(1);
});

it("keeps one bot thread per person who tags it in a conversation", async () => {
  const f = await setup();
  const dashk = guest([{ p: f.site.projectId, r: "watch" }]);
  const simone: Identity = { ...dashk, person: { id: "u-simone", name: "Simone" } };
  const threads = () => f.store.agents().filter((a) => a.botId === f.scoped.id && a.dmThread);
  await f.answer(OWNER, "@Growthooor what changed in Marketing?");
  await f.answer(dashk, "@Growthooor and for us?");
  await f.answer(simone, "@Growthooor and me?");
  expect(threads()).toHaveLength(3);
  // Each person's tags run in their own chat, with only their own prompts in it.
  const promptsOf = (name: string) =>
    threads()
      .map((thread) => f.store.agentPrompts(thread.id).map((item) => item.text))
      .filter((prompts) => prompts.some((text) => text.startsWith(`${name} tagged you`)));
  for (const name of ["Tong", "Dashk", "Simone"]) {
    const [prompts, ...others] = promptsOf(name);
    expect(others, name).toHaveLength(0);
    expect(
      prompts?.every((text) => text.startsWith(`${name} tagged you`)),
      name,
    ).toBe(true);
  }
  expect(threads().map((thread) => thread.name)).toContain("Growthooor in Launch crew, for Dashk");
  // Their folders are apart too.
  expect(new Set(threads().map((thread) => thread.directory)).size).toBe(3);
  // The same person tagging again stays in their chat.
  await f.answer(dashk, "@Growthooor one more");
  expect(threads()).toHaveLength(3);
  expect(promptsOf("Dashk")).toHaveLength(1);
  expect(promptsOf("Dashk")[0]).toHaveLength(2);
});

it("never reaches past what the person who tagged may open", async () => {
  const f = await setup();
  const dashk = guest([{ p: f.site.projectId, r: "watch" }]);
  const pending = f.answer(dashk, "@Growthooor hold on, what is in the workspaces?");
  await expect.poll(() => f.thread()).not.toBe("");
  const thread = f.thread();
  await expect.poll(() => f.bots.actingFor(thread)?.person.id).toBe("u-dashk");
  // Its scope has both workspaces; Dashk may open only Concors site.
  const workspaces = (await f.control(thread, { kind: "workspaces" })) as {
    workspaces: { name: string }[];
  };
  expect(workspaces.workspaces.map((w) => w.name)).toEqual(["Concors site"]);
  expect(JSON.stringify(workspaces)).not.toContain("Marketing");
  const sessions = (await f.control(thread, { kind: "sessions" })) as {
    sessions: { name: string }[];
  };
  expect(sessions.sessions.map((s) => s.name)).toEqual(["Pricing fix"]);
  await expect(f.control(thread, { kind: "read", sessionId: f.secret.id })).rejects.toThrow(
    "cannot open that here",
  );
  await expect(
    f.control(thread, { kind: "sessions", projectId: f.home.projectId }),
  ).rejects.toThrow("outside what this bot can reach");
  // Watch is not Steer: the bot cannot make the chat act for Dashk.
  await expect(
    f.control(thread, { kind: "send", sessionId: f.pricing.id, text: "ship it" }),
  ).rejects.toThrow("cannot open that here");
  await expect(
    f.control(thread, { kind: "start", projectId: f.site.projectId, provider: "codex" }),
  ).rejects.toThrow("cannot open that here");
  // Nothing that would name what Dashk cannot see, nor ask for more.
  await expect(f.control(thread, { kind: "scope" })).rejects.toThrow("direct message");
  await expect(
    f.control(thread, { kind: "request-access", projectIds: [f.home.projectId], reason: "x" }),
  ).rejects.toThrow("direct message");
  // Its instructions name only Concors site, and leave out its job, which lives in Marketing.
  const instructions = f.bots.instructions(f.scoped, thread);
  expect(instructions).toContain("Concors site");
  expect(instructions).not.toContain("Marketing");
  expect(instructions).not.toContain("Own the launch plan");
  // Other chats of the bot never reach into it.
  await expect(f.control(f.scoped.sessionId!, { kind: "read", sessionId: thread })).rejects.toThrow(
    "belongs to a direct message",
  );
  await f.interrupt(thread);
  await pending;
  // Between tags, it reaches nothing at all.
  expect(f.bots.actingFor(thread)).toBeNull();
  expect(await f.control(thread, { kind: "workspaces" })).toMatchObject({ workspaces: [] });
});

it("reaches what its owner may, within its scope, when its owner tags it", async () => {
  const f = await setup();
  const pending = f.answer(OWNER, "hold on");
  await expect.poll(() => f.bots.actingFor(f.thread())?.owner).toBe(true);
  const sessions = (await f.control(f.thread(), { kind: "sessions" })) as {
    sessions: { name: string }[];
  };
  // The bot's own chat too: its owner may open it.
  expect(sessions.sessions.map((s) => s.name).sort()).toEqual([
    "Growthooor",
    "Pricing fix",
    "Salary plan",
  ]);
  expect(f.bots.instructions(f.scoped, f.thread())).toContain("Own the launch plan");
  await f.interrupt(f.thread());
  await pending;
});

it("refuses anyone but its owner when only the owner may tag it, on the machine", async () => {
  const f = await setup();
  await f.bot({
    kind: "update",
    botId: f.scoped.id,
    expectedRevision: f.scoped.revision,
    onlyOwnerTags: true,
  });
  expect(f.scoped.onlyOwnerTags).toBe(true);
  // Even someone with Admin on every workspace.
  const admin = guest([
    { p: f.site.projectId, r: "admin" },
    { p: f.home.projectId, r: "admin" },
  ]);
  expect(await f.answer(admin, "@Growthooor hi")).toEqual({
    status: "refused",
    text: "Only the person who added me can tag me.",
  });
  expect(f.thread()).toBe("");
  expect(await f.answer(OWNER, "@Growthooor hi")).toMatchObject({ status: "answered" });
});

it("counts bots tagging it against the loop limit, and people not at all", async () => {
  const f = await setup();
  const dashk = guest([{ p: f.site.projectId, r: "watch" }]);
  for (let i = 0; i < BOT_WAKE_LIMIT; i++)
    expect(
      await f.answer(dashk, `round ${i}`, { by: { kind: "bot", name: "QA Engineer" } }),
    ).toMatchObject({ status: "answered" });
  expect(f.scoped.runs[0]).toMatchObject({ source: "bot", label: "QA Engineer in Launch crew" });
  const refused = await f.answer(dashk, "once more", { by: { kind: "bot", name: "QA Engineer" } });
  expect(refused).toMatchObject({ status: "refused" });
  expect(refused.text).toContain(`${BOT_WAKE_LIMIT} times in the last hour`);
  expect(f.scoped.runs[0]).toMatchObject({ source: "bot", blocked: true });
  // A person tagging it is not a bot waking it.
  expect(await f.answer(dashk, "and you?")).toMatchObject({ status: "answered" });
});

it("answers the same tag once, however often it is delivered", async () => {
  const f = await setup();
  const tagId = randomUUID();
  const first = await f.answer(OWNER, "@Growthooor hi", { tagId });
  const again = await f.answer(OWNER, "@Growthooor hi", { tagId });
  expect(again).toEqual(first);
  expect(f.store.agentPrompts(f.thread())).toHaveLength(1);
});

it("refuses whatever its harness asks about at once: nobody approves for a bot", async () => {
  const f = await setup();
  const dashk = guest([{ p: f.site.projectId, r: "steer" }]);
  // The stand-in harness asks to run a command when told to approve one.
  await f.answer(dashk, "@Growthooor please approve the deploy");
  const thread = f.store.agent(f.thread());
  expect(thread.pending).toEqual([]);
  expect(thread.status).not.toBe("needs_input");
  const items = f.store.agentTurnItems(thread.id, thread.turnId!);
  const command = items.find((item) => item.kind === "tool");
  expect(JSON.stringify(command)).toContain("decline");
  // The same for a question.
  await f.answer(dashk, "@Growthooor one question for you");
  expect(f.store.agent(f.thread()).pending).toEqual([]);
});

it("refuses tags for a harness that cannot run without its own tools", async () => {
  const f = await setup({ answersTags: false });
  const answer = await f.answer(OWNER, "@Growthooor hi");
  expect(answer.status).toBe("failed");
  expect(answer.text).toContain("Claude Code, Codex and OpenCode bots can");
  expect(f.thread()).toBe("");
  expect(supportsLockdown({ engine: "claude" })).toBe(true);
  expect(supportsLockdown({ engine: "codex" })).toBe(true);
  expect(supportsLockdown({ engine: "opencode" })).toBe(true);
  expect(supportsLockdown({ engine: "pi" })).toBe(false);
  expect(supportsLockdown({ engine: "acp" })).toBe(false);
});

it("lets only the gateway's direct message connection ask a bot to answer, and nothing more", async () => {
  const f = await setup();
  const world: AccessWorld = {
    snapshot: () => f.store.snapshot(),
    agent: (id) => f.store.agents().find((a) => a.id === id),
    terminalProject: () => undefined,
  };
  const ask: ClientMessage = {
    type: "bot.request",
    requestId: randomUUID(),
    operation: {
      kind: "answer-tag",
      tagId: randomUUID(),
      botId: f.scoped.id,
      conversationId: randomUUID(),
      conversationName: "x",
      text: "hi",
      by: { kind: "person", name: "Tong" },
      context: [],
      members: [],
    },
  };
  expect(authorize(OWNER, ask, world).allow).toBe(true);
  // The owner's own devices, and anyone else, cannot pose as a direct message.
  const { channel: _channel, ...device } = OWNER;
  expect(authorize(device, ask, world).allow).toBe(false);
  // A direct message connection cannot do anything else, not even read a chat.
  const read: ClientMessage = {
    type: "agent.request",
    requestId: randomUUID(),
    operation: { kind: "read", sessionId: f.pricing.id },
  };
  expect(authorize(OWNER, read, world).allow).toBe(false);
  expect(authorize(device, read, world).allow).toBe(true);
  // And the bots refuse it from anything but that connection.
  const direct = await f.bots.request(ask as Parameters<BotManager["request"]>[0], device);
  expect(direct.outcome).toMatchObject({ status: "error" });
  // The channel survives the header the gateway writes.
  expect(decodeIdentity(encodeIdentity(OWNER))).toEqual(OWNER);
});
