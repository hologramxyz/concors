import { realpath } from "node:fs/promises";
import { join } from "node:path";
import type {
  PullRequestState,
  MergeMethod,
  PullRequestDetail,
  PullRequestOperation,
  PullRequestRepository,
  PullRequestRequest,
  PullRequestResult,
  WorkspacePullRequests as WorkspaceListing,
} from "@concors/protocol";
import { GitHubCredentials } from "../github/credentials.ts";
import {
  fetchPullRequests,
  GitHubAuthError,
  type PullRequestListing,
  type RepositoryPullRequests,
} from "../github/pull-requests.ts";
import { gitHubRepository, repositoryKey, type GitHubRepository } from "../github/remotes.ts";
import { fetchPullRequestDetail, type PullRequestRecord } from "../github/pull-request-detail.ts";
import {
  closePullRequest,
  commentOnPullRequest,
  mergePullRequest,
} from "../github/pull-request-actions.ts";
import type { CreatePullRequestApi } from "../github/create-pull-request.ts";
import type { WorkspaceStore } from "../workspace/store.ts";
import { childRepositories, workTreeRoot } from "./repositories.ts";
import type { PullRequestAutomator } from "./pull-request-automation.ts";
import { heldBranches, readCheckout, type Checkout } from "./held-branches.ts";

/**
 * Open pull requests for the GitHub repositories in each workspace.
 *
 * A workspace inside a repository has that one repository; an ordinary folder has its direct
 * child repositories, one level deep, the same rule its icon follows. Several checkouts of one
 * repository count it once. Results are cached per repository for a minute, so every client and
 * every workspace sharing a repository costs GitHub one lookup.
 */
export interface WorkspaceCheckout {
  /** "" for the workspace folder itself, otherwise the child folder's name. */
  readonly folder: string;
  readonly repository: GitHubRepository;
}

export async function workspaceCheckouts(root: string): Promise<WorkspaceCheckout[]> {
  const top = await workTreeRoot(root);
  const folders = top ? [""] : await childRepositories(root);
  const checkouts = await Promise.all(
    folders.map(async (folder) => {
      const repository = await gitHubRepository(folder ? join(root, folder) : (top ?? root));
      return repository ? [{ folder, repository }] : [];
    }),
  );
  return checkouts.flat();
}

const CACHE_TTL_MS = 60_000;
/** An explicit refresh still reuses a result this fresh, so repeated clicks cost nothing. */
const REFRESH_FLOOR_MS = 5_000;
const MAX_REPOSITORIES = 90;
const SIGNED_OUT =
  "Sign in to GitHub on this machine to see pull requests: run `gh auth login`, or set GH_TOKEN.";
const REJECTED =
  "GitHub rejected this machine's credentials. Sign in again with `gh auth login`, or update GH_TOKEN.";

type Fetcher = (
  token: string,
  repositories: readonly GitHubRepository[],
  state: PullRequestState,
  after?: string,
) => Promise<PullRequestListing>;
/** One pull request on GitHub: read it, merge, close or comment by node ID. */
export interface PullRequestApi {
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
  readonly close: (token: string, id: string) => Promise<void>;
  readonly comment: (token: string, id: string, body: string) => Promise<void>;
}
export const gitHubPullRequests: PullRequestApi = {
  detail: (token, repository, number) => fetchPullRequestDetail(token, repository, number),
  merge: (token, id, method, head) => mergePullRequest(token, id, method, head),
  close: (token, id) => closePullRequest(token, id),
  comment: (token, id, body) => commentOnPullRequest(token, id, body),
};
/** Replaces the machine's GitHub token and api.github.com, for isolated acceptance tests. */
export interface GitHubSource {
  readonly token: () => Promise<string | null>;
  readonly fetch: Fetcher;
  readonly pullRequest?: PullRequestApi;
  readonly createPullRequest?: CreatePullRequestApi;
}
type Outcome = PullRequestResult["outcome"];
type List = Extract<PullRequestOperation, { kind: "list" }>;
type Action = Exclude<PullRequestOperation, { kind: "list" }>;

