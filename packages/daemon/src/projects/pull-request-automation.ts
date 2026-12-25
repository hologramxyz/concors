import { randomUUID } from "node:crypto";
import { realpath } from "node:fs/promises";
import { normalize, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AgentInfo,
  AgentRequest,
  AgentResult,
  MergeMethod,
  PullRequestAutomation,
  PullRequestDetail,
} from "@concors/protocol";
import type { GitHubRepository } from "../github/remotes.ts";
import type { PullRequestRecord } from "../github/pull-request-detail.ts";
import { readCheckout } from "./held-branches.ts";

/**
 * What the machine does about a pull request without being asked: send its failing checks and
 * conflicts to the chat working on its branch, and merge it once everything has passed. Fixing
 * starts by itself for a pull request whose branch a chat is working on; merging only when someone
 * asks for it. Both end when the pull request merges or closes.
 *
 * The chat is sent the names and links of what failed, never a check's output or a review comment:
 * those are written by whoever can open a pull request. A chat that runs without asking first is
 * not sent even the names and links, only that checks failed, since nobody chose to send them.
 * It reads the log itself. Merging happens here rather than through GitHub's auto-merge, which a
 * repository must allow and which refuses a pull request with no required checks.
 */

/** Sent this many times per pull request; a chat that still cannot fix it is not asked again. */
export const MAX_FIX_ATTEMPTS = 3;
const POLL_MS = 30_000;

export interface AutomationRecord {
  readonly repository: GitHubRepository;
  readonly number: number;
  readonly sessionId: string | null;
  readonly fixChecks: boolean;
  readonly mergeWhenReady: boolean;
  /** Newest last: each head commit the chat was sent, and what failed on it. */
  readonly sent: readonly {
    readonly headSha: string;
    readonly check: string;
    readonly at: string;
  }[];
  readonly stopped: boolean;
  readonly message: string | null;
  /** The message still waiting in the chat's queue, taken back if the switch goes off first. */
  readonly queued?: string | null;
}
export interface AutomationChat {
  readonly sessionId: string;
  readonly name: string;
  readonly busy: boolean;
  /** Runs every tool without asking, so it is told that checks failed and not what they are called. */
  readonly fullAccess?: boolean;
  /** The last message it was sent still waits in its queue: it has not been tried yet. */
  readonly waiting?: boolean;
}
export type AutomationStep =
  | { readonly kind: "wait" }
  /** Merged or closed: nothing is left to do, and the record goes. */
  | { readonly kind: "forget" }
  | { readonly kind: "send"; readonly check: string; readonly text: string }
  | { readonly kind: "stop" }
  | { readonly kind: "merge"; readonly method: MergeMethod }
  | {
      readonly kind: "off";
      readonly switch: "fixChecks" | "mergeWhenReady";
      readonly message: string;
    };

const key = (repository: GitHubRepository, number: number) =>
  `${repository.owner}/${repository.name}#${number}`.toLowerCase();

/** What is wrong that a chat could fix: the failing checks, else the conflicts. */
export function problem(
  detail: PullRequestDetail,
  named = true,
): { check: string; text: string } | null {
  const where = `ull request #${detail.number} (${detail.repository}, branch ${detail.headBranch})`;
  const failing = detail.checks.filter((check) => check.state === "failing");
  if (failing.length) {
    const first = failing[0]?.name ?? "";
    const check = failing.length === 1 ? first : `${first} and ${failing.length - 1} more`;
    return {
      check: check.slice(0, 200),
      text: named
        ? [
            `${failing.length === 1 ? "A check" : `${failing.length} checks`} failed on p${where}:`,
            // One line each: a check's name is whatever its author called it.
            ...failing.map(
              (item) => `- ${item.name.replace(/\s+/g, " ")}${item.url ? ` ${item.url}` : ""}`,
            ),
            "",
            "Read the failing log (for example with `gh run view --log-failed`), fix the cause, commit and push to the same branch. Say so if it cannot be fixed from here.",
          ].join("\n")
        : `${failing.length === 1 ? "A check" : `${failing.length} checks`} failed on p${where}. Find which (for example with \`gh pr checks ${detail.number}\`), read the failing log, fix the cause, commit and push to the same branch. Say so if it cannot be fixed from here.`,
    };
  }
  if (detail.mergeable === "conflicting" || detail.mergeState === "dirty")
    return {
      check: `conflicts with ${detail.baseBranch}`,
      text: `P${where} has conflicts with ${detail.baseBranch}. Bring ${detail.baseBranch} into the branch, resolve the conflicts, commit and push to the same branch. Say so if they cannot be resolved from here.`,
    };
  return null;
}

