import { randomUUID } from "node:crypto";
import { lstat, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import { z } from "zod";
import {
  MAX_FILE_OVERLAPS,
  MAX_SESSION_CHANGE_FILES,
  type AgentInfo,
  type ChangePullRequest,
  type FileOverlap,
  type SessionChangesSummary,
} from "@concors/protocol";
import { workTreeRoot } from "../projects/repositories.ts";
import {
  changesSincePublication,
  checkoutStatus,
  fingerprint,
  lineCounts,
  runGit,
  type GitRun,
  type GitStatus,
} from "./git.ts";

/**
 * Which files each agent session changed in its workspace's Git checkout, and have not been
 * committed since.
 *
 * Sessions share one folder, so Git alone cannot say whose a change is. Two sources say it:
 *
 * - The agent's own file-edit tools (Codex's file changes, Claude Code's Write/Edit, OpenCode's
 *   edits), which name each file as it is written.
 * - Git, at the end of each turn: a file that became changed during the turn (or changed again),
 *   and that no other session owns, was changed by this session's commands. When another session
 *   in the same checkout worked at the same time, nobody can tell whose command it was, so such
 *   files are not credited to either; their tool edits still are.
 *
 * Git then keeps every list honest: a file that is no longer changed (committed, reverted, or
 * ignored) leaves the lists, and available line counts are against the last commit. Folders
 * outside a Git checkout are not tracked. Lists are saved with the session and survive restarts.
 *
 * When a session changes a file another active session also has uncommitted changes to, both get
 * a same-file warning (`fileOverlaps`); "Wait for it" holds this session's queue until the other's
 * turn ends.
 */
export interface TrackedFile {
  path: string;
  status: GitStatus;
  added: number;
  removed: number;
  lineCountsUnavailable?: boolean | undefined;
  changedAt: string;
  /** The pull request this change was sent in; a newer edit is not in it, so it clears this. */
  pullRequest?: ChangePullRequest | undefined;
}
const RecordSchema = z.object({
  root: z.string(),
  files: z.array(
    z.object({
      path: z.string(),
      status: z.enum(["modified", "added", "deleted"]),
      added: z.number(),
      removed: z.number(),
      lineCountsUnavailable: z.boolean().optional(),
      changedAt: z.string(),
      pullRequest: z.object({ number: z.number(), url: z.string(), branch: z.string() }).optional(),
      publishedRevision: z.string().optional(),
    }),
  ),
});
type SessionRecord = z.infer<typeof RecordSchema>;

export interface ChangeTrackerHost {
  agents(): AgentInfo[];
  agent(id: string): AgentInfo | null;
  /** Whether a pane shows the session. */
  shown(id: string): boolean;
  /** Changes the session's row without counting as its own activity, and tells clients. */
  patch(id: string, patch: Partial<AgentInfo>): void;
  load(): { sessionId: string; record: unknown }[];
  save(sessionId: string, record: SessionRecord | null): void;
}

const ACTIVE = ["starting", "working", "needs_input"];
const active = (status: string) => ACTIVE.includes(status);
/** Past this many changed files, a checkout is too busy for turn-end comparisons to mean much. */
const MAX_SCANNED = 2000;
const PROMPT_BASELINE_MS = 500;
/** How often lists are checked against Git while nothing else prompts it (commits in a terminal). */
const REFRESH_MS = 60_000;
/** Folders found not to be checkouts are asked again after this, in case of `git init`. */
const NOT_CHECKOUT_TTL_MS = 30_000;

interface Turn {
  directory: string;
  root: string | null;
  checkout: Promise<string | null>;
  /** When the start snapshot was requested, in milliseconds. */
  since: number;
  /** Each changed file's fingerprint at the start; null when the snapshot is unavailable. */
  dirty: Map<string, string> | null;
  /** When the prompt was released without a reliable pre-dispatch snapshot. */
  dispatchedWithoutBaseline?: number;
  /** Checkouts of prompts that ran concurrently, including ones still resolving their root. */
  overlapping: Map<Promise<string | null>, string>;
}

interface Baseline {
  turn: Turn;
  ready: Promise<void>;
}

interface TurnEnd {
  sequence: number;
  at: number;
  later: Turn[];
}

interface PendingEdit {
  directory: string;
  paths: Map<string, { reported: Promise<string | null>; retry: boolean }>;
}

export class SessionChangeTracker {
  readonly #host: ChangeTrackerHost;
  readonly #run: GitRun;
  readonly #records = new Map<string, SessionRecord>();
  readonly #baselines = new Map<string, Baseline>();
  readonly #ending = new Set<TurnEnd>();
  readonly #lastTurnEnd = new Map<string, number>();
  readonly #roots = new Map<string, { at: number; root: Promise<string | null> }>();
  readonly #pendingEdits = new Map<string, PendingEdit>();
  readonly #reconciling = new Map<string, Promise<void>>();
  readonly #pending = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #inFlight = new Set<Promise<unknown>>();
  #timer: ReturnType<typeof setInterval> | undefined;
  /** Orders recording a file against asking Git, which a timestamp's millisecond cannot. */
  #clock = 0;
  readonly #touched = new Map<string, number>();
  #closing: Promise<void> | undefined;

  constructor(host: ChangeTrackerHost, run: GitRun = runGit) {
    this.#host = host;
    this.#run = run;
    for (const { sessionId, record } of host.load()) {
      const parsed = RecordSchema.safeParse(record);
      if (parsed.success && host.agent(sessionId)) this.#records.set(sessionId, parsed.data);
      else host.save(sessionId, null);
    }
    // A wait a restart cut short: the turn it waited for was stopped. The warning goes, and the
    // queue stays paused, as every queue does after a restart, until the person resumes it.
    queueMicrotask(() => {
      if (this.#closing) return;
      for (const agent of host.agents()) {
        const overlaps = agent.fileOverlaps ?? [];
        const left = overlaps.filter(
          (item) => !item.waiting || active(host.agent(item.sessionId)?.status ?? "idle"),
        );
        if (left.length !== overlaps.length) this.#setOverlaps(agent.id, left);
      }
    });
    this.#timer = setInterval(() => void this.refreshAll(), REFRESH_MS);
    this.#timer.unref();
  }

  close(): Promise<void> {
    if (!this.#closing) {
      clearInterval(this.#timer);
      for (const timer of this.#pending.values()) clearTimeout(timer);
      this.#pending.clear();
      this.#closing = Promise.allSettled(this.#inFlight).then(() => undefined);
    }
    return this.#closing;
  }

  #trackWork<T>(work: Promise<T>): Promise<T> {
    this.#inFlight.add(work);
    const remove = () => this.#inFlight.delete(work);
    void work.then(remove, remove);
    return work;
  }

  /** The session's tracked files, newest change first. */
  files(sessionId: string): { root: string; files: TrackedFile[] } | null {
    const record = this.#records.get(sessionId);
    if (!record) return null;
    return {
      root: record.root,
      files: [...record.files].sort((a, b) => b.changedAt.localeCompare(a.changedAt)),
    };
  }

  /** The checkout a session's folder is in, or null. */
  root(directory: string): Promise<string | null> {
    return this.#probeRoot(directory).catch(() => null);
  }

  #probeRoot(directory: string): Promise<string | null> {
    if (this.#closing) return Promise.resolve(null);
    const cached = this.#roots.get(directory);
    if (cached && Date.now() - cached.at < NOT_CHECKOUT_TTL_MS) return cached.root;
    const root = this.#trackWork(workTreeRoot(directory));
    this.#roots.set(directory, { at: Date.now(), root });
    // A checkout stays one; only a missing one is asked again.
    void root.then(
      (top) => {
        if (top) this.#roots.set(directory, { at: Number.POSITIVE_INFINITY, root });
      },
      () => {
        if (this.#roots.get(directory)?.root === root) this.#roots.delete(directory);
      },
    );
    return root;
  }

  /** The agent's own tools reported writing these files. */
  edited(sessionId: string, directory: string, paths: readonly string[]): Promise<void> {
    if (this.#closing || !paths.length) return Promise.resolve();
    let pending = this.#pendingEdits.get(sessionId);
    if (pending?.directory !== directory) {
      pending = { directory, paths: new Map() };
      this.#pendingEdits.set(sessionId, pending);
    }
    for (const path of paths) {
      pending.paths.delete(path);
      // Capture the reported version before Git can time out and the path can change hands.
      pending.paths.set(path, {
        reported: editVersion(isAbsolute(path) ? path : join(directory, path)),
        retry: false,
      });
    }
    for (const path of pending.paths.keys()) {
      if (pending.paths.size <= MAX_SESSION_CHANGE_FILES) break;
      pending.paths.delete(path);
    }
    return this.#flushEdit(sessionId);
  }

  #flushEdit(sessionId: string): Promise<void> {
    const pending = this.#pendingEdits.get(sessionId);
    if (!pending || this.#closing) return Promise.resolve();
    if (this.#host.agent(sessionId)?.directory !== pending.directory) {
      this.#pendingEdits.delete(sessionId);
      return Promise.resolve();
    }
    return this.#trackWork(this.#recordEdit(sessionId, pending));
  }

  async #recordEdit(sessionId: string, pending: PendingEdit): Promise<void> {
    const { directory, paths } = pending;
    let root: string | null;
    try {
      root = await this.#probeRoot(directory);
    } catch {
      const edits = [...paths.values()];
      for (const edit of edits) edit.retry = true;
      await Promise.all(edits.map((edit) => edit.reported));
      return;
    }
    let status: Map<string, GitStatus> | undefined;
    if (root && [...paths.values()].some((edit) => edit.retry)) {
      try {
        status = await checkoutStatus(root, this.#run);
      } catch {
        return;
      }
    }
    if (this.#pendingEdits.get(sessionId) !== pending) return;
    this.#pendingEdits.delete(sessionId);
    if (!root || this.#closing) return;
    const now = new Date().toISOString();
    const relativePaths = (
      await Promise.all(
        [...paths].map(async ([path, edit]) => {
          const relativePath = await inside(root, isAbsolute(path) ? path : join(directory, path));
          if (!relativePath || !edit.retry) return relativePath;
          if (!status?.has(relativePath)) return null;
          const reported = await edit.reported;
          return reported !== null && reported === (await editVersion(join(root, relativePath)))
            ? relativePath
            : null;
        }),
      )
    ).filter((path): path is string => !!path);
    if (!relativePaths.length || this.#closing) return;
    for (const path of relativePaths) this.#track(sessionId, root, path, now);
    this.#save(sessionId);
    for (const path of new Set(relativePaths)) this.#checkOverlap(sessionId, root, path);
    this.#schedule(root);
  }

  /** Follows each session's status: a turn starting or ending. */
  observe(prior: AgentInfo, next: AgentInfo): Promise<void> {
    if (this.#closing) return Promise.resolve();
    const work: Promise<void>[] = [];
    // A prompt already requested a baseline; its real id arriving changes nothing.
    if (
      next.status === "working" &&
      (!active(prior.status) || prior.turnId !== next.turnId) &&
      !(prior.turnId?.startsWith("pending:") && this.#baselines.has(next.id))
    )
      work.push(this.#turnStarted(next));
    if (active(prior.status) && !active(next.status)) {
      const end: TurnEnd = { sequence: ++this.#clock, at: Date.now(), later: [] };
      const baseline = this.#baselines.get(next.id);
      const root = baseline?.turn.root;
      if (root) this.#lastTurnEnd.set(root, end.sequence);
      else
        void this.#roots.get(prior.directory)?.root.then(
          (root) => {
            if (root && end.sequence > (this.#lastTurnEnd.get(root) ?? 0))
              this.#lastTurnEnd.set(root, end.sequence);
          },
          () => undefined,
        );
      this.#ending.add(end);
      this.#baselines.delete(next.id);
      this.#releaseWaiting(next.id);
      work.push(
        this.#turnEnded(next.id, baseline, end)
          .catch(() => undefined)
          .finally(() => this.#ending.delete(end)),
      );
    }
    return this.#trackWork(Promise.all(work).then(() => undefined));
  }

  /**
   * A prompt is being sent: note when, and what the checkout looks like, so that whatever its
   * commands change is told apart from what was there before.
   */
  async beforeTurn(agent: AgentInfo): Promise<void> {
    if (this.#closing) return;
    const deadline = performance.now() + PROMPT_BASELINE_MS;
    let remaining = PROMPT_BASELINE_MS;
    for (;;) {
      const asked = this.#clock;
      const baseline = this.#captureBaseline(agent);
      const { turn, ready } = baseline;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = await Promise.race([
        ready.then(() => false),
        new Promise<boolean>((resolve) => {
          timer = setTimeout(() => resolve(true), remaining);
        }),
      ]).finally(() => clearTimeout(timer));
      const current = this.#host.agent(agent.id);
      if (this.#closing || !current || current.turnId !== agent.turnId || !active(current.status))
        return;
      // A turn that finished during capture may have written after Git read the checkout.
      const stale = !!turn.root && (this.#lastTurnEnd.get(turn.root) ?? 0) > asked;
      if (!timedOut && stale) {
        remaining = deadline - performance.now();
        if (remaining > 0) continue;
      }
      if (timedOut || stale) turn.dispatchedWithoutBaseline = Date.now();
      this.#activateTurn(agent.id, baseline);
      return;
    }
  }

  /**
   * These files' changes went out in a pull request from a branch made behind the scenes. They
   * stay changed in the folder, and listed, until it is updated or the person clears them.
   */
  sentInPullRequest(
    sessionId: string,
    paths: readonly string[],
    pull: ChangePullRequest,
    revision: string,
  ): void {
    const record = this.#records.get(sessionId);
    if (!record) return;
    const sent = new Set(paths);
    for (const file of record.files) {
      if (!sent.has(file.path)) continue;
      file.pullRequest = pull;
      file.publishedRevision = revision;
    }
    this.#save(sessionId);
    this.#schedule(record.root);
  }

  /** Stops tracking `paths` (or all) for a session; the files are left as they are. */
  forget(sessionId: string, paths?: readonly string[]): void {
    if (!paths) this.#pendingEdits.delete(sessionId);
    const record = this.#records.get(sessionId);
    if (!record) return;
    const drop = paths ? new Set(paths) : null;
    record.files = drop ? record.files.filter((file) => !drop.has(file.path)) : [];
    this.#save(sessionId);
    this.#cleanOverlaps(record.root);
  }

  /** Answers a same-file warning. */
  answer(sessionId: string, overlapId: string, action: "wait" | "dismiss"): void {
    const agent = this.#host.agent(sessionId);
    const overlap = agent?.fileOverlaps?.find((item) => item.id === overlapId);
    if (!agent || !overlap) throw new Error("This warning is no longer open");
    const other = this.#host.agent(overlap.sessionId);
    if (action === "wait" && other && active(other.status)) {
      this.#host.patch(sessionId, {
        fileOverlaps: (agent.fileOverlaps ?? []).map((item) =>
          item.id === overlapId ? { ...item, waiting: true } : item,
        ),
        queuePaused: true,
      });
      return;
    }
    // Keep going, or nothing left to wait for. Stopping a wait lets the queue go on.
    const left = (agent.fileOverlaps ?? []).filter((item) => item.id !== overlapId);
    this.#host.patch(sessionId, {
      fileOverlaps: left.length ? left : undefined,
      ...(overlap.waiting && !left.some((item) => item.waiting) ? { queuePaused: false } : {}),
    });
  }

  /** Checks one checkout's lists against Git now. */
  reconcile(root: string): Promise<void> {
    if (this.#closing) return Promise.resolve();
    const previous = this.#reconciling.get(root) ?? Promise.resolve();
    const next = previous.then(() => this.#reconcile(root)).catch(() => undefined);
    this.#reconciling.set(root, next);
    void next.finally(() => {
      if (this.#reconciling.get(root) === next) this.#reconciling.delete(root);
    });
    return this.#trackWork(next);
  }

  async refreshAll(): Promise<void> {
    await Promise.allSettled([...this.#pendingEdits.keys()].map((id) => this.#flushEdit(id)));
    await Promise.all(
      [...new Set([...this.#records.values()].map((r) => r.root))].map((root) =>
        this.reconcile(root),
      ),
    );
  }

  #track(sessionId: string, root: string, path: string, at: string) {
    let record = this.#records.get(sessionId);
    if (!record || record.root !== root) {
      // A session moved to another checkout keeps only the newer one's list.
      record = { root, files: [] };
      this.#records.set(sessionId, record);
    }
    this.#touched.set(`${sessionId}\0${path}`, ++this.#clock);
    const existing = record.files.find((file) => file.path === path);
    if (existing) {
      existing.changedAt = at;
      if (!existing.publishedRevision) delete existing.pullRequest;
    } else record.files.push({ path, status: "modified", added: 0, removed: 0, changedAt: at });
    if (record.files.length > MAX_SESSION_CHANGE_FILES) {
      record.files.sort((a, b) => b.changedAt.localeCompare(a.changedAt));
      record.files.length = MAX_SESSION_CHANGE_FILES;
    }
  }

  #save(sessionId: string) {
    const record = this.#records.get(sessionId);
    if (!this.#host.agent(sessionId)) {
      this.#records.delete(sessionId);
      return;
    }
    if (!record?.files.length) {
      this.#records.delete(sessionId);
      this.#host.save(sessionId, null);
    } else this.#host.save(sessionId, record);
    this.#publish(sessionId);
  }

  #publish(sessionId: string) {
    const agent = this.#host.agent(sessionId);
    if (!agent) return;
    const summary = summarize(this.#records.get(sessionId));
    if (JSON.stringify(summary) !== JSON.stringify(agent.changes))
      this.#host.patch(sessionId, { changes: summary });
  }

  #schedule(root: string) {
    clearTimeout(this.#pending.get(root));
    const timer = setTimeout(() => {
      this.#pending.delete(root);
      void this.reconcile(root);
    }, 250);
    timer.unref();
    this.#pending.set(root, timer);
  }

  async #reconcile(root: string): Promise<void> {
    if (this.#closing) return;
    const sessions = [...this.#records].filter(([, record]) => record.root === root);
    if (!sessions.length) return this.#cleanOverlaps(root);
    // A file recorded after Git was asked may not show in its answer yet.
    const asked = ++this.#clock;
    let status: Map<string, GitStatus>;
    try {
      status = await checkoutStatus(root, this.#run);
    } catch {
      // A checkout that is gone, or Git busy: try again next time rather than drop the lists.
      return;
    }
    const owned = new Map<string, GitStatus>();
    const published = new Map<string, Set<string>>();
    for (const [, record] of sessions)
      for (const file of record.files) {
        const now = status.get(file.path);
        if (now) owned.set(file.path, now);
        if (!now || !file.pullRequest || !file.publishedRevision) continue;
        const paths = published.get(file.publishedRevision) ?? new Set<string>();
        paths.add(file.path);
        published.set(file.publishedRevision, paths);
      }
    const counts = await lineCounts(root, owned, this.#run).catch(() => null);
    const unpublished = new Map<string, Set<string>>();
    for (const [revision, paths] of published) {
      const changed = await changesSincePublication(root, [...paths], revision, this.#run).catch(
        () => null,
      );
      if (changed) unpublished.set(revision, changed);
    }
    for (const [sessionId, record] of sessions) {
      const files = record.files.flatMap((file) => {
        const now = status.get(file.path);
        // Edited since Git was asked: kept as it is for the next check.
        if (!now) {
          const key = `${sessionId}\0${file.path}`;
          if ((this.#touched.get(key) ?? 0) > asked) return [file];
          this.#touched.delete(key);
          return [];
        }
        const count = counts?.get(file.path);
        const updated = {
          ...file,
          status: now,
          added: count?.added ?? 0,
          removed: count?.removed ?? 0,
        };
        if (!count || count.unavailable) updated.lineCountsUnavailable = true;
        else delete updated.lineCountsUnavailable;
        if (file.publishedRevision && unpublished.get(file.publishedRevision)?.has(file.path)) {
          delete updated.pullRequest;
          delete updated.publishedRevision;
          updated.changedAt = new Date().toISOString();
        }
        return [updated];
      });
      if (this.#records.get(sessionId) !== record) continue;
      if (JSON.stringify(files) !== JSON.stringify(record.files)) {
        record.files = files;
        this.#save(sessionId);
      } else this.#publish(sessionId);
    }
    this.#cleanOverlaps(root);
  }

  #turnStarted(agent: AgentInfo): Promise<void> {
    const baseline = this.#captureBaseline(agent);
    this.#activateTurn(agent.id, baseline);
    return baseline.ready;
  }

  #captureBaseline(agent: AgentInfo): Baseline {
    const turn: Turn = {
      directory: agent.directory,
      root: null,
      checkout: this.root(agent.directory),
      since: Date.now(),
      dirty: null,
      overlapping: new Map(),
    };
    return {
      turn,
      ready: this.#trackWork(this.#snapshot(turn).catch(() => undefined)),
    };
  }

  async #snapshot(turn: Turn): Promise<void> {
    const root = await turn.checkout;
    if (!root || this.#closing) return;
    turn.root = root;
    const status = await checkoutStatus(root, this.#run).catch(() => null);
    if (!status || status.size > MAX_SCANNED) return;
    const dirty = new Map<string, string>();
    for (const path of status.keys()) dirty.set(path, (await fingerprint(root, path)).print);
    turn.dirty = dirty;
  }

  #activateTurn(sessionId: string, baseline: Baseline) {
    const { turn } = baseline;
    for (const [id, { turn: other }] of this.#baselines) {
      if (id === sessionId || !active(this.#host.agent(id)?.status ?? "idle")) continue;
      other.overlapping.set(turn.checkout, turn.directory);
      turn.overlapping.set(other.checkout, other.directory);
    }
    this.#baselines.set(sessionId, baseline);
    for (const end of this.#ending) end.later.push(turn);
  }

  async #turnEnded(sessionId: string, baseline: Baseline | undefined, end: TurnEnd) {
    if (this.#closing) return;
    if (this.#pendingEdits.has(sessionId)) await this.#flushEdit(sessionId).catch(() => undefined);
    const turn = baseline?.turn;
    await baseline?.ready;
    if (this.#closing) return;
    const agent = this.#host.agent(sessionId);
    const root = turn?.root ?? (agent ? await this.root(agent.directory) : null);
    if (!root || this.#closing) return;
    const shared =
      turn &&
      (
        await Promise.all(
          Array.from(turn.overlapping, async ([checkout, directory]) =>
            matchesCheckout(root, await checkout, directory),
          ),
        )
      ).includes(true);
    if (this.#closing) return;
    if (turn?.dirty && !shared && agent) {
      const status = await checkoutStatus(root, this.#run).catch(() => null);
      if (status && status.size <= MAX_SCANNED) {
        const candidates = new Map<string, { print: string; modified: number }>();
        for (const path of status.keys()) {
          // Changed since the start, or written after the prompt went out: the snapshot is read
          // while the turn begins, so a quick command can beat it.
          const { print, modified } = await fingerprint(root, path);
          const dispatched = turn.dispatchedWithoutBaseline;
          if (dispatched !== undefined) {
            // The late snapshot can include this turn's edits. Only a write inside the
            // dispatch-to-end window is evidence, and a deletion has no timestamp.
            if (modified < dispatched || modified >= end.at) continue;
          } else if (turn.dirty.get(path) === print && modified < turn.since) continue;
          candidates.set(path, { print, modified });
        }
        let next: Turn | undefined;
        if (candidates.size) {
          // Only the next prompt in this checkout bounds the scan. Root probes have their own
          // deadline, so a different checkout's slow status scan never holds up attribution.
          for (const later of end.later.slice()) {
            if (!(await matchesCheckout(root, await later.checkout, later.directory))) continue;
            next = later;
            break;
          }
        }
        const others = new Set(
          [...this.#records]
            .filter(([id, record]) => id !== sessionId && record.root === root)
            .flatMap(([, record]) => record.files.map((file) => file.path)),
        );
        const now = new Date().toISOString();
        let changed = false;
        for (const [path, { print, modified }] of candidates) {
          if (others.has(path) || (this.#touched.get(`${sessionId}\0${path}`) ?? 0) > end.sequence)
            continue;
          if (next) {
            if (!next.dirty || next.dispatchedWithoutBaseline !== undefined) {
              // Without a usable boundary snapshot, a write before this turn ended still counts.
              if (modified === 0 || modified >= end.at) continue;
            } else {
              const nextPrint = next.dirty.get(path);
              if (nextPrint !== print && nextPrint === turn.dirty.get(path)) continue;
            }
          }
          this.#track(sessionId, root, path, now);
          changed = true;
        }
        if (changed) this.#save(sessionId);
      }
    }
    this.#ending.delete(end);
    await this.reconcile(root);
  }

  #checkOverlap(sessionId: string, root: string, path: string) {
    for (const [otherId, record] of this.#records) {
      if (otherId === sessionId || record.root !== root) continue;
      if (!record.files.some((file) => file.path === path)) continue;
      const other = this.#host.agent(otherId);
      if (!other || other.supervisor || !(active(other.status) || this.#host.shown(otherId)))
        continue;
      this.#addOverlap(sessionId, otherId, path);
      this.#addOverlap(otherId, sessionId, path);
    }
  }

  #addOverlap(sessionId: string, otherId: string, path: string) {
    const agent = this.#host.agent(sessionId);
    if (!agent) return;
    const current = agent.fileOverlaps ?? [];
    if (current.some((item) => item.sessionId === otherId && item.path === path)) return;
    const overlap: FileOverlap = {
      id: randomUUID(),
      sessionId: otherId,
      path,
      createdAt: new Date().toISOString(),
      waiting: false,
    };
    this.#setOverlaps(sessionId, [...current, overlap].slice(-MAX_FILE_OVERLAPS));
  }

  #setOverlaps(sessionId: string, overlaps: FileOverlap[]) {
    this.#host.patch(sessionId, { fileOverlaps: overlaps.length ? overlaps : undefined });
  }

  /** The other session's turn ended: whoever waited for it goes on. */
  #releaseWaiting(finishedId: string) {
    for (const agent of this.#host.agents()) {
      const overlaps = agent.fileOverlaps ?? [];
      if (!overlaps.some((item) => item.sessionId === finishedId && item.waiting)) continue;
      const left = overlaps.filter((item) => !(item.sessionId === finishedId && item.waiting));
      const stillWaiting = left.some((item) => item.waiting);
      this.#host.patch(agent.id, {
        fileOverlaps: left.length ? left : undefined,
        ...(stillWaiting ? {} : { queuePaused: false }),
      });
    }
  }

  /** Drops warnings about a file one of the two sessions no longer has uncommitted. */
  #cleanOverlaps(root: string) {
    for (const agent of this.#host.agents()) {
      const overlaps = agent.fileOverlaps;
      if (!overlaps?.length) continue;
      const record = this.#records.get(agent.id);
      if (record && record.root !== root) continue;
      const keep = overlaps.filter(
        (item) =>
          item.waiting ||
          (!!this.#host.agent(item.sessionId) &&
            has(record, item.path) &&
            has(this.#records.get(item.sessionId), item.path)),
      );
      if (keep.length !== overlaps.length) this.#setOverlaps(agent.id, keep);
    }
  }
}

const has = (record: SessionRecord | undefined, path: string) =>
  !!record?.files.some((file) => file.path === path);

export function summarize(record: SessionRecord | undefined): SessionChangesSummary | undefined {
  if (!record?.files.length) return undefined;
  return {
    files: record.files.length,
    added: record.files.reduce((sum, file) => sum + file.added, 0),
    removed: record.files.reduce((sum, file) => sum + file.removed, 0),
    ...(record.files.some((file) => file.lineCountsUnavailable)
      ? { lineCountsUnavailable: true }
      : {}),
    updatedAt: record.files.reduce(
      (latest, file) => (file.changedAt > latest ? file.changedAt : latest),
      record.files[0]?.changedAt ?? new Date(0).toISOString(),
    ),
    ...(record.files.some((file) => file.pullRequest)
      ? { inPullRequest: record.files.filter((file) => file.pullRequest).length }
      : {}),
  };
}

/** A cheap version stamp for a reported edit, including deletions. Unknown versions cannot be retried safely. */
async function editVersion(file: string): Promise<string | null> {
  try {
    const stat = await lstat(file, { bigint: true });
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : null;
  }
}

/** A failed probe can only affect the earlier scan if the folder may be in its checkout. */
async function matchesCheckout(root: string, resolved: string | null, directory: string) {
  if (resolved !== null) return resolved === root;
  const path = relative(root, await realpath(directory).catch(() => directory));
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/** `file` relative to `root` with forward slashes, or null when it is outside the checkout. */
async function inside(root: string, file: string): Promise<string | null> {
  const direct = relative(root, file);
  const within = (path: string) => !!path && !path.startsWith("..") && !isAbsolute(path);
  if (within(direct)) return direct.split(sep).join("/");
  // The folder may be reached through a link (macOS's /tmp, a symlinked home).
  const real = await realpath(dirname(file)).then(
    (folder) => join(folder, basename(file)),
    () => null,
  );
  const resolved = real ? relative(root, real) : "";
  return within(resolved) ? resolved.split(sep).join("/") : null;
}