export class WorkspacePullRequests {
  #workspace: WorkspaceStore;
  #credentials: GitHubCredentials;
  #fetch: Fetcher;
  #api: PullRequestApi;
  #cache = new Map<
    string,
    { fetchedAt: number; result: Promise<RepositoryPullRequests & { viewer: string | null }> }
  >();
  /** Set once chats exist to send to; without it nothing is fixed or merged unasked. */
  automation: PullRequestAutomator | undefined;
  constructor(
    workspace: WorkspaceStore,
    credentials = new GitHubCredentials(),
    fetcher: Fetcher = (token, repositories, state, after) =>
      fetchPullRequests(token, repositories, fetch, state, after),
    api: PullRequestApi = gitHubPullRequests,
  ) {
    this.#workspace = workspace;
    this.#credentials = credentials;
    this.#fetch = fetcher;
    this.#api = api;
  }

  /** Something changed `owner/name`'s pull requests, so its listings are read again. */
  forget(repository: string): void {
    for (const state of ["open", "merged", "closed"])
      this.#cache.delete(`${state}:${repository.toLowerCase()}`);
  }

  async request(request: PullRequestRequest): Promise<PullRequestResult> {
    const reply = (outcome: PullRequestResult["outcome"]): PullRequestResult => ({
      type: "pull-request.result",
      requestId: request.requestId,
      outcome,
    });
    const operation = request.operation;
    try {
      if (this.#workspace.snapshot().epoch !== operation.epoch)
        throw new Error("Machine state changed. Reconnect before loading pull requests.");
      const token = await this.#credentials.token();
      if (!token) return reply({ status: "signed-out", message: SIGNED_OUT });
      return reply(
        operation.kind === "list"
          ? await this.#list(operation, token)
          : await this.#act(operation, token),
      );
    } catch (error) {
      if (error instanceof GitHubAuthError) {
        this.#credentials.invalidate();
        return reply({ status: "signed-out", message: REJECTED });
      }
      return reply({
        status: "error",
        message: error instanceof Error ? error.message : "Could not load pull requests.",
      });
    }
  }

  /** Detail, merge, close or comment, only for a repository that belongs to the workspace. */
  async #act(operation: Action, token: string): Promise<Outcome> {
    const root = await realpath(
      this.#workspace.fileDirectory(operation.projectId, operation.directory),
    );
    const checkout = (await workspaceCheckouts(root)).find(
      (checkout) => repositoryKey(checkout.repository) === operation.repository.toLowerCase(),
    );
    const repository = checkout?.repository;
    if (!checkout || !repository)
      throw new Error("This repository is no longer part of the workspace.");
    const automated = async (detail: PullRequestDetail): Promise<PullRequestDetail> =>
      this.automation
        ? {
            ...detail,
            automation: await this.automation.describe(
              repository,
              detail,
              join(root, checkout.folder),
              current.fork,
            ),
          }
        : detail;
    const current = await this.#api.detail(token, repository, operation.number);
    if (operation.kind === "detail") {
      if (current.detail.state === "open" && !current.fork)
        await this.automation?.enroll(
          repository,
          operation.number,
          current.detail.headBranch,
          join(root, checkout.folder),
        );
      // Looking at the page is also a moment to act, rather than waiting for the next round.
      const merged = await this.automation?.advance(token, repository, current);
      // It merged just now: what was read before still says open.
      const shown = merged
        ? await this.#api.detail(token, repository, operation.number).catch(() => current)
        : current;
      return { status: "detail", detail: await automated(shown.detail) };
    }
    if (operation.kind === "automate") {
      if (!this.automation) throw new Error("Update this machine to merge when checks pass.");
      if (current.detail.state !== "open")
        throw new Error(`This pull request is already ${current.detail.state}.`);
      await this.automation.set(token, repository, current, join(root, checkout.folder), operation);
      this.forget(repositoryKey(repository));
      const after = await this.#api
        .detail(token, repository, operation.number)
        .then((record) => record.detail)
        .catch(() => current.detail);
      return { status: "updated", action: "automated", detail: await automated(after) };
    }
    const { detail } = current;
    if (operation.kind !== "comment" && detail.state !== "open")
      throw new Error(`This pull request is already ${detail.state}.`);
    let action: "merged" | "closed" | "commented";
    if (operation.kind === "merge") {
      if (!detail.canMerge)
        throw new Error("This machine's GitHub account cannot merge into this repository.");
      if (!detail.mergeMethods.includes(operation.method))
        throw new Error("This repository does not allow that merge method.");
      await this.#api.merge(token, current.id, operation.method, operation.expectedHeadSha);
      action = "merged";
    } else if (operation.kind === "close") {
      if (!detail.canClose)
        throw new Error("This machine's GitHub account cannot close this pull request.");
      if (operation.comment) await this.#api.comment(token, current.id, operation.comment);
      await this.#api.close(token, current.id);
      action = "closed";
    } else {
      await this.#api.comment(token, current.id, operation.body);
      action = "commented";
    }
    // Counts change at once rather than after the minute-long cache expires.
    this.forget(repositoryKey(repository));
    // The change already happened on GitHub; a failed re-read must not report it as failed, or a
    // retry would post a closing comment twice. Fall back to what the change implies.
    const after = await this.#api
      .detail(token, repository, operation.number)
      .then((record) => record.detail)
      .catch(() =>
        action === "commented"
          ? detail
          : ({ ...detail, state: action === "merged" ? "merged" : "closed" } as const),
      );
    // Merged or closed by hand: the switches end with it, and so does a message still queued.
    if (after.state !== "open")
      await this.automation?.advance(token, repository, { ...current, detail: after });
    return { status: "updated", action, detail: await automated(after) };
  }