/**
 * Ready in the sense the switch promises: nothing failing, nothing still running, no conflicts.
 * GitHub calls a pull request clean with changes requested unless the branch requires reviews, so
 * the review is asked about here: a reviewer's "not yet" holds the merge in every repository.
 */
export function readyToMerge(detail: PullRequestDetail): boolean {
  return (
    detail.state === "open" &&
    !detail.draft &&
    detail.canMerge &&
    detail.mergeable === "mergeable" &&
    (detail.mergeState === "clean" || detail.mergeState === "has-hooks") &&
    detail.mergeMethods.length > 0 &&
    detail.review !== "changes-requested" &&
    detail.checks.every((check) => check.state === "passing" || check.state === "skipped")
  );
}

/** One decision from what is known now; the caller carries it out and asks again later. */
export function nextStep(
  record: AutomationRecord,
  detail: PullRequestDetail,
  chat: AutomationChat | null,
): AutomationStep {
  if (detail.state !== "open") return { kind: "forget" };
  if (record.mergeWhenReady) {
    if (!detail.canMerge)
      return {
        kind: "off",
        switch: "mergeWhenReady",
        message: "This machine's GitHub account cannot merge into this repository.",
      };
    if (readyToMerge(detail))
      return {
        kind: "merge",
        method: detail.defaultMergeMethod ?? detail.mergeMethods[0] ?? "merge",
      };
  }
  if (!record.fixChecks || record.stopped) return { kind: "wait" };
  if (!chat)
    return {
      kind: "off",
      switch: "fixChecks",
      message: "The chat working on this branch is gone.",
    };
  const found = problem(detail, !chat.fullAccess);
  if (!found) return { kind: "wait" };
  const working = chat.busy || !!chat.waiting;
  // It was told about this commit, now or before the branch came back to it (a revert, a forced
  // push): telling it again would spend a try on what it already had. Still working: wait.
  // Finished without a new commit: it stopped.
  if (record.sent.some((item) => item.headSha === detail.headSha))
    return working ? { kind: "wait" } : { kind: "stop" };
  // A message still in the queue is replaced by the one for this commit, so it is not a try. Out
  // of tries, it has stopped only once it is no longer working on the last one.
  if (record.sent.length - (chat.waiting ? 1 : 0) >= MAX_FIX_ATTEMPTS)
    return working ? { kind: "wait" } : { kind: "stop" };
  return { kind: "send", ...found };
}

/** What the page shows for a record, or for none: nothing is being fixed or waiting to merge. */
export function describeAutomation(
  record: AutomationRecord | undefined,
  detail: PullRequestDetail,
  chat: AutomationChat | null,
): PullRequestAutomation {
  const last = record?.sent.at(-1);
  const told = record?.sent.find((item) => item.headSha === detail.headSha);
  const found = problem(detail);
  const open = detail.state === "open";
  return {
    chat: chat ? { sessionId: chat.sessionId, name: chat.name.slice(0, 200) } : null,
    fixChecks: open && !!record?.fixChecks,
    fixing:
      open && record?.fixChecks && last && found
        ? record.stopped
          ? { state: "stopped", check: found.check, startedAt: last.at }
          : told && chat?.waiting
            ? { state: "queued", check: told.check, startedAt: told.at }
            : told && chat?.busy
              ? { state: "fixing", check: told.check, startedAt: told.at }
              : null
        : null,
    mergeWhenReady: open && !!record?.mergeWhenReady,
    message: record?.message ?? null,
  };
}

