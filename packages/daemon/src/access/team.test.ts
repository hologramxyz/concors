import { createHash, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DaemonConnection, describeDaemonEndpoint } from "@concors/daemon-client";
import {
  approversOf,
  type AccessGrant,
  type AgentOperation,
  type WorkspaceOperation,
} from "@concors/protocol";
import { afterEach, expect, it } from "vitest";
import { WebSocket } from "ws";

import { loadDaemonConfig } from "../config.ts";
import { createDaemonServer, type DaemonServer } from "../server.ts";
import { TestAccountBackend } from "../agents/testing/account.ts";
import { TestAgentProvider } from "../agents/testing/provider.ts";
import { encodeIdentity, IDENTITY_HEADER, type Identity } from "./identity.ts";

/*
 * Several people on one daemon, each on their own connection with the identity the gateway
 * would hand the session host: what each sees, what each may do, and whose login runs a turn.
 */

const SECRET = "host-secret";
let server: DaemonServer | undefined;
let directory = "";
const clients: DaemonConnection[] = [];
const created: { person: string | undefined }[] = [];
/** Each turn the harness was asked to start: on whose login, and whether secrets ask first. */
const turns: { person: string | undefined; secretGuard: boolean }[] = [];

afterEach(async () => {
  for (const client of clients.splice(0)) client.disconnect();
  await server?.close();
  server = undefined;
  if (directory) await rm(directory, { recursive: true, force: true });
  created.length = 0;
  turns.length = 0;
});

async function boot() {
  directory = await mkdtemp(join(tmpdir(), "concors-team-"));
  server = createDaemonServer(loadDaemonConfig({ port: 0, logLevel: "silent" }, {}), {
    workspacePath: join(directory, "state.db"),
    internalToken: SECRET,
    accountBackendFactory: (info) => new TestAccountBackend(info),
    agentProviderFactory: (cwd, handler, id, tools) => {
      const provider = new TestAgentProvider(handler, id, tools);
      provider.cwd = cwd;
      created.push({ person: tools?.person });
      const request = provider.request.bind(provider);
      provider.request = (method, params) => {
        if (method === "turn/start")
          turns.push({
            person: tools?.person,
            secretGuard: (params as { secretGuard?: unknown }).secretGuard === true,
          });
        return request(method, params);
      };
      return provider;
    },
  });
  return server.listen();
}

async function connect(url: string, identity?: Identity) {
  const connection = new DaemonConnection({
    endpoint: describeDaemonEndpoint(url),
    client: { kind: "test", name: "team", version: "0.0.0" },
    webSocketFactory: (socketUrl, protocols) =>
      new WebSocket(socketUrl, protocols, {
        headers: {
          authorization: `Bearer ${SECRET}`,
          ...(identity ? { [IDENTITY_HEADER]: encodeIdentity(identity) } : {}),
        },
      }) as never,
  });
  clients.push(connection);
  connection.subscribeWorkspace(() => undefined);
  await connection.connect();
  await expect.poll(() => connection.workspace).not.toBeNull();
  return connection;
}

const person = (id: string, name: string, grants: AccessGrant[]): Identity => ({
  person: { id, name },
  owner: false,
  grants,
});

async function setup() {
  const url = await boot();
  const owner = await connect(url, {
    person: { id: "u-tong", name: "Tong", owner: true },
    owner: true,
    grants: [],
  });
  const projectId = randomUUID();
  const command = (connection: DaemonConnection, operation: WorkspaceOperation) =>
    connection.executeWorkspace({
      type: "workspace.command",
      commandId: randomUUID(),
      epoch: connection.workspace!.epoch,
      operation,
    });
  await command(owner, { kind: "project.add", projectId, name: "Site", directory });
  const newChat = async (connection: DaemonConnection) => {
    const tabId = randomUUID(),
      paneId = randomUUID();
    const version = connection.workspace!.projects.find((p) => p.id === projectId)!.version;
    const tab = await command(connection, {
      kind: "tab.create",
      projectId,
      tabId,
      paneId,
      expectedVersion: version,
      name: "Chat",
      profile: "chat",
    });
    expect(tab.outcome.status).toBe("accepted");
    const result = await act(connection, {
      kind: "start",
      epoch: connection.workspace!.epoch,
      projectId,
      tabId,
      paneId,
      expectedVersion: version + 1,
    });
    expect(result.outcome.status).toBe("ok");
    const id = result.outcome.status === "ok" ? result.outcome.conversation.agent.id : "";
    await expect.poll(() => connection.agents.find((a) => a.id === id)?.status).toBe("idle");
    return { id, tabId };
  };
  const shared = await newChat(owner);
  const ownersPrivate = await newChat(owner);
  expect(
    (await act(owner, { kind: "privacy", sessionId: ownersPrivate.id, onlyMe: true })).outcome
      .status,
  ).toBe("ok");
  const dashk = await connect(url, person("u-dashk", "Dashk", [{ p: projectId, r: "watch" }]));
  const simone = await connect(url, person("u-simone", "Simone", [{ p: projectId, r: "steer" }]));
  return { url, owner, dashk, simone, projectId, shared, ownersPrivate, newChat, command };
}

