import type { DaemonConnection } from "@concors/daemon-client";
import {
  PULL_REQUESTS_CAPABILITY,
  PULL_REQUEST_STATES_CAPABILITY,
  type PullRequestRepository,
  type PullRequestState as ListedState,
  type WorkspacePullRequests,
  type WorkspaceProject,
  type WorkspaceSnapshot,
} from "@concors/protocol";

/**
 * Open pull requests for every workspace on the connected machine, shared by the sidebar and the
 * Pull requests page. One request covers all workspaces; the daemon owns GitHub access and its
 * own per-repository cache, so this only decides when to ask. A failed refresh keeps the last
 * listing, and a reply for another machine state or folder layout is dropped. Open pull requests
 * are what the sidebar counts; merged and closed ones have their own stores, loaded only when
 * someone looks at them.
 */
export const pullRequestKey = (
  epoch: string,
  project: Pick<WorkspaceProject, "id" | "directory">,
) => JSON.stringify([epoch, project.id, project.directory]);

export interface PullRequestState {
  /** `unavailable`: disconnected, or the daemon predates pull requests. */
  readonly status: "unavailable" | "loading" | "listed" | "signed-out" | "error";
  /** Why pull requests are missing or stale. */
  readonly message: string | null;
  readonly viewer: string | null;
  readonly fetchedAt: number | null;
  readonly refreshing: boolean;
  readonly pagination: { readonly repository: string; readonly error: string | null } | null;
  readonly workspaces: ReadonlyMap<string, WorkspacePullRequests>;
}

export const unavailablePullRequests: PullRequestState = {
  status: "unavailable",
  message: null,
  viewer: null,
  fetchedAt: null,
  refreshing: false,
  pagination: null,
  workspaces: new Map(),
};

export function workspaceOpenCount(listing: WorkspacePullRequests | undefined): number {
  return listing?.repositories.reduce((sum, repository) => sum + repository.openCount, 0) ?? 0;
}

/** Workspaces can share a repository (a folder and one of its checkouts): count it once. */
export function totalOpenCount(workspaces: Iterable<WorkspacePullRequests>): number {
  const repositories = new Map<string, number>();
  for (const workspace of workspaces)
    for (const repository of workspace.repositories)
      repositories.set(repository.name.toLowerCase(), repository.openCount);
  let total = 0;
  for (const count of repositories.values()) total += count;
  return total;
}

const LISTED_TTL_MS = 60_000;
/** Signing in or a GitHub outage should clear soon after it is fixed. */
const RETRY_TTL_MS = 20_000;

function joinPages(
  first: PullRequestRepository["pullRequests"],
  rest: PullRequestRepository["pullRequests"],
) {
  const seen = new Set(first.map((item) => item.number));
  return [...first, ...rest.filter((item) => !seen.has(item.number))];
}

export class PullRequestStore {
  #connection: Pick<DaemonConnection, "state" | "workspace" | "requestPullRequests">;
  #state: PullRequestState = unavailablePullRequests;
  #listeners = new Set<() => void>();
  #pending: { keys: string } | null = null;
  #settled: { keys: string; expires: number } | null = null;
  #expanded = new WeakSet<PullRequestRepository>();
  readonly state: ListedState;
  constructor(
    connection: Pick<DaemonConnection, "state" | "workspace" | "requestPullRequests">,
    state: ListedState = "open",
  ) {
    this.#connection = connection;
    this.state = state;
  }
  getSnapshot = () => this.#state;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };
  #publish(state: PullRequestState) {
    this.#state = state;
    for (const listener of this.#listeners) listener();
  }

  /** The next refresh asks again, even within a minute of the last listing. */
  invalidate() {
    this.#pending = null;
    this.#settled = null;
    this.#expanded = new WeakSet();
  }

