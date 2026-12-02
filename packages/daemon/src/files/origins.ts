import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  ArtifactOriginSchema,
  MAX_ARTIFACT_ORIGINS,
  MAX_SENT_ARTIFACT_ORIGINS,
  normalizeWorkspacePath,
  type ArtifactOrigin,
} from "@concors/protocol";

/*
 * Which chat last wrote each file, through its own edit tools (docs/artifacts.md). Kept beside the
 * workspace, across restarts, so an artifact can say "From <chat>" and a chat can show what it
 * made. Only tool edits count: a person's save, or a command the chat ran, leaves a file's origin
 * as it was. Nothing here grants anything; clients receive only origins of files they may read
 * from chats they may see (access/policy.ts).
 */

const FileSchema = z.array(ArtifactOriginSchema).max(MAX_ARTIFACT_ORIGINS);
const SAVE_DELAY_MS = 1_000;

export class ArtifactOrigins {
  readonly #path: string | null;
  /** Oldest first; insertion order is the age. */
  readonly #origins = new Map<string, ArtifactOrigin>();
  #saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(path: string | null) {
    this.#path = path;
    if (!path) return;
    try {
      const saved = FileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));
      if (saved.success) for (const origin of saved.data) this.#origins.set(key(origin), origin);
    } catch {
      // Nothing saved yet, or unreadable: artifacts simply show no chat until written again.
    }
  }

  /** A chat's edit tools wrote these files (paths from the workspace folder). */
  record(sessionId: string, projectId: string, paths: readonly string[], at = new Date()): void {
    if (!paths.length) return;
    for (const raw of new Set(paths.map(normalizeWorkspacePath))) {
      const origin = { projectId, path: raw, sessionId, at: at.toISOString() };
      this.#origins.delete(key(origin));
      this.#origins.set(key(origin), origin);
    }
    while (this.#origins.size > MAX_ARTIFACT_ORIGINS) {
      const oldest = this.#origins.keys().next().value;
      if (oldest === undefined) break;
      this.#origins.delete(oldest);
    }
    this.#scheduleSave();
  }

  /** Newest first, as many as a client is sent. */
  list(): ArtifactOrigin[] {
    return [...this.#origins.values()].reverse().slice(0, MAX_SENT_ARTIFACT_ORIGINS);
  }

  /** Writes now; for shutdown. */
  flush(): void {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = undefined;
    if (!this.#path) return;
    try {
      mkdirSync(dirname(this.#path), { recursive: true, mode: 0o700 });
      const temp = `${this.#path}.${randomUUID()}.tmp`;
      writeFileSync(temp, JSON.stringify([...this.#origins.values()]), { mode: 0o600 });
      renameSync(temp, this.#path);
    } catch {
      // A full disk loses only which chat wrote what, which the next edit records again.
    }
  }

  #scheduleSave(): void {
    if (!this.#path || this.#saveTimer) return;
    this.#saveTimer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    this.#saveTimer.unref();
  }
}

function key(origin: Pick<ArtifactOrigin, "projectId" | "path">): string {
  return `${origin.projectId}\0${origin.path}`;
}