export class AutomationStore {
  readonly #db: DatabaseSync;
  constructor(path = ":memory:") {
    this.#db = new DatabaseSync(path);
    this.#db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS automation (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  }
  get(repository: GitHubRepository, number: number): AutomationRecord | undefined {
    const row = this.#db
      .prepare("SELECT value FROM automation WHERE key=?")
      .get(key(repository, number));
    return row ? (JSON.parse(String(row["value"])) as AutomationRecord) : undefined;
  }
  all(): AutomationRecord[] {
    return this.#db
      .prepare("SELECT value FROM automation ORDER BY rowid")
      .all()
      .map((row) => JSON.parse(String(row["value"])) as AutomationRecord);
  }
  save(record: AutomationRecord): void {
    this.#db
      .prepare(
        "INSERT INTO automation(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      )
      .run(key(record.repository, record.number), JSON.stringify(record));
  }
  remove(repository: GitHubRepository, number: number): void {
    this.#db.prepare("DELETE FROM automation WHERE key=?").run(key(repository, number));
  }
  close(): void {
    this.#db.close();
  }
}

/** A chat that acts on what it is sent without anyone approving it first. */
export const fullAccess = (agent: AgentInfo) =>
  agent.settings?.mode === "full-access" ||
  agent.settings?.nativeMode === "bypassPermissions" ||
  agent.controls?.currentMode === "bypassPermissions";

const working = (agent: AgentInfo) =>
  ["starting", "working", "needs_input"].includes(agent.status) ||
  !!agent.queue?.length ||
  !!agent.pending.length;

const within = (path: string, root: string) =>
  path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

/** The chat in the work tree that has `branch` checked out, the most recently active first. */
export async function branchChat(
  checkout: string,
  branch: string,
  agents: readonly AgentInfo[],
): Promise<AgentInfo | null> {
  const tree = (await readCheckout(checkout))?.branches.find(
    (item) => item.name === branch,
  )?.worktree;
  if (!tree) return null;
  const root = await realpath(tree).catch(() => normalize(tree));
  const inside = await Promise.all(
    agents
      .filter((agent) => !agent.supervisor && !agent.personalBot)
      .map(async (agent) =>
        within(await realpath(agent.directory).catch(() => normalize(agent.directory)), root)
          ? [agent]
          : [],
      ),
  );
  return inside.flat().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] ?? null;
}

export interface AutomationDependencies {
  /** Whether the chat's work tree still has `branch` checked out. Left out, it is taken to. */
  readonly onBranch?: (agent: AgentInfo, branch: string) => Promise<boolean>;
  readonly agents: () => AgentInfo[];
  readonly send: (request: AgentRequest, owner: string) => Promise<AgentResult>;
  readonly token: () => Promise<string | null>;
  readonly detail: (
    token: string,
    repository: GitHubRepository,
    number: number,
  ) => Promise<PullRequestRecord>;
  readonly merge: (
    token: string,
    id: string,
    method: MergeMethod,
    expectedHeadSha: string,
  ) => Promise<void>;
  /** A merge here changed what the repository's lists show. */
  readonly changed?: (repository: GitHubRepository) => void;
  readonly clock?: () => Date;
}

export class PullRequestAutomator {
  readonly #store: AutomationStore;
  readonly #deps: AutomationDependencies;
  #timer: ReturnType<typeof setInterval> | undefined;
  #running = new Map<string, Promise<void>>();
  constructor(store: AutomationStore, deps: AutomationDependencies) {
    this.#store = store;
    this.#deps = deps;
  }

  /** Checks every pull request it is fixing or waiting to merge, for as long as the machine runs. */
  start(interval = POLL_MS): void {
    this.#timer = setInterval(() => void this.tick(), interval);
    this.#timer.unref();
  }
  async close(): Promise<void> {
    clearInterval(this.#timer);
    await Promise.allSettled(this.#running.values());
    this.#store.close();
  }

  async tick(): Promise<void> {
    const records = this.#store.all();
    if (!records.length) return;
    const token = await this.#deps.token().catch(() => null);
    if (!token) return;
    await Promise.all(
      records.map(async (record) => {
        try {
          const current = await this.#deps.detail(token, record.repository, record.number);
          await this.advance(token, record.repository, current);
        } catch {
          // GitHub being unreachable is not the pull request's fault; the next round asks again.
        }
      }),
    );
  }

  #chat(record: AutomationRecord | undefined, fallback: AgentInfo | null): AutomationChat | null {
    const agents = this.#deps.agents();
    const agent = record?.sessionId
      ? agents.find((item) => item.id === record.sessionId)
      : (fallback ?? undefined);
    return agent
      ? {
          sessionId: agent.id,
          name: agent.name,
          busy: working(agent),
          fullAccess: fullAccess(agent),
          waiting: !!record?.queued && !!agent.queue?.some((item) => item.id === record.queued),
        }
      : null;
  }

  /**
   * Starts fixing an open pull request nobody has been asked about yet, when a chat is working on
   * its branch. One that was turned off, or already has its chat, is left as it is.
   */
  async enroll(
    repository: GitHubRepository,
    number: number,
    branch: string,
    checkout: string,
  ): Promise<void> {
    const before = this.#store.get(repository, number);
    if (before && (before.fixChecks || before.sessionId)) return;
    const chat = await branchChat(checkout, branch, this.#deps.agents());
    // Read again after the wait: a merge asked for meanwhile must not be written over.
    const latest = this.#store.get(repository, number);
    if (!chat || (latest && (latest.fixChecks || latest.sessionId))) return;
    this.#store.save({
      repository,
      number,
      sessionId: chat.id,
      fixChecks: true,
      mergeWhenReady: latest?.mergeWhenReady ?? false,
      sent: [],
      stopped: false,
      message: latest?.message ?? null,
      queued: null,
    });
  }