const act = (connection: DaemonConnection, operation: AgentOperation) =>
  connection.requestAgent(operation, randomUUID());

/** What `personSignedIn` looks for: a sign-in made in the person's own Codex home here. */
async function signIn(personId: string) {
  const name = `person-${createHash("sha256").update(personId).digest("hex").slice(0, 32)}`;
  const home = join(directory, "accounts", "codex", name);
  await mkdir(home, { recursive: true });
  await writeFile(join(home, "auth.json"), "{}");
}

it("shows each person only what is shared with them, and never someone else's Only me chat", async () => {
  const { owner, dashk, simone, shared, ownersPrivate } = await setup();
  expect(owner.agents.map((a) => a.id).sort()).toEqual([shared.id, ownersPrivate.id].sort());
  expect(dashk.agents.map((a) => a.id)).toEqual([shared.id]);
  expect(simone.agents.map((a) => a.id)).toEqual([shared.id]);
  const tabs = dashk.workspace!.projects[0]!.tabs.map((tab) => tab.id);
  expect(tabs).toContain(shared.tabId);
  expect(tabs).not.toContain(ownersPrivate.tabId);
  expect(dashk.workspace!.supervisor).toBeUndefined();
  expect((await act(dashk, { kind: "read", sessionId: ownersPrivate.id })).outcome).toMatchObject({
    status: "error",
    message: "This is not shared with you.",
  });
  await expect
    .poll(() => dashk.access?.present.map((p) => p.name).sort())
    .toEqual(["Dashk", "Simone", "Tong"]);
  expect(dashk.access).toMatchObject({
    you: { id: "u-dashk", name: "Dashk" },
    owner: false,
    machineOwner: { id: "u-tong", name: "Tong", owner: true },
  });
  // Dashk hears who else is on the workspace he can see, so an approval can name who answers it.
  await expect
    .poll(() => dashk.access?.members?.map((member) => member.person.name).sort())
    .toEqual(["Dashk", "Simone"]);
  expect(
    approversOf(dashk.access, { id: shared.id, projectId: dashk.workspace!.projects[0]!.id }).map(
      (person) => person.name,
    ),
  ).toEqual(["Tong", "Simone"]);
});

it("lets a Watcher read but not send, approve, open a terminal or read secrets", async () => {
  const { dashk, shared, projectId } = await setup();
  expect((await act(dashk, { kind: "read", sessionId: shared.id })).outcome.status).toBe("ok");
  expect((await act(dashk, { kind: "send", sessionId: shared.id, text: "hi" })).outcome).toEqual({
    status: "error",
    message: "You can watch here. Ask for Steer to do that.",
  });
  expect(
    (
      await act(dashk, {
        kind: "respond",
        sessionId: shared.id,
        pendingId: randomUUID(),
        decision: "accept",
      })
    ).outcome.status,
  ).toBe("error");
  const terminal = await dashk.requestTerminal(
    {
      kind: "start",
      epoch: dashk.workspace!.epoch,
      projectId,
      tabId: shared.tabId,
      paneId: randomUUID(),
      expectedVersion: 0,
      expectedSessionId: null,
      cols: 80,
      rows: 24,
    },
    randomUUID(),
  );
  expect(terminal.outcome).toMatchObject({ status: "error" });
  await writeFile(join(directory, ".env"), "SECRET=1");
  const file = await dashk.requestFile(
    {
      kind: "read",
      projectId,
      epoch: dashk.workspace!.epoch,
      path: ".env",
    },
    randomUUID(),
  );
  expect(file.outcome).toMatchObject({ status: "error" });
});

it("answers a teammate's request for the owner's things with a refusal, not silence", async () => {
  const { dashk } = await setup();
  const refused = { status: "error", message: "Only the owner of this machine can do that." };
  const started = Date.now();
  expect((await dashk.requestResource({ kind: "processes" }, randomUUID())).outcome).toEqual(
    refused,
  );
  expect((await dashk.requestSupervisor({ kind: "status" }, randomUUID())).outcome).toEqual(
    refused,
  );
  expect((await dashk.requestSchedule({ kind: "list" }, randomUUID())).outcome).toEqual(refused);
  expect((await dashk.requestTrigger({ kind: "list" }, randomUUID())).outcome).toEqual(refused);
  // Well inside any request's time limit.
  expect(Date.now() - started).toBeLessThan(5_000);
});

