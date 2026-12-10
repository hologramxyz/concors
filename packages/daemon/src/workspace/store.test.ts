import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { AgentInfoSchema, type AgentItem, type WorkspaceCommand } from "@concors/protocol";
import { describe, expect, it, vi } from "vitest";
import { WorkspaceStore } from "./store.ts";

describe("workspace persistence", () => {
  it("keeps the original Supervisor's look and name through saving them again and a restart", () => {
    const look = {
      schemaVersion: 2,
      body: "bear",
      palette: "blue",
      material: "fur",
      face: "face-cheeky",
      accessories: [],
    };
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    let store = new WorkspaceStore(path);
    try {
      // Nothing is stored until the person saves: the client draws the default look and name.
      expect(store.snapshot().supervisorAppearance).toBeUndefined();
      expect(store.snapshot().supervisorName).toBeUndefined();
      const revision = store.snapshot().revision;
      expect(store.updateSupervisorLook(look, "Ada")).toEqual({ appearance: look, name: "Ada" });
      expect(store.snapshot().revision).toBe(revision + 1);
      // A look alone keeps the saved name.
      const changed = { ...look, palette: "sky", material: "glass" };
      store.updateSupervisorLook(changed);
      store.close();
      store = new WorkspaceStore(path);
      expect(store.snapshot().supervisorAppearance).toEqual(changed);
      expect(store.snapshot().supervisorName).toBe("Ada");
      expect(() => store.updateSupervisorLook({ ...look, body: "" })).toThrow();
      expect(() => store.updateSupervisorLook(look, " ")).toThrow();
      expect(store.snapshot().supervisorAppearance).toEqual(changed);
      expect(store.snapshot().supervisorName).toBe("Ada");
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("still loads a workspace whose Supervisor look it cannot read, without the look", () => {
    const look = {
      schemaVersion: 2,
      body: "bear",
      palette: "blue",
      material: "fur",
      face: "face-cheeky",
      accessories: [],
    };
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    let store = new WorkspaceStore(path);
    try {
      store.updateSupervisorLook(look, "Ada");
      const db = new DatabaseSync(path);
      const row = db.prepare("SELECT snapshot FROM workspace WHERE id = 1").get();
      const saved = JSON.parse(String(row?.["snapshot"]));
      saved.supervisorAppearance = { body: 7, state: "working" };
      db.prepare("UPDATE workspace SET snapshot = ? WHERE id = 1").run(JSON.stringify(saved));
      db.close();
      store.close();
      store = new WorkspaceStore(path);
      expect(store.snapshot().supervisorAppearance).toBeUndefined();
      expect(store.snapshot().supervisorName).toBe("Ada");
      store.updateSupervisorLook(look);
      expect(store.snapshot().supervisorAppearance).toEqual(look);
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("increments the current item revision regardless of the writer's stale item", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-agent-item-"));
    const path = join(directory, "workspace.sqlite");
    const first = new WorkspaceStore(path);
    const second = new WorkspaceStore(path);
    try {
      const item: AgentItem = {
        id: "item",
        sessionId: randomUUID(),
        turnId: "turn",
        kind: "assistant",
        title: "Codex",
        text: "draft",
        detail: "",
        status: "running",
        position: 0,
        revision: 7,
        createdAt: new Date().toISOString(),
      };
      const original = first.saveAgentItem(item);
      expect(original.revision).toBe(0);
      expect(original.position).toBeGreaterThan(0);
      expect(second.saveAgentItem({ ...original, text: "second" })).toEqual({
        ...original,
        text: "second",
        revision: 1,
      });
      const current = first.saveAgentItem({ ...original, text: "third" });
      expect(current).toEqual({ ...original, text: "third", revision: 2 });
      expect(second.agentItem(item.sessionId, item.id)).toEqual(current);
    } finally {
      second.close();
      first.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("persists machine identity, layout and command receipts across restart", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    let store = new WorkspaceStore(path);
    try {
      const original = store.snapshot();
      const command: WorkspaceCommand = {
        type: "workspace.command",
        commandId: randomUUID(),
        epoch: original.epoch,
        operation: {
          kind: "project.add",
          projectId: randomUUID(),
          name: "Concors",
          directory: "/concors",
        },
      };
      const accepted = store.execute(command);
      store.close();
      store = new WorkspaceStore(path);
      expect(store.snapshot()).toEqual(accepted.snapshot);
      expect(store.snapshot().machineId).toBe(original.machineId);
      const retry = store.execute(command);
      expect(retry.result).toEqual(accepted.result);
      expect(retry.changed).toBe(false);
      expect(retry.snapshot.revision).toBe(1);
      const collision = store.execute({
        ...command,
        operation: {
          ...command.operation,
          kind: "project.add",
          projectId: randomUUID(),
          name: "Other",
          directory: "/other",
        },
      });
      expect(collision.result.outcome).toMatchObject({
        status: "rejected",
        code: "INVALID_OPERATION",
      });
      expect(store.snapshot().projects).toHaveLength(1);
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps a bounded number of small receipts, however many commands are rejected", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    const store = new WorkspaceStore(path);
    const db = new DatabaseSync(path);
    try {
      const epoch = store.snapshot().epoch;
      // A receipt written before they held digests still answers its retry.
      const legacy: WorkspaceCommand = {
        type: "workspace.command",
        commandId: randomUUID(),
        epoch,
        operation: { kind: "project.add", projectId: randomUUID(), name: "Old", directory: "/old" },
      };
      const legacyResult = {
        type: "workspace.result",
        commandId: legacy.commandId,
        outcome: { status: "accepted", revision: 7 },
      };
      db.prepare("INSERT INTO commands (id, payload, result) VALUES (?, ?, ?)").run(
        legacy.commandId,
        JSON.stringify(legacy),
        JSON.stringify(legacyResult),
      );
      expect(store.execute(legacy).result).toEqual(legacyResult);
      // A store from before receipts were bounded: 1500 of them, each with a large command.
      // Seeded directly; executing that many is slow where every commit syncs to disk.
      const insert = db.prepare("INSERT INTO commands (id, payload, result) VALUES (?, ?, ?)");
      db.exec("BEGIN");
      for (let i = 0; i < 1500; i++) insert.run(randomUUID(), "x".repeat(4000), "{}");
      db.exec("COMMIT");
      let last: WorkspaceCommand | undefined;
      for (let i = 0; i < 3; i++) {
        last = {
          type: "workspace.command",
          commandId: randomUUID(),
          epoch: randomUUID(),
          operation: {
            kind: "project.add",
            projectId: randomUUID(),
            name: "x".repeat(200),
            directory: "/" + "y".repeat(4000),
          },
        };
        expect(store.execute(last).result.outcome.status).toBe("rejected");
      }
      expect(Number(db.prepare("SELECT COUNT(*) AS n FROM commands").get()?.["n"])).toBe(1000);
      // New receipts hold a digest, not the command.
      const newest = db.prepare("SELECT payload FROM commands ORDER BY rowid DESC LIMIT 3").all();
      expect(newest.every((row) => String(row["payload"]).startsWith("sha256:"))).toBe(true);
      // The newest still answer their retries, and a reused ID with another command is refused.
      expect(store.execute(last!).changed).toBe(false);
      expect(store.execute(last!).result.outcome).toMatchObject({ code: "CONFLICT" });
      expect(
        store.execute({
          ...last!,
          operation: { ...last!.operation, name: "other" },
        } as WorkspaceCommand).result.outcome,
      ).toMatchObject({ code: "INVALID_OPERATION" });
    } finally {
      db.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("indexes existing transcripts on reopen without changing pages or turn order", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    let store = new WorkspaceStore(path);
    const db = new DatabaseSync(path);
    try {
      db.exec("DROP INDEX IF EXISTS agent_conversation_index");
      const sessionId = randomUUID();
      const otherSessionId = randomUUID();
      const projectId = randomUUID();
      const now = new Date().toISOString();
      expect(
        store.execute({
          type: "workspace.command",
          commandId: randomUUID(),
          epoch: store.snapshot().epoch,
          operation: { kind: "project.add", projectId, name: "Chat Project", directory },
        }).result.outcome.status,
      ).toBe("accepted");
      store.createBackgroundAgent(
        AgentInfoSchema.parse({
          id: sessionId,
          projectId,
          provider: "codex",
          name: "Chat",
          directory,
          model: null,
          threadId: "thread",
          turnId: "target",
          status: "done",
          error: null,
          revision: 0,
          pending: [],
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
        }),
      );
      const items = store.transaction(() =>
        Array.from({ length: 90 }, (_, i) =>
          store.saveAgentItem({
            id: `item-${90 - i}`,
            sessionId: i === 45 ? otherSessionId : sessionId,
            turnId: i % 5 === 0 ? "target" : "other",
            position: 0,
            revision: 0,
            kind: "assistant",
            title: "",
            text: "A reply",
            detail: "",
            status: "completed",
            createdAt: now,
          }),
        ).filter((item) => item.sessionId === sessionId),
      );

      store.close();
      store = new WorkspaceStore(path);
      expect(
        db
          .prepare("SELECT sql FROM sqlite_schema WHERE type = 'index' AND name = ?")
          .get("agent_conversation_index")?.["sql"],
      ).toMatch(/\(session_id, position\)$/);
      expect(store.agentConversation(sessionId)).toMatchObject({
        items: items.slice(-80),
        hasMore: true,
        hasNewer: false,
      });
      expect(store.agentConversation(sessionId, items[85]!.position)).toMatchObject({
        items: items.slice(5, 85),
        hasMore: true,
        hasNewer: true,
      });
      expect(store.agentConversation(sessionId, undefined, items[0]!.position)).toMatchObject({
        items: items.slice(1, 81),
        hasMore: true,
        hasNewer: true,
      });
      expect(store.agentTurnItems(sessionId, "target")).toEqual(
        items.filter((item) => item.turnId === "target"),
      );
    } finally {
      db.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("makes room for new terminals by forgetting finished ones no pane shows", () => {
    const store = new WorkspaceStore();
    try {
      const epoch = store.snapshot().epoch,
        projectId = randomUUID(),
        tabId = randomUUID(),
        paneId = randomUUID();
      for (const operation of [
        { kind: "project.add", projectId, name: "Shells", directory: "/shells" },
        {
          kind: "tab.create",
          projectId,
          expectedVersion: 0,
          tabId,
          paneId,
          name: "Shell",
          profile: "shell",
        },
      ] as const)
        expect(
          store.execute({ type: "workspace.command", commandId: randomUUID(), epoch, operation })
            .result.outcome.status,
        ).toBe("accepted");
      let previous: string | null = null;
      // Far past the old lifetime limit of 256, one shell at a time in the same pane.
      for (let i = 0; i < 300; i++) {
        if (previous)
          store.saveTerminal({ ...store.terminal(previous), status: "exited", exitCode: 0 });
        const sessionId = randomUUID();
        store.reserveTerminal(
          {
            type: "terminal.request",
            requestId: randomUUID(),
            operation: {
              kind: "start",
              epoch,
              projectId,
              tabId,
              paneId,
              expectedVersion: 1,
              expectedSessionId: previous,
              cols: 80,
              rows: 24,
            },
          },
          {
            id: sessionId,
            projectId,
            profile: "shell",
            directory: "/shells",
            status: "running",
            exitCode: null,
            error: null,
            startedAt: new Date().toISOString(),
            cols: 80,
            rows: 24,
          },
        );
        previous = sessionId;
      }
      const kept = store.terminals();
      // 64 of history, the one the pane showed when the newest started, and the newest.
      expect(kept.length).toBe(66);
      // The one the pane shows, and the most recent history, stay.
      expect(kept.at(-1)?.id).toBe(previous);
      expect(kept.at(-1)?.status).toBe("running");
    } finally {
      store.close();
    }
  });

  it("rejects an old epoch without mutating state and remembers the rejection", () => {
    const store = new WorkspaceStore();
    try {
      const command: WorkspaceCommand = {
        type: "workspace.command",
        commandId: randomUUID(),
        epoch: randomUUID(),
        operation: {
          kind: "project.add",
          projectId: randomUUID(),
          name: "Wrong epoch",
          directory: "/wrong",
        },
      };
      const result = store.execute(command);
      expect(result.result.outcome).toMatchObject({ status: "rejected", code: "CONFLICT" });
      expect(store.snapshot().revision).toBe(0);
      expect(store.execute(command).result).toEqual(result.result);
    } finally {
      store.close();
    }
  });

  it("rolls back state when writing the command receipt fails", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    const store = new WorkspaceStore(path);
    const db = new DatabaseSync(path);
    try {
      db.exec(
        "CREATE TRIGGER fail_receipt BEFORE INSERT ON commands BEGIN SELECT RAISE(ABORT, 'disk failure simulation'); END",
      );
      expect(() =>
        store.execute({
          type: "workspace.command",
          commandId: randomUUID(),
          epoch: store.snapshot().epoch,
          operation: {
            kind: "project.add",
            projectId: randomUUID(),
            name: "Atomic",
            directory: "/atomic",
          },
        }),
      ).toThrow("disk failure simulation");
      expect(store.snapshot().revision).toBe(0);
      expect(store.snapshot().projects).toHaveLength(0);
    } finally {
      db.close();
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});

describe("moving chats between workspaces", () => {
  function setup() {
    const directory = mkdtempSync(join(tmpdir(), "concors-chat-move-"));
    const store = new WorkspaceStore(join(directory, "state.db"));
    const run = (operation: WorkspaceCommand["operation"]) =>
      store.execute({
        type: "workspace.command",
        commandId: randomUUID(),
        epoch: store.snapshot().epoch,
        operation,
      });
    const from = randomUUID();
    const to = randomUUID();
    run({ kind: "project.add", projectId: from, name: "From", directory: "/projects/from" });
    run({ kind: "project.add", projectId: to, name: "To", directory: "/projects/to" });
    const now = new Date().toISOString();
    const chat = (id: string, providerGroupId?: string) =>
      store.createBackgroundAgent(
        AgentInfoSchema.parse({
          id,
          projectId: from,
          ...(providerGroupId ? { providerGroupId } : {}),
          provider: "codex",
          name: "Chat",
          directory: "/projects/from",
          model: null,
          threadId: "thread",
          turnId: "turn",
          status: "done",
          error: null,
          revision: 0,
          pending: [],
          startedAt: now,
          updatedAt: now,
          turnStartedAt: null,
        }),
      );
    const moved: string[] = [];
    store.onAgentsMoved = (agents) => moved.push(...agents.map((agent) => agent.id));
    const cleanup = () => {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    };
    return { store, run, from, to, chat, moved, cleanup };
  }

  it("moves a closed chat with the conversations a provider switch set aside, nothing else", () => {
    const { store, to, chat, moved, cleanup } = setup();
    try {
      const group = randomUUID();
      const [a, b, other] = [randomUUID(), randomUUID(), randomUUID()] as [string, string, string];
      chat(a, group);
      chat(b, group);
      chat(other);
      const before = store.agent(a);
      store.moveClosedChat(a, to);
      expect(store.agent(a).projectId).toBe(to);
      expect(store.agent(b).projectId).toBe(to);
      expect(store.agent(other).projectId).not.toBe(to);
      expect(moved.sort()).toEqual([a, b].sort());
      // It runs where it began, and moving it is not activity.
      expect(store.agent(a).directory).toBe("/projects/from");
      expect(store.agent(a).updatedAt).toBe(before.updatedAt);
      expect(store.agent(a).revision).toBe(before.revision + 1);
    } finally {
      cleanup();
    }
  });

  const open = (store: WorkspaceStore, sessionId: string) =>
    store.openAgent({
      type: "agent.request",
      requestId: randomUUID(),
      operation: { kind: "open-session", sessionId },
    });

  it("refuses a workspace that is gone, and a chat a pane still shows", () => {
    const { store, to, chat, cleanup } = setup();
    try {
      const id = randomUUID();
      chat(id);
      expect(() => store.moveClosedChat(id, randomUUID())).toThrow("no longer available");
      open(store, id);
      expect(() => store.moveClosedChat(id, to)).toThrow("This chat is open");
      expect(store.agent(id).projectId).not.toBe(to);
    } finally {
      cleanup();
    }
  });

  it("moves an open chat's tab, tells clients, and lets its folder be read from there", () => {
    const { store, run, from, to, chat, moved, cleanup } = setup();
    try {
      const group = randomUUID();
      const [id, aside] = [randomUUID(), randomUUID()] as [string, string];
      chat(id, group);
      chat(aside, group);
      open(store, id);
      const project = store.snapshot().projects.find((item) => item.id === from);
      const tab = project?.tabs[0];
      if (!project || !tab) throw new Error("Tab missing");
      const { result } = run({
        kind: "tab.transfer",
        projectId: from,
        expectedVersion: project.version,
        tabId: tab.id,
        targetProjectId: to,
      });
      expect(result.outcome.status).toBe("accepted");
      expect(store.agent(id).projectId).toBe(to);
      expect(store.agent(aside).projectId).toBe(to);
      // Files the chat links to stay readable from the workspace it is listed under now.
      expect(store.fileDirectory(to, "/projects/from")).toBe("/projects/from");
      return vi.waitFor(() => expect(moved.sort()).toEqual([id, aside].sort())).finally(cleanup);
    } catch (error) {
      cleanup();
      throw error;
    }
  });

  it("lists a chat dragged out of its tab under the workspace it lands in", () => {
    const { store, run, from, to, chat, moved, cleanup } = setup();
    try {
      const [id, other] = [randomUUID(), randomUUID()] as [string, string];
      chat(id);
      chat(other);
      open(store, id);
      const project = store.snapshot().projects.find((item) => item.id === from);
      const tab = project?.tabs[0];
      const pane = tab?.nodes.find((node) => node.kind === "pane");
      if (!project || !tab || !pane) throw new Error("Pane missing");
      const { result } = run({
        kind: "pane.transfer",
        projectId: from,
        expectedVersion: project.version,
        tabId: tab.id,
        paneId: pane.id,
        targetTabId: randomUUID(),
        targetProjectId: to,
        newTab: true,
        splitId: randomUUID(),
      });
      expect(result.outcome.status).toBe("accepted");
      expect(store.agent(id).projectId).toBe(to);
      expect(store.agent(other).projectId).toBe(from);
      expect(store.fileDirectory(to, "/projects/from")).toBe("/projects/from");
      return vi.waitFor(() => expect(moved).toEqual([id])).finally(cleanup);
    } catch (error) {
      cleanup();
      throw error;
    }
  });

  it("leaves everything as it was when the move is refused", () => {
    const { store, run, from, to, chat, moved, cleanup } = setup();
    try {
      const id = randomUUID();
      chat(id);
      open(store, id);
      const project = store.snapshot().projects.find((item) => item.id === from);
      const tab = project?.tabs[0];
      if (!project || !tab) throw new Error("Tab missing");
      const { result } = run({
        kind: "tab.transfer",
        projectId: from,
        expectedVersion: project.version - 1,
        tabId: tab.id,
        targetProjectId: to,
      });
      expect(result.outcome.status).toBe("rejected");
      expect(store.agent(id).projectId).toBe(from);
      expect(moved).toEqual([]);
    } finally {
      cleanup();
    }
  });
});

describe("bot shapes", () => {
  it("saves each bot's shape when it is made, and older bots keep the shape they showed", () => {
    const directory = mkdtempSync(join(tmpdir(), "concors-workspace-"));
    const path = join(directory, "workspace.sqlite");
    let store = new WorkspaceStore(path);
    try {
      const made = ["One", "Two", "Three"].map((name) => store.createBot(name));
      expect(made.map((bot) => bot.shape)).toEqual(["square", "triangle", "diamond"]);
      // A store saved before shapes were kept: its bots take the shape for their place.
      const db = new DatabaseSync(path);
      const row = db.prepare("SELECT snapshot FROM workspace WHERE id = 1").get();
      const saved = JSON.parse(String(row?.["snapshot"]));
      for (const bot of saved.bots) delete bot.shape;
      db.prepare("UPDATE workspace SET snapshot = ? WHERE id = 1").run(JSON.stringify(saved));
      db.close();
      store.close();
      store = new WorkspaceStore(path);
      expect(store.snapshot().bots?.map((bot) => bot.shape)).toEqual([
        "square",
        "triangle",
        "diamond",
      ]);
      // The next one carries on from the newest bot's shape.
      expect(store.createBot("Four").shape).toBe("hexagon");
    } finally {
      store.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
