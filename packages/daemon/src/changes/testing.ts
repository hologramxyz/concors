import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { AgentInfoSchema, type AgentInfo } from "@concors/protocol";
import type { ChangeTrackerHost } from "./tracker.ts";

/** Test fixtures: a small Git checkout, a session row, and sessions kept in memory. */
export function gitRepo(): string {
  const root = mkdtempSync(join(tmpdir(), "concors-changes-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
  git("init", "-q", "-b", "main");
  git("config", "user.email", "test@example.com");
  git("config", "user.name", "Test");
  writeFileSync(join(root, "app.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(root, "style.css"), "body {}\n");
  writeFileSync(join(root, ".gitignore"), "dist/\n");
  git("add", ".");
  git("commit", "-q", "-m", "First");
  return git("rev-parse", "--show-toplevel").toString().trim();
}

export function agent(directory: string, patch: Partial<AgentInfo> = {}): AgentInfo {
  const now = new Date().toISOString();
  return AgentInfoSchema.parse({
    id: randomUUID(),
    projectId: randomUUID(),
    provider: "codex",
    name: "Fix the header",
    directory,
    model: null,
    threadId: null,
    turnId: null,
    status: "idle",
    error: null,
    startedAt: now,
    turnStartedAt: null,
    updatedAt: now,
    revision: 0,
    pending: [],
    ...patch,
  });
}

/** Sessions in memory, standing in for the workspace store and the agent manager. */
export function host(agents: AgentInfo[], saved = new Map<string, unknown>()) {
  const byId = new Map(agents.map((info) => [info.id, info]));
  const value: ChangeTrackerHost & { byId: typeof byId; saved: typeof saved } = {
    byId,
    saved,
    agents: () => [...byId.values()],
    agent: (id) => byId.get(id) ?? null,
    shown: () => true,
    patch: (id, patch) => {
      const prior = byId.get(id);
      if (prior) byId.set(id, { ...prior, ...patch });
    },
    load: () => [...saved].map(([sessionId, record]) => ({ sessionId, record })),
    save: (id, record) => (record === null ? saved.delete(id) : saved.set(id, record)),
  };
  return value;
}