  /** `checkout`: the repository's folder in the workspace, used to find the chat on the branch. */
  async describe(
    repository: GitHubRepository,
    detail: PullRequestDetail,
    checkout: string,
    fork = false,
  ): Promise<PullRequestAutomation> {
    const record = this.#store.get(repository, detail.number);
    const fallback =
      record?.sessionId || fork
        ? null
        : await branchChat(checkout, detail.headBranch, this.#deps.agents());
    return describeAutomation(record, detail, this.#chat(record, fallback));
  }

  async set(
    token: string,
    repository: GitHubRepository,
    current: PullRequestRecord,
    checkout: string,
    change: { fixChecks?: boolean | undefined; mergeWhenReady?: boolean | undefined },
  ): Promise<void> {
    const { detail } = current;
    const before = this.#store.get(repository, detail.number);
    let sessionId = before?.sessionId ?? null;
    if (change.fixChecks) {
      if (current.fork)
        throw new Error("This pull request's branch is in a fork, so no chat here can push to it.");
      const agents = this.#deps.agents();
      const chat =
        agents.find((agent) => agent.id === sessionId) ??
        (await branchChat(checkout, detail.headBranch, agents));
      if (!chat)
        throw new Error(
          `No chat is working on ${detail.headBranch}. Open one in its folder, then turn this on.`,
        );
      sessionId = chat.id;
    }
    if (change.mergeWhenReady && !detail.canMerge)
      throw new Error("This machine's GitHub account cannot merge into this repository.");
    const record: AutomationRecord = {
      repository,
      number: detail.number,
      sessionId,
      fixChecks: change.fixChecks ?? before?.fixChecks ?? false,
      mergeWhenReady: change.mergeWhenReady ?? before?.mergeWhenReady ?? false,
      // Turning it on again is asking again: the count and the stop start over.
      sent: change.fixChecks === undefined ? (before?.sent ?? []) : [],
      stopped: change.fixChecks === undefined ? (before?.stopped ?? false) : false,
      message: null,
      queued: null,
    };
    if (before && !record.fixChecks) await this.#unqueue(before);
    else if (before?.queued) Object.assign(record, { queued: before.queued });
    if (!record.fixChecks && !record.mergeWhenReady) this.#store.remove(repository, detail.number);
    else {
      this.#store.save(record);
      await this.advance(token, repository, current);
    }
  }

  /** Takes back a message that has not reached the chat yet: nobody is asking for the fix now. */
  async #unqueue(record: AutomationRecord, id = record.queued): Promise<void> {
    const agent = this.#deps.agents().find((item) => item.id === record.sessionId);
    if (!id || !agent?.queue?.some((item) => item.id === id)) return;
    await this.#deps
      .send(
        {
          type: "agent.request",
          requestId: randomUUID(),
          operation: { kind: "queue-remove", sessionId: agent.id, id },
        },
        "webhook",
      )
      .catch(() => undefined);
  }

  async #onBranch(sessionId: string, branch: string): Promise<boolean> {
    const agent = this.#deps.agents().find((item) => item.id === sessionId);
    if (!agent) return false;
    return (this.#deps.onBranch ?? (async () => true))(agent, branch);
  }

  /**
   * Carries out the next step for one pull request, one at a time per pull request. True when it
   * merged, so the caller knows what it read before is out of date.
   */
  advance(
    token: string,
    repository: GitHubRepository,
    current: PullRequestRecord,
  ): Promise<boolean> {
    const id = key(repository, current.detail.number);
    const run = (this.#running.get(id) ?? Promise.resolve(false))
      .catch(() => false)
      .then(() => this.#advance(token, repository, current));
    const settled = run.then(
      () => undefined,
      () => undefined,
    );
    this.#running.set(id, settled);
    void settled.then(() => {
      if (this.#running.get(id) === settled) this.#running.delete(id);
    });
    return run;
  }

  async #advance(
    token: string,
    repository: GitHubRepository,
    current: PullRequestRecord,
  ): Promise<boolean> {
    const { detail } = current;
    let record = this.#store.get(repository, detail.number);
    if (!record) return false;
    let chat = this.#chat(record, null);
    // The message has left the queue, so the chat has begun on it: the page counts from now, not
    // from when it was queued.
    if (record.queued && chat && !chat.waiting) {
      const begun = (this.#deps.clock?.() ?? new Date()).toISOString();
      record = {
        ...record,
        queued: null,
        sent: record.sent.map((item, index, all) =>
          index === all.length - 1 ? { ...item, at: begun } : item,
        ),
      };
      this.#store.save(record);
    }
    let step = nextStep(record, detail, chat);
    // The work tree may have moved to another branch since the chat was found: a chat doing
    // something else is not asked, and counts as gone so the next one on the branch is.
    if (
      step.kind === "send" &&
      chat &&
      !(await this.#onBranch(chat.sessionId, detail.headBranch))
    ) {
      // Read again after the wait: merging may have been turned off meanwhile.
      record = this.#store.get(repository, detail.number);
      if (!record) return false;
      chat = null;
      step = nextStep(record, detail, null);
    }
    // The branch went back to a commit the chat already had: a message still waiting is about a
    // commit that is no longer the head, so it is taken back and was never a try.
    if (step.kind === "wait" && chat?.waiting && record.sent.at(-1)?.headSha !== detail.headSha) {
      await this.#unqueue(record);
      const fresh = this.#store.get(repository, detail.number);
      if (fresh && fresh.queued === record.queued)
        this.#store.save({ ...fresh, sent: fresh.sent.slice(0, -1), queued: null });
      return false;
    }
    const now = (this.#deps.clock?.() ?? new Date()).toISOString();
    // Read again after anything awaited: a switch may have been turned off in the meantime, and
    // saving what was read before would turn it back on.
    const latest = () => this.#store.get(repository, detail.number);
    const off = async (which: "fixChecks" | "mergeWhenReady", message: string) => {
      const fresh = latest();
      if (!fresh) return;
      if (which === "fixChecks") await this.#unqueue(fresh);
      // Kept even with both off, so the page can still say why it turned itself off.
      this.#store.save({
        ...fresh,
        [which]: false,
        message: message.slice(0, 1000),
        ...(which === "fixChecks" ? { queued: null } : {}),
      });
    };
    // A fork's branch cannot be pushed to from here, and its checks are whatever its owner wrote.
    if (step.kind === "forget" || (current.fork && !record.mergeWhenReady)) {
      await this.#unqueue(record);
      this.#store.remove(repository, detail.number);
    } else if (current.fork && step.kind !== "merge" && step.kind !== "off") {
      await this.#unqueue(record);
      this.#store.save({ ...record, fixChecks: false, sessionId: null, queued: null });
    } else if (step.kind === "off" && step.switch === "fixChecks") {
      // The chat is gone: forgotten rather than turned off, so the next chat on the branch is asked.
      if (record.mergeWhenReady)
        this.#store.save({ ...record, fixChecks: false, sessionId: null, queued: null });
      else this.#store.remove(repository, detail.number);
    } else if (step.kind === "off") await off(step.switch, step.message);
    else if (step.kind === "stop") this.#store.save({ ...record, stopped: true });
    else if (step.kind === "merge") {
      try {
        await this.#deps.merge(token, current.id, step.method, detail.headSha);
        const fresh = latest();
        if (fresh) await this.#unqueue(fresh);
        this.#store.remove(repository, detail.number);
        this.#deps.changed?.(repository);
        return true;
      } catch (error) {
        await off(
          "mergeWhenReady",
          error instanceof Error ? error.message : "GitHub refused the merge.",
        );
      }
    } else if (step.kind === "send" && chat) {
      // A message about an earlier commit that is still waiting is out of date: this replaces it.
      const replaced = !!chat.waiting;
      await this.#unqueue(record);
      const result = await this.#deps.send(
        {
          type: "agent.request",
          requestId: randomUUID(),
          operation: {
            kind: chat.busy ? "queue-add" : "send",
            sessionId: chat.sessionId,
            text: step.text,
          },
        },
        "webhook",
      );
      const queued = chat.busy
        ? (this.#deps
            .agents()
            .find((item) => item.id === chat.sessionId)
            ?.queue?.findLast((item) => item.text === step.text.trim())?.id ?? null)
        : null;
      const fresh = latest();
      if (result.outcome.status === "error") await off("fixChecks", result.outcome.message);
      else if (!fresh?.fixChecks) await this.#unqueue(record, queued);
      else
        this.#store.save({
          ...fresh,
          // The message taken back never reached the chat, so it does not count as a try.
          sent: [
            ...(replaced ? fresh.sent.slice(0, -1) : fresh.sent),
            { headSha: detail.headSha, check: step.check, at: now },
          ],
          queued,
        });
    }
    return false;
  }
}
