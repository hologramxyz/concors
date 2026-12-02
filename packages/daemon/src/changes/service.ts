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
import { checkoutStatus, fileDiff, literal, runGit, type GitRun } from "./git.ts";
import type { SessionChangeTracker, TrackedFile } from "./tracker.ts";

/**
 * Answers `changes.request`: a session's changed files with their diffs, and turning exactly
 * those files into a commit or a pull request.
 *
 * A commit names its paths (`git commit --only`), so whatever else is staged or changed in the
 * shared folder stays as it was. Committing on a new branch switches the folder to it with
 * `git switch -c`, which keeps every other session's uncommitted edits in place: the folder's
 * files do not change, so servers and tools running there carry on. A pull request pushes the
 * branch to the checkout's GitHub remote and opens one into the default branch, with the
 * machine's own GitHub sign-in, as the Pull requests page reads them.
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
    return this.#locked(root, async () => {
      const paths = this.#owned(agent.id, root, operation.paths);
      if (operation.kind === "commit") {
        const { sha, branch } = await this.#commit(
          root,
          paths,
          operation.message,
          operation.branch,
        );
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
      if (operation.branch === base)
        throw new Error(`Pick a new branch name: a pull request cannot come from ${base} itself`);
      const { sha } = await this.#commit(root, paths, operation.message, operation.branch);
      this.#tracker.forget(agent.id, paths);
      await this.#tracker.reconcile(root);
      await this.#run(
        root,
        ["push", "--set-upstream", remote, `${operation.branch}:${operation.branch}`],
        {
          timeout: 120_000,
        },
      );
      const pull = await this.#gitHub.create(token, repository, {
        title: operation.title,
        body: operation.body,
        head: operation.branch,
        base,
      });
      return {
        status: "pull-request",
        sha,
        branch: operation.branch,
        number: pull.number,
        url: pull.url,
        created: pull.created,
        repository: { owner: repository.owner, name: repository.name },
      };
    });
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
    branch: string | undefined,
  ): Promise<{ sha: string; branch: string | null }> {
    const status = await checkoutStatus(root, this.#run);
    const present = paths.filter((path) => status.has(path));
    if (!present.length) throw new Error("These files have no changes left to commit");
    const current = await this.#branch(root);
    if (branch && branch !== current) {
      await this.#run(root, ["check-ref-format", "--branch", branch]);
      // Keeps the working folder exactly as it is; only the branch it is on changes.
      await this.#run(root, ["switch", "--create", branch]);
    }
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
      changedAt: file.changedAt,
      ...diff,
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
