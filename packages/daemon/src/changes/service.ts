import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  isUntitledChat,
  MAX_LISTED_CHANGE_FILES,
  type SessionChangeFile,
  type SessionChangesOperation,
  type SessionChangesRequest,
  type SessionChangesResult,
} from "@concors/protocol";
import { GitHubCredentials } from "../github/credentials.ts";
import {
  gitHubPullRequestCreator,
  type PullRequestCreator,
} from "../github/pull-request-create.ts";
import {
  gitHubRepository,
  parseGitHubRemote,
  repositoryKey,
  type GitHubRepository,
} from "../github/remotes.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import { checkoutStatus, commitBehind, fileDiff, literal, runGit, type GitRun } from "./git.ts";
import type { SessionChangeTracker, TrackedFile } from "./tracker.ts";

/**
 * Answers `changes.request`: a session's changed files with their diffs, and turning exactly
 * those files into a commit or a pull request.
 *
 * A commit names its paths (`git commit --only`), so whatever else is staged or changed in the
 * shared folder stays as it was. A pull request from the folder's own feature branch commits there
 * the same way and pushes it. From anywhere else (the default branch, a detached HEAD) the folder
 * is never switched: the commit is built in a temporary index on a new branch, pushed, and the
 * edits stay in the folder marked as sent, so other chats, servers and tools see nothing change.
 * Once that pull request is merged, `clear-merged` puts back the files the default branch already
 * has, so updating the folder is not refused over them. Pull requests use the machine's own
 * GitHub sign-in, as the Pull requests page does.
 */
const SIGNED_OUT =
  "Sign in to GitHub on this machine to open pull requests: run `gh auth login`, or set GH_TOKEN.";

export class SessionChangesService {
  readonly #store: WorkspaceStore;
  readonly #tracker: SessionChangeTracker;
  readonly #credentials: GitHubCredentials;
  readonly #gitHub: PullRequestCreator;
  readonly #run: GitRun;
  /** One commit at a time per checkout: Git's index is shared. */
  readonly #locks = new Map<string, Promise<unknown>>();

  constructor(
    store: WorkspaceStore,
    tracker: SessionChangeTracker,
    credentials = new GitHubCredentials(),
    gitHub: PullRequestCreator = gitHubPullRequestCreator(),
    run: GitRun = runGit,
  ) {
    this.#store = store;
    this.#tracker = tracker;
    this.#credentials = credentials;
    this.#gitHub = gitHub;
    this.#run = run;
  }