it("runs a teammate's prompt on their own login, and asks them to connect one first", async () => {
  const { simone, shared } = await setup();
  const refused = await act(simone, { kind: "send", sessionId: shared.id, text: "hello" });
  expect(refused.outcome).toMatchObject({ status: "error" });
  expect(refused.outcome.status === "error" && refused.outcome.message).toMatch(
    /^Connect your ChatGPT account on this machine/,
  );
  await signIn("u-simone");
  expect(
    (await act(simone, { kind: "send", sessionId: shared.id, text: "hello" })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => simone.agents[0]?.status).toBe("done");
  // The owner's runtime was closed; the turn ran on Simone's own credential home.
  expect(created.at(-1)).toEqual({ person: "u-simone" });
  expect(simone.agents[0]?.runAs).toEqual({ id: "u-simone", name: "Simone" });
  const history = await act(simone, { kind: "read", sessionId: shared.id });
  const prompt =
    history.outcome.status === "ok"
      ? history.outcome.conversation.items.find((item) => item.kind === "user")
      : undefined;
  expect(prompt?.by).toEqual({ id: "u-simone", name: "Simone" });
});

it("settles an approval once: the first answer wins and the second hears who answered", async () => {
  const { owner, simone, shared } = await setup();
  await signIn("u-simone");
  expect(
    (await act(simone, { kind: "send", sessionId: shared.id, text: "primitive-plan" })).outcome
      .status,
  ).toBe("ok");
  await expect.poll(() => owner.agents.find((a) => a.id === shared.id)?.pending.length).toBe(1);
  const pendingId = owner.agents.find((a) => a.id === shared.id)!.pending[0]!.id;
  const answer = {
    kind: "respond",
    sessionId: shared.id,
    pendingId,
    decision: "accept",
    actionId: "implement",
  } as const;
  const [first, second] = await Promise.all([act(simone, answer), act(owner, answer)]);
  const outcomes = [first.outcome, second.outcome];
  expect(outcomes.filter((outcome) => outcome.status === "ok")).toHaveLength(1);
  expect(outcomes.find((outcome) => outcome.status === "error")).toEqual({
    status: "error",
    message: "Already allowed by Simone.",
  });
  const history = await act(owner, { kind: "read", sessionId: shared.id });
  const response =
    history.outcome.status === "ok"
      ? history.outcome.conversation.items.find((item) => item.id === `response:${pendingId}`)
      : undefined;
  expect(response?.by).toEqual({ id: "u-simone", name: "Simone" });
});

it("needs an Admin to allow a command; Steer still approves ordinary steps", async () => {
  const { url, owner, simone, shared, projectId } = await setup();
  const ana = await connect(url, person("u-ana", "Ana", [{ p: projectId, r: "admin" }]));
  await signIn("u-simone");
  await signIn("u-ana");
  expect(
    (await act(simone, { kind: "send", sessionId: shared.id, text: "approve command" })).outcome
      .status,
  ).toBe("ok");
  await expect.poll(() => simone.agents.find((a) => a.id === shared.id)?.pending.length).toBe(1);
  const pending = simone.agents.find((a) => a.id === shared.id)!.pending[0]!;
  expect(pending.adminOnly).toBe("command");
  // Only the owner and Admins are named; Simone's answer is refused in plain words.
  await expect
    .poll(() =>
      approversOf(simone.access, { id: shared.id, projectId }, pending).map((p) => p.name),
    )
    .toEqual(["Tong", "Ana"]);
  const answer = {
    kind: "respond",
    sessionId: shared.id,
    pendingId: pending.id,
    decision: "accept",
  } as const;
  expect((await act(simone, answer)).outcome).toEqual({
    status: "error",
    message: "Only an Admin can allow commands in this chat.",
  });
  expect(owner.agents.find((a) => a.id === shared.id)?.pending).toHaveLength(1);
  expect((await act(ana, answer)).outcome.status).toBe("ok");
  await expect.poll(() => owner.agents.find((a) => a.id === shared.id)?.status).toBe("done");
  // Simone's turn asked the harness to ask before secrets; Ana's and Tong's turns did not.
  expect(
    (await act(ana, { kind: "send", sessionId: shared.id, text: "hello" })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => owner.agents.find((a) => a.id === shared.id)?.status).toBe("done");
  expect(
    (await act(owner, { kind: "send", sessionId: shared.id, text: "hello" })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => turns.length).toBe(3);
  expect(turns).toEqual([
    { person: "u-simone", secretGuard: true },
    { person: "u-ana", secretGuard: false },
    { person: undefined, secretGuard: false },
  ]);
});

it("hides a teammate's Only me chat from the owner and the rest of the team", async () => {
  const { owner, dashk, simone, newChat } = await setup();
  await signIn("u-simone");
  const mine = await newChat(simone);
  expect(simone.agents.find((a) => a.id === mine.id)?.createdBy).toEqual({
    id: "u-simone",
    name: "Simone",
  });
  await expect.poll(() => owner.agents.some((a) => a.id === mine.id)).toBe(true);
  // Only its creator can hide it.
  expect(
    (await act(owner, { kind: "privacy", sessionId: mine.id, onlyMe: true })).outcome.status,
  ).toBe("error");
  expect(
    (await act(simone, { kind: "privacy", sessionId: mine.id, onlyMe: true })).outcome.status,
  ).toBe("ok");
  await expect.poll(() => owner.agents.some((a) => a.id === mine.id)).toBe(false);
  await expect.poll(() => dashk.agents.some((a) => a.id === mine.id)).toBe(false);
  expect(simone.agents.some((a) => a.id === mine.id)).toBe(true);
  expect(owner.workspace!.projects[0]!.tabs.some((tab) => tab.id === mine.tabId)).toBe(false);
});

it("keeps a teammate's selection their own", async () => {
  const { owner, dashk, command, projectId, shared } = await setup();
  const ownerSelection = owner.workspace!.selection;
  const result = await command(dashk, { kind: "selection.set", projectId, tabId: shared.tabId });
  expect(result.outcome.status).toBe("accepted");
  await expect.poll(() => dashk.workspace!.selection).toEqual({ projectId, tabId: shared.tabId });
  expect(owner.workspace!.selection).toEqual(ownerSelection);
});

it("refuses a connection whose identity cannot be read", async () => {
  const url = await boot();
  const closed = await new Promise<number>((resolve) => {
    const socket = new WebSocket(url.replace("http", "ws") + "/ws", {
      headers: { authorization: `Bearer ${SECRET}`, [IDENTITY_HEADER]: "not-an-identity" },
    });
    socket.on("close", (code) => resolve(code));
  });
  expect(closed).toBe(1008);
});

it("lets one person edit a page at a time, and Watch none at all", async () => {
  const { url, owner, dashk, simone, projectId, shared } = await setup();
  await writeFile(join(directory, "plan.md"), "# Plan\n");
  const epoch = owner.workspace!.epoch;
  const file = (connection: DaemonConnection, operation: object) =>
    connection.requestFile(
      { projectId, epoch, path: "plan.md", ...operation } as never,
      randomUUID(),
    );
  const read = async (connection: DaemonConnection) => {
    const result = await file(connection, { kind: "read" });
    if (result.outcome.status !== "read") throw new Error("Could not read");
    return result.outcome.file;
  };
  const write = async (connection: DaemonConnection, content: string) =>
    (
      await file(connection, {
        kind: "write",
        content,
        expectedRevision: (await read(connection)).revision,
      })
    ).outcome;

  // Watch can read the page but neither claim nor save it, whatever the app shows.
  expect((await file(dashk, { kind: "editing", editing: true })).outcome.status).toBe("error");
  expect((await write(dashk, "# Dashk was here\n")).status).toBe("error");

  // Simone (Steer) starts editing; everyone hears who.
  expect((await file(simone, { kind: "editing", editing: true })).outcome).toEqual({
    status: "editing",
    editing: true,
  });
  for (const connection of [owner, dashk])
    await expect
      .poll(() => connection.fileActivity?.editing.map((editor) => editor.person.name))
      .toEqual(["Simone"]);
  // Nobody else may save it or claim it meanwhile, the machine's owner included.
  expect(await write(owner, "# Tong's plan\n")).toMatchObject({
    status: "conflict",
    message: expect.stringContaining("Simone is editing this page"),
  });
  expect((await file(owner, { kind: "editing", editing: true })).outcome.status).toBe("conflict");
  expect((await write(simone, "# Simone's plan\n")).status).toBe("written");

  // Her connection closing frees it.
  simone.disconnect();
  await expect.poll(() => owner.fileActivity?.editing).toEqual([]);
  expect((await write(owner, "# Tong's plan\n")).status).toBe("written");

  // An agent's edit tool records its chat as where the page came from, for those who may see it.
  await act(owner, {
    kind: "send",
    sessionId: shared.id,
    text: "write-page plan.md :: # From the agent",
  });
  await expect
    .poll(() => owner.fileActivity?.origins.find((origin) => origin.path === "plan.md")?.sessionId)
    .toBe(shared.id);
  await expect
    .poll(() => dashk.fileActivity?.origins.find((origin) => origin.path === "plan.md")?.sessionId)
    .toBe(shared.id);
  // Someone who can only open another workspace learns nothing of it.
  const elsewhere = await connect(url, person("u-pier", "Pier", [{ p: randomUUID(), r: "admin" }]));
  await expect.poll(() => elsewhere.fileActivity).not.toBeNull();
  expect(elsewhere.fileActivity?.origins).toEqual([]);
});