  #keepExpanded(
    workspaces: WorkspacePullRequests[],
    retained: ReadonlyMap<string, WorkspacePullRequests>,
  ) {
    const expanded = new Map<string, PullRequestRepository>();
    for (const listing of retained.values())
      for (const repository of listing.repositories)
        if (this.#expanded.has(repository)) expanded.set(repository.name.toLowerCase(), repository);
    if (!expanded.size) return workspaces;
    const refreshed = new Map<string, PullRequestRepository["pullRequests"]>();
    return workspaces.map((listing) => ({
      ...listing,
      repositories: listing.repositories.map((repository) => {
        const name = repository.name.toLowerCase();
        const previous = expanded.get(name);
        if (!previous || repository.error) return repository;
        const pullRequests =
          refreshed.get(name) ?? joinPages(repository.pullRequests, previous.pullRequests);
        refreshed.set(name, pullRequests);
        // The exhausted cursor cannot reach rows between a fresh first page and retained history.
        // Restart at the first page so Load more can fill the gap in GitHub's order.
        if (
          !previous.nextCursor &&
          repository.nextCursor &&
          pullRequests.length < repository.openCount
        )
          return repository;
        const current = {
          ...repository,
          pullRequests,
          nextCursor: previous.nextCursor,
        };
        this.#expanded.add(current);
        return current;
      }),
    }));
  }

  refresh(workspace: WorkspaceSnapshot, force = false) {
    if (this.#connection.state.status !== "ready" || !this.#connection.workspace) {
      // A reconnect keeps the last listing; the next workspace snapshot asks again.
      this.#pending = null;
      this.#settled = null;
      if (this.#state.refreshing || this.#state.pagination)
        this.#publish({ ...this.#state, refreshing: false, pagination: null });
      return;
    }
    const capabilities =
      this.#connection.state.status === "ready" ? this.#connection.state.daemon.capabilities : [];
    if (
      !capabilities?.includes(PULL_REQUESTS_CAPABILITY) ||
      (this.state !== "open" && !capabilities.includes(PULL_REQUEST_STATES_CAPABILITY))
    ) {
      this.#pending = null;
      this.#settled = null;
      if (this.#state !== unavailablePullRequests) this.#publish(unavailablePullRequests);
      return;
    }
    const current = workspace.projects.map((project) => pullRequestKey(workspace.epoch, project));
    const keys = JSON.stringify(current);
    if (this.#pending?.keys === keys && !force) return;
    if (!force && this.#settled?.keys === keys && this.#settled.expires > Date.now()) return;
    const request = { keys };
    this.#pending = request;
    // Closed or moved workspaces disappear at once rather than after the reply.
    const retained = new Map([...this.#state.workspaces].filter(([key]) => current.includes(key)));
    this.#publish({
      ...this.#state,
      status: this.#state.status === "unavailable" ? "loading" : this.#state.status,
      refreshing: true,
      pagination: null,
      workspaces: retained,
    });
    const settle = (state: Omit<PullRequestState, "refreshing" | "pagination">, ttl: number) => {
      if (this.#pending !== request) return;
      this.#pending = null;
      this.#settled = { keys, expires: Date.now() + ttl };
      this.#publish({ ...state, refreshing: false, pagination: null });
    };
    const fail = (message: string) =>
      settle(
        this.#state.status === "listed"
          ? { ...this.#state, message }
          : { ...unavailablePullRequests, status: "error", message },
        RETRY_TTL_MS,
      );
    this.#connection
      .requestPullRequests(
        {
          kind: "list",
          epoch: workspace.epoch,
          projects: workspace.projects.map((project) => ({
            projectId: project.id,
            directory: project.directory,
          })),
          ...(force ? { refresh: true } : {}),
          ...(this.state === "open" ? {} : { state: this.state, paginate: true }),
        },
        crypto.randomUUID(),
      )
      .then(({ outcome }) => {
        if (outcome.status === "listed")
          settle(
            {
              status: "listed",
              message: null,
              viewer: outcome.viewer,
              fetchedAt: outcome.fetchedAt,
              workspaces: new Map(
                (force ? outcome.workspaces : this.#keepExpanded(outcome.workspaces, retained)).map(
                  (listing) => [
                    pullRequestKey(workspace.epoch, {
                      id: listing.projectId,
                      directory: listing.directory,
                    }),
                    listing,
                  ],
                ),
              ),
            },
            LISTED_TTL_MS,
          );
        else if (outcome.status === "signed-out")
          settle(
            { ...unavailablePullRequests, status: "signed-out", message: outcome.message },
            RETRY_TTL_MS,
          );
        else
          fail(outcome.status === "error" ? outcome.message : "Unexpected reply from the machine.");
      })
      .catch((cause: unknown) =>
        fail(cause instanceof Error ? cause.message : "Could not load pull requests."),
      );
  }

  async loadMore(workspace: WorkspaceSnapshot, project: WorkspaceProject, repository: string) {
    if (this.#pending || this.state === "open") return;
    const key = pullRequestKey(workspace.epoch, project);
    const name = repository.toLowerCase();
    const current = this.#state.workspaces
      .get(key)
      ?.repositories.find((item) => item.name.toLowerCase() === name);
    const after = current?.nextCursor;
    if (!after) return;
    const request = {
      keys: JSON.stringify(workspace.projects.map((item) => pullRequestKey(workspace.epoch, item))),
    };
    this.#pending = request;
    this.#publish({ ...this.#state, pagination: { repository: name, error: null } });
    try {
      const { outcome } = await this.#connection.requestPullRequests(
        {
          kind: "list",
          epoch: workspace.epoch,
          projects: [{ projectId: project.id, directory: project.directory }],
          state: this.state,
          page: { repository: current.nextPageRepository ?? repository, after },
        },
        crypto.randomUUID(),
      );
      if (this.#pending !== request) return;
      if (outcome.status !== "listed")
        throw new Error(
          "message" in outcome ? outcome.message : "Unexpected reply from the machine.",
        );
      const page = outcome.workspaces
        .find(
          (listing) => listing.projectId === project.id && listing.directory === project.directory,
        )
        ?.repositories.find((item) => item.name.toLowerCase() === name);
      if (!page || page.error || page.nextCursor === after)
        throw new Error(
          page?.error ?? "GitHub did not return the next page. Try again or refresh.",
        );

      // An update can move a PR between pages while GitHub is paging by last activity.
      const pullRequests = joinPages(current.pullRequests, page.pullRequests);
      const workspaces = new Map(this.#state.workspaces);
      for (const [workspaceKey, listing] of workspaces) {
        const index = listing.repositories.findIndex((item) => item.name.toLowerCase() === name);
        const current = listing.repositories[index];
        if (!current) continue;
        const repositories = [...listing.repositories];
        repositories[index] = {
          ...current,
          openCount: page.openCount,
          pullRequests,
          nextCursor: page.nextCursor,
        };
        // Only the expanded repository keeps its pages during background refreshes.
        this.#expanded.add(repositories[index]);
        workspaces.set(workspaceKey, { ...listing, repositories });
      }
      this.#pending = null;
      this.#publish({ ...this.#state, workspaces, pagination: null });
    } catch (cause) {
      if (this.#pending !== request) return;
      this.#pending = null;
      const error = cause instanceof Error ? cause.message : "Could not load more pull requests.";
      this.#publish({ ...this.#state, pagination: { repository: name, error } });
    }
  }
}

const stores = new WeakMap<DaemonConnection, Map<ListedState, PullRequestStore>>();
export function pullRequestStore(connection: DaemonConnection, state: ListedState = "open") {
  let byState = stores.get(connection);
  if (!byState) {
    byState = new Map();
    stores.set(connection, byState);
  }
  let store = byState.get(state);
  if (!store) {
    store = new PullRequestStore(connection, state);
    byState.set(state, store);
  }
  return store;
}

/** After a merge, close or comment, every state's listing is out of date. */
export function invalidatePullRequests(connection: DaemonConnection) {
  for (const store of stores.get(connection)?.values() ?? []) store.invalidate();
}