  async request(request: SessionChangesRequest): Promise<SessionChangesResult> {
    const reply = (outcome: SessionChangesResult["outcome"]): SessionChangesResult => ({
      type: "changes.result",
      requestId: request.requestId,
      outcome,
    });
    try {
      return reply(await this.#perform(request.operation));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not change the files";
      return reply({ status: "error", message: message.slice(0, 2000) });
    }
  }

  async #perform(operation: SessionChangesOperation): Promise<SessionChangesResult["outcome"]> {
    const agent = this.#store.agent(operation.sessionId);
    if (operation.kind === "overlap") {
      this.#tracker.answer(agent.id, operation.overlapId, operation.action);
      return { status: "updated" };
    }
    if (operation.kind === "clear") {
      this.#tracker.forget(agent.id, operation.paths);
      return { status: "updated" };
    }
    const root = await this.#tracker.root(agent.directory);
    if (operation.kind === "list") {
      if (root) await this.#tracker.reconcile(root);
      const tracked = this.#tracker.files(agent.id);
      const files = root && tracked?.root === root ? tracked.files : [];
      const listed = await mapLimited(files.slice(0, MAX_LISTED_CHANGE_FILES), 8, (file) =>
        this.#describe(root ?? "", file),
      );
      const repository = root ? await gitHubRepository(root) : null;
      return {
        status: "listed",
        changes: {
          sessionId: agent.id,
          root,
          branch: root ? await this.#branch(root) : null,
          defaultBranch: root && repository ? await this.#defaultBranch(root, repository) : null,
          gitHub: !!repository,
          message: (isUntitledChat(agent)
            ? `Update ${files.length === 1 ? "1 file" : `${files.length} files`}`
            : agent.name
          ).slice(0, 200),
          files: listed,
          more: Math.max(0, files.length - listed.length),
        },
      };
    }
    if (!root) throw new Error("This chat's folder is not in a Git repository");
    if (operation.kind === "clear-merged")
      return this.#locked(root, () => this.#clearMerged(agent.id, root));
    return this.#locked(root, async () => {
      const paths = this.#owned(agent.id, root, operation.paths);
      if (operation.kind === "commit") {
        const { sha, branch } = await this.#commit(root, paths, operation.message);
        this.#tracker.forget(agent.id, paths);
        await this.#tracker.reconcile(root);
        return { status: "committed", sha, branch, files: paths.length };
      }
      // open-pr
      const repository = await gitHubRepository(root);
      if (!repository)
        throw new Error("This repository has no GitHub remote to open a pull request on");
      const remote = await this.#remote(root, repository);
      const token = await this.#credentials.token();
      if (!token) throw new Error(SIGNED_OUT);
      const base =
        (await this.#localDefault(root, repository)) ??
        (await this.#gitHub.defaultBranch(token, repository));
      const branch = operation.branch;
      if (branch === base)
        throw new Error(`Pick a new branch name: a pull request cannot come from ${base} itself`);
      const current = await this.#branch(root);
      // On its own feature branch the folder takes the commit, as Commit does. Anywhere else the
      // commit is built behind the scenes and the folder stays exactly as it is.
      const inPlace = current === branch;
      let sha: string;
      if (inPlace) {
        sha = (await this.#commit(root, paths, operation.message)).sha;
        this.#tracker.forget(agent.id, paths);
        await this.#tracker.reconcile(root);
      } else sha = await this.#commitBehind(root, paths, operation.message, branch);
      await this.#run(root, ["push", remote, `refs/heads/${branch}:refs/heads/${branch}`], {
        timeout: 120_000,
      });
      const pull = await this.#gitHub.create(token, repository, {
        title: operation.title,
        body: operation.body,
        head: branch,
        base,
      });
      if (!inPlace)
        this.#tracker.sentInPullRequest(
          agent.id,
          paths,
          { number: pull.number, url: pull.url, branch },
          sha,
        );
      return {
        status: "pull-request",
        sha,
        branch,
        number: pull.number,
        url: pull.url,
        created: pull.created,
        repository: { owner: repository.owner, name: repository.name },
        folderUnchanged: !inPlace,
      };
    });
  }

  /**
   * Commits `paths` onto `branch` without touching the folder: on top of the branch's tip when it
   * exists (sending more to the same pull request), else on top of the folder's HEAD.
   */
  async #commitBehind(
    root: string,
    paths: readonly string[],
    message: string,
    branch: string,
  ): Promise<string> {
    await this.#run(root, ["check-ref-format", "--branch", branch]);
    const ref = `refs/heads/${branch}`;
    const tip = await this.#run(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).then(
      (out) => out.trim() || null,
      () => null,
    );
    const head = tip
      ? null
      : await this.#run(root, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"]).then(
          (out) => out.trim() || null,
          () => null,
        );
    const parent = tip ?? head;
    if (!parent) throw new Error("Commit something first: this repository has no commits yet");
    const status = await checkoutStatus(root, this.#run);
    const present = paths.filter((path) => status.has(path));
    if (!present.length) throw new Error("These files have no changes left to send");
    const sha = await commitBehind(root, present, message, parent, this.#run);
    // Only if the branch is still where it was read: another client may have moved it meanwhile.
    await this.#run(root, ["update-ref", "-m", "Concors: open pull request", ref, sha, tip ?? ""]);
    return sha;
  }

  /** `clear-merged`: see the operation's description in the protocol. */
  async #clearMerged(sessionId: string, root: string): Promise<SessionChangesResult["outcome"]> {
    const repository = await gitHubRepository(root);
    if (!repository) throw new Error("This repository has no GitHub remote to compare with");
    const remote = await this.#remote(root, repository);
    const base = await this.#defaultBranch(root, repository);
    if (!base) throw new Error("Could not tell which branch is the default one");
    await this.#run(root, ["fetch", "--quiet", remote, base], { timeout: 120_000 });
    const incoming = `refs/remotes/${remote}/${base}`;
    const tracked = this.#tracker.files(sessionId);
    const files = tracked?.root === root ? tracked.files : [];
    const blob = (spec: string) =>
      this.#run(root, ["rev-parse", "--verify", "--quiet", spec]).then(
        (out) => out.trim() || null,
        () => null,
      );
    const same: string[] = [];
    for (const file of files) {
      const theirs = await blob(`${incoming}:${file.path}`);
      const ours = (await exists(join(root, file.path)))
        ? (await this.#run(root, ["hash-object", "--", file.path])).trim()
        : null;
      if (theirs === ours) same.push(file.path);
    }
    const inHead: string[] = [];
    for (const path of same) {
      if (await blob(`HEAD:${path}`)) inHead.push(path);
      else {
        // New in this change: the update brings it back, identical.
        await this.#run(root, [
          "rm",
          "--cached",
          "--quiet",
          "--ignore-unmatch",
          "--",
          literal(path),
        ]);
        await rm(join(root, path), { force: true });
      }
    }
    if (inHead.length) await this.#run(root, ["checkout", "HEAD", "--", ...inHead.map(literal)]);
    this.#tracker.forget(sessionId, same);
    await this.#tracker.reconcile(root);
    return { status: "cleared", files: same.length, kept: files.length - same.length, base };
  }

  /** Every path must be one of the session's tracked files in this checkout. */
  #owned(sessionId: string, root: string, paths: readonly string[]): string[] {
    const tracked = this.#tracker.files(sessionId);
    const own = new Set(tracked?.root === root ? tracked.files.map((file) => file.path) : []);
    const unique = [...new Set(paths)];
    const foreign = unique.filter((path) => !own.has(path));
    if (foreign.length)
      throw new Error(
        `Not changed by this chat, or already committed: ${foreign.slice(0, 3).join(", ")}${foreign.length > 3 ? "…" : ""}`,
      );
    return unique;
  }

  async #commit(
    root: string,
    paths: readonly string[],
    message: string,
  ): Promise<{ sha: string; branch: string | null }> {
    const status = await checkoutStatus(root, this.#run);
    const present = paths.filter((path) => status.has(path));
    if (!present.length) throw new Error("These files have no changes left to commit");
    const added = present.filter((path) => status.get(path) === "added");
    if (added.length) await this.#run(root, ["add", "--", ...added.map(literal)]);
    await this.#run(
      root,
      ["commit", "--only", "--message", message, "--", ...present.map(literal)],
      { timeout: 120_000 },
    );
    const sha = (await this.#run(root, ["rev-parse", "HEAD"])).trim();
    return { sha, branch: await this.#branch(root) };
  }

  async #describe(root: string, file: TrackedFile): Promise<SessionChangeFile> {
    const diff = await fileDiff(root, file.path, file.status, this.#run).catch(() => ({
      diff: "",
    }));
    return {
      path: file.path,
      status: file.status,
      added: file.added,
      removed: file.removed,
      ...(file.lineCountsUnavailable ? { lineCountsUnavailable: true } : {}),
      changedAt: file.changedAt,
      ...diff,
      ...(file.pullRequest ? { pullRequest: file.pullRequest } : {}),
    };
  }

  async #branch(root: string): Promise<string | null> {
    try {
      return (await this.#run(root, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim() || null;
    } catch {
      return null;
    }
  }

  /** The remote whose URL is this GitHub repository. */
  async #remote(root: string, repository: GitHubRepository): Promise<string> {
    const config = await this.#run(root, ["config", "--get-regexp", "^remote\\..*\\.url$"]).catch(
      () => "",
    );
    for (const line of config.split("\n")) {
      const match = /^remote\.(.+)\.url (.*)$/.exec(line.trim());
      const parsed = match ? parseGitHubRemote(match[2] ?? "") : null;
      if (match && parsed && repositoryKey(parsed) === repositoryKey(repository))
        return match[1] ?? "";
    }
    throw new Error("This repository has no GitHub remote to push to");
  }

  /** The default branch, from the checkout's remote if it knows, else from GitHub; null if neither. */
  async #defaultBranch(root: string, repository: GitHubRepository): Promise<string | null> {
    const local = await this.#localDefault(root, repository);
    if (local) return local;
    const token = await this.#credentials.token();
    return token ? await this.#gitHub.defaultBranch(token, repository).catch(() => null) : null;
  }

  /** The default branch as the checkout last heard it from its remote, without asking GitHub. */
  async #localDefault(root: string, repository: GitHubRepository): Promise<string | null> {
    try {
      const remote = await this.#remote(root, repository);
      const ref = (
        await this.#run(root, ["symbolic-ref", "--quiet", "--short", `refs/remotes/${remote}/HEAD`])
      ).trim();
      return ref.startsWith(`${remote}/`) ? ref.slice(remote.length + 1) : null;
    } catch {
      return null;
    }
  }

  #locked<T>(root: string, work: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(root) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(work);
    this.#locks.set(root, next);
    void next
      .catch(() => undefined)
      .finally(() => {
        if (this.#locks.get(root) === next) this.#locks.delete(root);
      });
    return next;
  }
}

async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const index = next++;
        results[index] = await work(items[index] as T);
      }
    }),
  );
  return results;
}

const exists = (file: string) =>
  stat(file).then(
    () => true,
    () => false,
  );
