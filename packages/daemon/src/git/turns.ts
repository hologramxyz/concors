import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentInfo } from "@concors/protocol";
import { childRepositories, workTreeRoot } from "../projects/repositories.ts";
import { snapshotWorkTree, type ObjectStore, type Snapshot } from "./snapshot.ts";

/**
 * How each chat's repositories were when its latest turn began, so "last turn" can be compared
 * with now. Taken from Git, not from what the chat reported, so edits made by a command count.
 * Chats sharing a folder share its files: a turn's changes include what others did meanwhile.
 *
 * Trees are kept in a folder of the daemon's own, never in the repository. Only the latest turn
 * of a chat is remembered, and a chat that is gone is forgotten.
 */
interface Turn {
  /** `turnStartedAt` of the turn this was taken for. */
  readonly at: string;
  readonly repositories: Record<string, Snapshot>;
}

export class TurnSnapshots {
  readonly #directory: string;
  readonly #turns = new Map<string, Turn>();
  readonly #pending = new Map<string, Promise<void>>();
  readonly #snapshot: typeof snapshotWorkTree;

  constructor(directory: string, snapshot: typeof snapshotWorkTree = snapshotWorkTree) {
    this.#directory = directory;
    this.#snapshot = snapshot;
    try {
      const saved = JSON.parse(readFileSync(join(directory, "turns.json"), "utf8")) as Record<
        string,
        Turn
      >;
      for (const [id, turn] of Object.entries(saved))
        if (typeof turn?.at === "string" && turn.repositories) this.#turns.set(id, turn);
    } catch {
      // Nothing saved, or unreadable: every chat starts again from its next turn.
    }
    // Objects no turn refers to any more are only reclaimed when none is left.
    if (!this.#turns.size) rmSync(this.store.directory, { recursive: true, force: true });
  }

  /** Where turn trees live; a comparison reads from here as well as from the repository. */
  get store(): ObjectStore {
    return { directory: join(this.#directory, "objects") };
  }

  /** Called with every state a chat reports; a turn start it has not seen is recorded. */
  observe(agent: AgentInfo): void {
    const at = agent.turnStartedAt;
    if (!at || this.#turns.get(agent.id)?.at === at) return;
    // Recorded before the snapshot exists, so the same turn is not taken twice.
    this.#turns.set(agent.id, { at, repositories: {} });
    const previous = this.#pending.get(agent.id) ?? Promise.resolve();
    const next = previous
      .then(() => this.#record(agent.id, at, agent.directory))
      .catch(() => undefined)
      .finally(() => {
        if (this.#pending.get(agent.id) === next) this.#pending.delete(agent.id);
      });
    this.#pending.set(agent.id, next);
  }

  forget(sessionId: string): void {
    if (this.#turns.delete(sessionId)) this.#save();
  }

  /** Forgets every chat not among `sessionIds`: the chats that exist, each time the list changes. */
  keep(sessionIds: ReadonlySet<string>): void {
    let changed = false;
    for (const id of this.#turns.keys())
      if (!sessionIds.has(id)) changed = this.#turns.delete(id) || changed;
    if (changed) this.#save();
  }

  /** The chat's latest turn start in the repository at `top`, once any snapshot in flight lands. */
  async latest(sessionId: string, top: string): Promise<Snapshot | null> {
    await this.#pending.get(sessionId);
    return this.#turns.get(sessionId)?.repositories[top] ?? null;
  }

  async #record(sessionId: string, at: string, directory: string): Promise<void> {
    const top = await workTreeRoot(directory);
    const tops = top
      ? [top]
      : (
          await Promise.all(
            (await childRepositories(directory)).map((name) => workTreeRoot(join(directory, name))),
          )
        ).filter((found): found is string => !!found);
    const repositories: Record<string, Snapshot> = {};
    for (const repository of tops) {
      try {
        repositories[repository] = await this.#snapshot(repository, this.store);
      } catch {
        // One repository that cannot be read leaves only its own last turn unknown.
      }
    }
    if (this.#turns.get(sessionId)?.at !== at) return;
    this.#turns.set(sessionId, { at, repositories });
    this.#save();
  }

  #save(): void {
    try {
      mkdirSync(this.#directory, { recursive: true, mode: 0o700 });
      const file = join(this.#directory, "turns.json");
      writeFileSync(file + ".tmp", JSON.stringify(Object.fromEntries(this.#turns)), {
        mode: 0o600,
      });
      renameSync(file + ".tmp", file);
    } catch {
      // Without storage the turn is still known until the daemon restarts.
    }
  }
}
