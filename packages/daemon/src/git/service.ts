import { randomUUID } from "node:crypto";
import { lstat, realpath, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import type {
  GitOperation,
  GitRequest,
  GitResult,
  GitReviewScope,
  GitState,
} from "@concors/protocol";
import { GitHubCredentials } from "../github/credentials.ts";
import {
  gitHubCreatePullRequest,
  type CreatePullRequestApi,
} from "../github/create-pull-request.ts";
import { GitHubAuthError } from "../github/graphql.ts";
import { gitHubRepository, parseGitHubRemote, repositoryKey } from "../github/remotes.ts";
import { childRepositories, workTreeRoot } from "../projects/repositories.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import { reviewFiles, reviewPatch } from "./review.ts";
import { tryGit } from "./run.ts";
import { commit, push } from "./ship.ts";
import { emptyTree, snapshotWorkTree, type ObjectStore, type Snapshot } from "./snapshot.ts";
import { baseBranch, readGitState } from "./state.ts";
import { TurnSnapshots } from "./turns.ts";

/**
 * A chat's changes and the three steps that ship them, for the repository its folder is in.
 *
 * Reading never writes to the repository: the work tree is copied into a tree in a folder of the
 * daemon's, compared, and thrown away. Commit and push are Git's own, on the machine's
 * credentials; a pull request is opened with the GitHub token pull requests are read with.
 */
type Outcome = GitResult["outcome"];
const SIGNED_OUT =
  "Sign in to GitHub on this machine to open pull requests: run `gh auth login`, or set GH_TOKEN.";
const REJECTED =
  "GitHub rejected this machine's credentials. Sign in again with `gh auth login`, or update GH_TOKEN.";

export const gitReviewDirectory = (attachments: string) =>
  basename(attachments) === "attachments"
    ? join(dirname(attachments), "git-review")
    : attachments + "-git-review";

export class ChatGit {
  readonly turns: TurnSnapshots;
  readonly #workspace: WorkspaceStore;
  readonly #credentials: GitHubCredentials;
  readonly #api: CreatePullRequestApi;
  readonly #directory: string;
  readonly #created: (repository: string) => void;
  /** Commits and pushes in one repository run one at a time. */
  readonly #queues = new Map<string, Promise<unknown>>();
  #closed = false;

  constructor(
    workspace: WorkspaceStore,
    options: {
      credentials?: GitHubCredentials;
      api?: CreatePullRequestApi;
      /** A pull request was opened in `owner/name`, so cached listings of it are stale. */
      created?: (repository: string) => void;
    } = {},
  ) {
    this.#workspace = workspace;
    this.#credentials = options.credentials ?? new GitHubCredentials();
    this.#api = options.api ?? gitHubCreatePullRequest();
    this.#created = options.created ?? (() => undefined);
    this.#directory = gitReviewDirectory(workspace.attachmentsDirectory);
    this.turns = new TurnSnapshots(this.#directory);
  }

  /**
   * Lets a commit or push that has begun finish, and starts no other. The daemon exits once it
   * has closed, which would cut one off between its steps and close the pipe a hook writes to,
   * leaving files staged, or a new branch, with nothing committed. Not for ever: an updated host
   * waits for this one to stop (`stopSessionHost`), and gives up after a little longer than this.
   */
  async close(wait = 30_000): Promise<void> {
    this.#closed = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.all([
      this.turns.close(Math.min(wait, 2000)),
      Promise.race([
        Promise.all([...this.#queues.values()].map((queued) => queued.catch(() => undefined))),
        new Promise((resolve) => (timer = setTimeout(resolve, wait))),
      ]),
    ]);
    clearTimeout(timer);
  }

  async request(request: GitRequest): Promise<GitResult> {
    const reply = (outcome: Outcome): GitResult => ({
      type: "git.result",
      requestId: request.requestId,
      outcome,
    });
    const operation = request.operation;
    try {
      if (this.#workspace.snapshot().epoch !== operation.epoch)
        throw new Error("Machine state changed. Reconnect before reviewing changes.");
      const top = await this.#repository(operation);
      if (!top) return reply({ status: "no-repository" });
      const session = "sessionId" in operation ? operation.sessionId : undefined;
      const state = async () =>
        this.#counted(
          top,
          await readGitState(top, !!session && !!(await this.turns.latest(session, top))),
        );
      switch (operation.kind) {
        case "status":
          return reply({ status: "status", state: await state() });
        case "changes":
        case "diff":
          return reply(await this.#review(top, operation));
        case "commit": {
          const paths =
            operation.paths &&
            (await this.#whole(top, operation.paths, operation.scope, operation.sessionId));
          const sha = await this.#serial(top, () =>
            commit(top, operation.message, paths, operation.branch),
          );
          return reply({ status: "committed", sha, state: await state() });
        }
        case "push":
          await this.#serial(top, () => push(top));
          return reply({ status: "pushed", state: await state() });
        case "create-pull-request":
          return reply(await this.#createPullRequest(top, operation));
      }
    } catch (error) {
      if (error instanceof GitHubAuthError) {
        this.#credentials.invalidate();
        return reply({ status: "signed-out", message: REJECTED });
      }
      const message = error instanceof Error ? error.message : "";
      return reply({ status: "error", message: (message || "Git failed.").slice(0, 1000) });
    }
  }

  /** The repository the request is about, only ever inside one of the project's folders. */
  async #repository(operation: GitOperation): Promise<string | null> {
    const root = await realpath(
      this.#workspace.fileDirectory(operation.projectId, operation.directory),
    );
    if (!operation.folder) return workTreeRoot(root);
    if (!(await childRepositories(root)).includes(operation.folder))
      throw new Error("This repository is no longer part of the workspace.");
    return workTreeRoot(join(root, operation.folder));
  }

  /**
   * The count a person sees beside the uncommitted review must be its number of rows. Git's
   * status lists a rename as a removal and an addition, and a file moved on disk as two files;
   * the review pairs both into one row. Fewer than two entries cannot hold a pair.
   */
  async #counted(top: string, state: GitState): Promise<GitState> {
    if (state.uncommitted < 2) return state;
    const scratch = join(this.#directory, `review-${randomUUID()}`);
    const store = { directory: scratch };
    try {
      const before = await this.#before(top, "uncommitted", undefined, store);
      if (!before) return state;
      const review = await reviewFiles(top, store, before, await snapshotWorkTree(top, store));
      // A list cut short has no count of its own.
      return review.truncated ? state : { ...state, uncommitted: review.files.length };
    } catch {
      // Git's own count stands: a commit or push that worked must not be reported as failed.
      return state;
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /**
   * The chosen files, with the old name of each one the review they were chosen in shows as
   * renamed: a rename is one row to choose, and committing only its new name would leave the old
   * file's removal behind. The review's own baseline decides what is a rename, so nothing the
   * person was not shown is added.
   */
  async #whole(
    top: string,
    paths: readonly string[],
    scope: GitReviewScope = "uncommitted",
    sessionId?: string,
  ): Promise<string[]> {
    const scratch = join(this.#directory, `review-${randomUUID()}`);
    const store = { directory: scratch, alternates: [this.turns.store.directory] };
    try {
      const before = await this.#before(top, scope, sessionId, store);
      if (!before) return [...paths];
      const { files } = await reviewFiles(top, store, before, await snapshotWorkTree(top, store));
      const chosen = new Set(paths);
      for (const file of files) {
        if (!file.from || !chosen.has(file.path)) continue;
        // A folder now stands where the old file was: naming it would commit everything inside.
        const replaced = await lstat(join(top, file.from)).then(
          () => true,
          () => false,
        );
        if (!replaced) chosen.add(file.from);
      }
      return [...chosen];
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  #serial<T>(top: string, task: () => Promise<T>): Promise<T> {
    const run = (this.#queues.get(top) ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => {
        // Also one that was waiting its turn when closing began.
        if (this.#closed) throw new Error("This machine is shutting down. Try again in a moment.");
        return task();
      });
    this.#queues.set(top, run);
    void run
      .catch(() => undefined)
      .finally(() => {
        if (this.#queues.get(top) === run) this.#queues.delete(top);
      });
    return run;
  }

  /** What `scope` compares the work tree with; null when the chat has no turn here. */
  async #before(
    top: string,
    scope: GitReviewScope,
    sessionId: string | undefined,
    store: ObjectStore,
  ): Promise<Snapshot | null> {
    if (scope === "last-turn") return sessionId ? this.turns.latest(sessionId, top) : null;
    const head = await tryGit(top, ["rev-parse", "--verify", "-q", "HEAD^{commit}"]);
    if (!head) return { tree: await emptyTree(top, store), large: [] };
    if (scope === "uncommitted") return { tree: head, large: [] };
    const state = await readGitState(top);
    const base = await baseBranch(top, state.remote);
    const fork = base && (await tryGit(top, ["merge-base", base.ref, "HEAD"]));
    // Without a base branch to leave, the branch's own changes are only the uncommitted ones.
    return { tree: fork || head, large: [] };
  }

  async #review(
    top: string,
    operation: Extract<GitOperation, { kind: "changes" | "diff" }>,
  ): Promise<Outcome> {
    // Thrown away afterwards: a review leaves nothing behind, in the repository or here.
    const scratch = join(this.#directory, `review-${randomUUID()}`);
    const store = { directory: scratch, alternates: [this.turns.store.directory] };
    try {
      const before = await this.#before(top, operation.scope, operation.sessionId, store);
      if (!before) return { status: "no-turn" };
      const after = await snapshotWorkTree(top, store);
      if (operation.kind === "changes")
        return {
          status: "changes",
          scope: operation.scope,
          ...(await reviewFiles(top, store, before, after)),
        };
      const { files } = await reviewFiles(top, store, before, after);
      const file = files.find((item) => item.path === operation.path);
      if (!file) throw new Error("This file has no changes to show any more.");
      return {
        status: "diff",
        path: file.path,
        ...(await reviewPatch(top, store, before, after, file.path, file.from)),
      };
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  async #createPullRequest(
    top: string,
    operation: Extract<GitOperation, { kind: "create-pull-request" }>,
  ): Promise<Outcome> {
    const state = await readGitState(top);
    const target = await gitHubRepository(top);
    if (!target) throw new Error("This repository has no remote on github.com.");
    if (!state.branch) throw new Error("No branch is checked out to open a pull request from.");
    if (!state.upstream || state.upstream.ahead > 0)
      throw new Error("Push this branch before opening a pull request.");
    // As configured, before any `insteadOf` rewrite: the address that names the repository.
    // A remote may push somewhere other than where it fetches from; the branch is where it pushed.
    const url =
      (await tryGit(top, ["config", "--get", `remote.${state.upstream.remote}.pushurl`])) ||
      (await tryGit(top, ["config", "--get", `remote.${state.upstream.remote}.url`]));
    const source = url ? parseGitHubRemote(url) : null;
    if (!source) throw new Error("This branch is not pushed to github.com.");
    const token = await this.#credentials.token();
    if (!token) return { status: "signed-out", message: SIGNED_OUT };
    const repository = await this.#api.repository(token, target);
    const base = operation.base ?? repository.defaultBranch;
    if (!base) throw new Error("This repository has no default branch. Choose a base branch.");
    const fork = repositoryKey(source) !== repositoryKey(target);
    if (!fork && state.upstream.branch === base)
      throw new Error(
        `This branch is ${base}, the branch pull requests merge into. Commit to a new branch first.`,
      );
    const created = await this.#api.create(token, {
      repositoryId: repository.id,
      base,
      head: fork ? `${source.owner}:${state.upstream.branch}` : state.upstream.branch,
      title: operation.title,
      body: operation.body ?? "",
      draft: operation.draft ?? false,
    });
    const name = `${target.owner}/${target.name}`;
    this.#created(name);
    return { status: "pull-request-created", repository: name, ...created };
  }
}