  async #list(
    { projects, refresh = false, state = "open", page }: List,
    token: string,
  ): Promise<Outcome> {
    if (page && (state === "open" || projects.length !== 1))
      throw new Error("Choose one workspace and a history tab to load more pull requests.");
    const target = page?.repository.toLowerCase();
    const workspaces = (
      await Promise.all(
        projects.map(async ({ projectId, directory }) => {
          try {
            const requested = this.#workspace.fileDirectory(projectId, directory);
            const root = await realpath(requested);
            return [
              {
                projectId,
                directory: requested,
                root,
                checkouts: (await workspaceCheckouts(root)).filter(
                  ({ repository }) => !target || repositoryKey(repository) === target,
                ),
              },
            ];
          } catch {
            // A closed workspace or missing folder has nothing to list.
            return [];
          }
        }),
      )
    ).flat();
    const unique = new Map<string, GitHubRepository>();
    for (const { checkouts } of workspaces)
      for (const { repository } of checkouts) unique.set(repositoryKey(repository), repository);
    if (target && !unique.has(target))
      throw new Error("This repository is no longer part of the workspace.");
    const [results, held] = await Promise.all([
      this.#load([...unique].slice(0, MAX_REPOSITORIES), token, refresh, state, page?.after),
      state === "open" ? this.#held(workspaces) : null,
    ]);
    const pageError = target && results.get(target)?.error;
    if (pageError) throw new Error(pageError);
    let viewer: string | null = null;
    const listings: WorkspaceListing[] = workspaces.map(
      ({ projectId, directory, root, checkouts }) => {
        const repositories = new Map<string, PullRequestRepository>();
        for (const { folder, repository } of checkouts) {
          const key = repositoryKey(repository);
          const existing = repositories.get(key);
          const result = results.get(key);
          const branches = held?.(root, folder);
          const numbers = (result?.pullRequests ?? [])
            .filter(
              ({ number, branch }) =>
                branches?.has(branch) && (result?.traceable?.includes(number) ?? true),
            )
            .map(({ number }) => number);
          // Listing is how the machine learns of a pull request a chat opened: fixing starts here.
          if (this.automation && result)
            for (const { number, branch } of result.pullRequests)
              if (numbers.includes(number))
                void this.automation
                  .enroll(repository, number, branch, join(root, folder))
                  .catch(() => undefined);
          if (existing) {
            existing.folders.push(folder);
            // Two checkouts of one repository in a folder hold what either does.
            if (existing.held) existing.held = [...new Set([...existing.held, ...numbers])];
            continue;
          }
          viewer ??= result?.viewer ?? null;
          repositories.set(key, {
            name: result?.name ?? `${repository.owner}/${repository.name}`,
            url: result?.url ?? `https://github.com/${repository.owner}/${repository.name}`,
            folders: [folder],
            openCount: result?.openCount ?? 0,
            pullRequests: result?.pullRequests ?? [],
            error: result ? result.error : "Not loaded: too many repositories in open workspaces.",
            permission: result?.permission ?? null,
            nextCursor: result?.nextCursor,
            ...(held ? { held: numbers } : {}),
          });
        }
        return { projectId, directory, repositories: [...repositories.values()] };
      },
    );
    return { status: "listed", viewer, fetchedAt: Date.now(), state, workspaces: listings };
  }

  /** Reads the local branches of every checkout, once each, and says which a project's folder holds. */
  async #held(workspaces: readonly { root: string; checkouts: readonly WorkspaceCheckout[] }[]) {
    const reads = new Map<string, Promise<Checkout | null>>();
    for (const { root, checkouts } of workspaces)
      for (const { folder } of checkouts) {
        const path = join(root, folder);
        if (!reads.has(path)) reads.set(path, readCheckout(path));
      }
    const read = new Map<string, Checkout | null>();
    for (const [path, checkout] of reads) read.set(path, await checkout);
    const projects = new Set(
      workspaces.flatMap(({ root, checkouts }) =>
        checkouts.flatMap(({ folder }) => (folder ? [] : [read.get(root)?.root ?? root])),
      ),
    );
    return (root: string, folder: string): ReadonlySet<string> => {
      const checkout = read.get(join(root, folder));
      // A repository opened as a project is that project's, not also the folder's around it.
      if (!checkout || (folder && projects.has(checkout.root))) return new Set();
      return heldBranches(checkout, projects);
    };
  }

  /** Cached per state and repository, so each listing of a repository costs GitHub one lookup. */
  async #load(
    listed: [string, GitHubRepository][],
    token: string,
    refresh: boolean,
    state: PullRequestState,
    after?: string,
  ) {
    const repositories = listed.map(
      ([key, repository]) => [`${state}:${key}`, repository] as [string, GitHubRepository],
    );
    const now = Date.now();
    for (const [key, entry] of this.#cache)
      if (now - entry.fetchedAt > CACHE_TTL_MS) this.#cache.delete(key);
    const results = new Map<string, Promise<RepositoryPullRequests & { viewer: string | null }>>();
    const stale: [string, GitHubRepository][] = [];
    for (const [key, repository] of repositories) {
      const cached = after === undefined ? this.#cache.get(key) : undefined;
      if (cached && now - cached.fetchedAt <= (refresh ? REFRESH_FLOOR_MS : CACHE_TTL_MS))
        results.set(key, cached.result);
      else stale.push([key, repository]);
    }
    if (stale.length) {
      const batch = this.#fetch(
        token,
        stale.map(([, repository]) => repository),
        state,
        after,
      );
      stale.forEach(([key], index) => {
        const entry = {
          fetchedAt: now,
          result: batch.then(({ viewer, repositories: listed }) => {
            const result = listed[index];
            if (!result) throw new Error("GitHub returned an incomplete listing.");
            return { ...result, viewer };
          }),
        };
        // Continuations are tied to the client’s cursor, separate from the first-page cache.
        if (after === undefined) this.#cache.set(key, entry);
        results.set(key, entry.result);
        // Failures are reported to this request and retried by the next one, never cached.
        entry.result.catch(() => {
          if (this.#cache.get(key) === entry) this.#cache.delete(key);
        });
      });
    }
    return new Map(
      await Promise.all(
        [...results].map(
          async ([key, result]) => [key.slice(state.length + 1), await result] as const,
        ),
      ),
    );
  }
}
