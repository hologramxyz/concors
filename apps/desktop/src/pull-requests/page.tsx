import { CompactLayoutContext } from "@/components/compact-layout";
import { MachineScope } from "@/machines/fleet";
import { useFleet } from "@/machines/fleet-context";
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ChevronDown,
  CircleCheck,
  CircleDot,
  CircleX,
  FolderOpen,
  Folders,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  RefreshCw,
  X,
} from "lucide-react";
import { cn } from "cn";
import {
  PULL_REQUESTS_CAPABILITY,
  PULL_REQUEST_ACTIONS_CAPABILITY,
  PULL_REQUEST_STATES_CAPABILITY,
  type PullRequest,
  type PullRequestRepository,
  type PullRequestState,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TeamHeader } from "@/team/parts";
import { TeamHeaderLeadingContext } from "@/team/state";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { ProjectImage } from "@/workspace/project-image";
import { PageMenu, type PageOption } from "@/components/page-menu";
import { projectIconKey } from "@/workspace/project-icons";
import { useProjectIcons } from "@/workspace/use-project-icons";
import { PullRequestView } from "./detail";
import { shortAge } from "@/lib/format-date";
import {
  byOpenCount,
  checksLabel,
  foldersLabel,
  repositoryLabel,
  reviewLabel,
  rowActions,
} from "./labels";
import { invalidatePullRequests, totalOpenCount, workspaceOpenCount } from "./store";
import { QuickAction } from "./quick-action";
import { useInventory } from "./inventory";
import type { PullRequestTarget, PullRequestsView } from "./view";

const states = [
  {
    state: "open",
    label: "Open",
    Icon: GitPullRequest,
    tone: "text-emerald-600 dark:text-emerald-500",
  },
  {
    state: "merged",
    label: "Merged",
    Icon: GitMerge,
    tone: "text-violet-600 dark:text-violet-400",
  },
  { state: "closed", label: "Closed", Icon: GitPullRequestClosed, tone: "text-destructive" },
] as const;

/**
 * Pull requests in the GitHub repositories of every workspace, or of one workspace or repository,
 * grouped by workspace then repository: open ones by default, merged or closed on request. Open
 * rows can be merged or closed in place; opening one shows its details. The machine's own GitHub
 * sign-in is used, so a signed-out machine explains how to sign in instead of listing anything.
 */
export function PullRequestsPage({
  workspace,
  connected,
  connectionFailed,
  canOpenFolder,
  onOpenFolder,
  view,
  scrollContainer,
  onNavigate,
  sidebarToggle,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  connectionFailed: boolean;
  canOpenFolder: boolean;
  onOpenFolder: (mode: "open" | "clone", trigger?: HTMLElement | null) => void;
  view: PullRequestsView;
  scrollContainer: RefObject<HTMLElement | null>;
  onNavigate: (view: PullRequestsView) => void;
  sidebarToggle?: ReactNode;
}) {
  const compact = useContext(CompactLayoutContext);
  const connection = useContext(TerminalConnectionContext);
  const open = useInventory(workspace);
  const state = useInventory(workspace, view.state);
  const icons = useProjectIcons(workspace);
  const [mine, setMine] = useState(false);
  const [quick, setQuick] = useState<{
    target: PullRequestTarget;
    action: "merge" | "close";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const bodyScroll = useRef<HTMLDivElement>(null);
  const listScrollTop = useRef(0);
  const restoreListScroll = useRef(false);
  const target = view.pullRequest;
  useLayoutEffect(() => {
    const container = bodyScroll.current ?? scrollContainer.current;
    if (!container) return;
    // Detail replaces the list in the same scroll container, which can clamp the offset.
    if (target || restoreListScroll.current)
      container.scrollTo({ top: target ? 0 : listScrollTop.current, behavior: "instant" });
    restoreListScroll.current = false;
  }, [scrollContainer, target]);
  const fleet = useFleet();
  const origin = (item: PullRequestTarget) =>
    fleet?.sources.find((s) => s.host.machineId === item.machine);
  const source = target ? origin(target) : undefined;
  const quickSource = quick ? origin(quick.target) : undefined;
  const capabilities =
    connection?.state.status === "ready" ? connection.state.daemon.capabilities : undefined;
  const supported =
    state.status === "listed" ||
    (!!capabilities?.includes(PULL_REQUESTS_CAPABILITY) &&
      (view.state === "open" || capabilities.includes(PULL_REQUEST_STATES_CAPABILITY)));
  const changed = () => {
    for (const entry of fleet?.sources ?? [])
      if (entry.connection.transport) invalidatePullRequests(entry.connection.transport);
    if (!fleet && connection) invalidatePullRequests(connection);
    open.refresh();
    if (view.state !== "open") state.refresh();
  };
  const listings = state.projects.flatMap((row) =>
    row.listing?.repositories.length ? [{ ...row, listing: row.listing }] : [],
  );
  const filterRow = state.projects.find(
    (row) =>
      row.key === view.projectId ||
      (row.source?.host.machineId === fleet?.focused && row.project.id === view.projectId),
  );
  const filtered = filterRow?.project;
  const repository = filtered ? view.repository : null;
  const shown = (filtered ? listings.filter((item) => item.project === filtered) : listings).map(
    (row) => ({
      ...row,
      repositories: byOpenCount(row.listing.repositories).filter(
        (item) => !repository || item.name.toLowerCase() === repository.toLowerCase(),
      ),
    }),
  );
  const filter = (projectId: string | null, repository: string | null = null) =>
    onNavigate({ ...view, projectId, repository, pullRequest: null });
  if (target)
    return (
      <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
        <div className="flex h-full min-h-0 flex-col">
          {!compact && (
            <TeamHeader
              icon={<GitPullRequest className="size-4 text-muted-foreground" />}
              title="Pull requests"
            />
          )}
          <div ref={bodyScroll} className="min-h-0 flex-1 overflow-y-auto">
            <MachineScope source={source}>
              <PullRequestView
                key={JSON.stringify(target)}
                workspace={target.machine ? (source?.connection.workspace ?? null) : workspace}
                target={target}
                onBack={() => {
                  restoreListScroll.current = true;
                  onNavigate({ ...view, pullRequest: null });
                }}
                onChanged={changed}
              />
            </MachineScope>
          </div>
        </div>
      </TeamHeaderLeadingContext.Provider>
    );
  const total = totalOpenCount(listings.map((item) => item.listing));
  const visible = (repository: PullRequestRepository) =>
    mine
      ? repository.pullRequests.filter((pullRequest) => pullRequest.mine)
      : repository.pullRequests;
  const listed = state.status === "listed";
  const online = connected || fleet?.sources.some((entry) => entry.canEdit);
  // Asked of the open list, which the filters below do not change: nothing to filter or refresh
  // yet, and the merged and closed lists would only say the same thing.
  const noRepositories =
    open.status === "listed" &&
    ![...open.workspaces.values()].some((listing) => listing.repositories.length);
  const showStates =
    (listed || (connected && !!capabilities?.includes(PULL_REQUESTS_CAPABILITY))) &&
    !noRepositories;
  const showMine = listed && (listings.length > 0 || !!filtered) && !!state.viewer;
  const workspaces: PageOption[] = [
    { value: "all", label: "All projects", icon: <Folders />, count: total },
  ];
  for (const { project, key, label, listing, snapshot } of state.projects) {
    // A workspace opened from the sidebar can have no listings in the selected state.
    if (project !== filtered && !listing?.repositories.length) continue;
    const icon = icons.get(projectIconKey(snapshot.epoch, project));
    workspaces.push({
      value: key,
      label,
      count: workspaceOpenCount(listing),
      icon: (
        <ProjectImage
          key={icon?.source ?? "fallback"}
          source={icon?.source ?? null}
          isGit={icon?.isGit ?? false}
          name={project.name}
          size={16}
        />
      ),
    });
  }
  const loadingMore = state.pagination !== null && state.pagination.error === null;
  const paginationBusy = state.refreshing || loadingMore;
  return (
    <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
      <div className="flex h-full min-h-0 flex-col">
        {!compact && (
          <TeamHeader
            icon={<GitPullRequest className="size-4 text-muted-foreground" />}
            title="Pull requests"
          />
        )}
        <div ref={bodyScroll} data-pull-request-list="" className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-3 py-4 sm:px-6 sm:py-6">
            <div className="flex flex-wrap items-center gap-2">
              <p className="mr-auto text-ui text-muted-foreground">
                Pull requests in your projects&rsquo; GitHub repositories.
              </p>
              {listed && (
                <PageMenu
                  label="Project"
                  value={filterRow?.key ?? "all"}
                  options={workspaces}
                  onChange={(id) => {
                    bodyScroll.current?.scrollTo({ top: 0 });
                    filter(id === "all" ? null : id);
                  }}
                />
              )}
              {listed && !noRepositories && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={state.refresh}
                  disabled={paginationBusy}
                >
                  <RefreshCw className={cn("size-3.5", state.refreshing && "animate-spin")} />
                  Refresh
                </Button>
              )}
            </div>
            {showStates && (
              <div className="mobile-hit-gap-below mt-5 flex flex-wrap items-center gap-2">
                <div
                  role="tablist"
                  aria-label="Pull request state"
                  className="inline-flex rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))] border bg-muted/50 p-0.5"
                >
                  {states.map(({ state: option, label, Icon, tone }) => {
                    const count =
                      option === "open"
                        ? open.status === "listed"
                          ? totalOpenCount(open.workspaces.values())
                          : null
                        : option === view.state && listed
                          ? total
                          : null;
                    return (
                      <button
                        key={option}
                        type="button"
                        role="tab"
                        aria-selected={view.state === option}
                        onClick={() => {
                          setNotice(null);
                          onNavigate({ ...view, state: option, pullRequest: null });
                        }}
                        className={cn(
                          "mobile-hit-area flex h-7 items-center gap-1.5 rounded-md px-2.5 text-ui",
                          view.state === option
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Icon className={cn("size-3.5", tone)} aria-hidden="true" />
                        {label}
                        {count !== null && (
                          <span className="text-xs tabular-nums opacity-70">{count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {showMine && (
                  <button
                    type="button"
                    aria-pressed={mine}
                    onClick={() => setMine(!mine)}
                    className={cn(
                      "mobile-hit-area ml-auto flex h-7 shrink-0 items-center rounded-md border px-2.5 text-ui max-sm:h-8.5 max-sm:rounded-[calc(var(--radius-md)+(0.125rem+1px)*var(--concentric))]",
                      mine
                        ? "border-foreground/20 bg-muted"
                        : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                    )}
                  >
                    <span className="sm:hidden">Yours</span>
                    <span className="hidden sm:inline">Opened by you</span>
                  </button>
                )}
              </div>
            )}
            {listed && filtered && repository && (
              <button
                type="button"
                aria-label={`Show every repository in ${filtered.name}`}
                onClick={() => filter(filterRow?.key ?? null)}
                className="mobile-hit-area mt-3 flex h-7 max-w-full items-center gap-1.5 self-start rounded-md border border-foreground/20 bg-muted px-2.5 text-ui"
              >
                <span className="truncate">
                  {repositoryLabel(
                    repository,
                    listings.flatMap((item) =>
                      item.listing.repositories.map((entry) => entry.name),
                    ),
                  )}
                </span>
                <X className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            )}
            {notice && (
              <p role="status" className="mt-4 text-ui text-muted-foreground">
                {notice}
              </p>
            )}
            {listed && state.message && (
              <p role="status" className="mt-4 text-ui text-muted-foreground">
                Showing the last loaded pull requests. {state.message}
              </p>
            )}
            {!online ? (
              // Still connecting says nothing: the machine is usually here a moment later.
              connectionFailed && <Status>Connect to a machine to see its pull requests.</Status>
            ) : !supported ? (
              <Status>
                {view.state === "open"
                  ? "Update the daemon on this machine to see pull requests."
                  : `Update the daemon on this machine to see ${view.state} pull requests.`}
              </Status>
            ) : state.status === "signed-out" ? (
              <Empty title="Sign in to GitHub on this machine">
                {state.message}
                <code className="mt-3 block rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground select-all">
                  gh auth login
                </code>
              </Empty>
            ) : state.status === "error" ? (
              <Empty title="Could not load pull requests">
                {state.message}
                <Button className="mt-4" variant="outline" onClick={state.refresh}>
                  Try again
                </Button>
              </Empty>
            ) : state.status !== "listed" ? (
              <Status>Loading pull requests…</Status>
            ) : !shown.some((item) => item.repositories.length) ? (
              <Empty
                title={
                  filtered
                    ? `No GitHub repositories in ${filtered.name}`
                    : "No GitHub repositories yet"
                }
              >
                Open a GitHub repository to see its pull requests.
                {!filtered && (
                  <div className="mt-4 flex flex-col items-center gap-4">
                    <Button
                      disabled={!canOpenFolder}
                      onClick={(event) => onOpenFolder("open", event.currentTarget)}
                    >
                      <FolderOpen />
                      Open folder
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={!canOpenFolder}
                      onClick={(event) => onOpenFolder("clone", event.currentTarget)}
                    >
                      Clone repository
                    </Button>
                  </div>
                )}
              </Empty>
            ) : (
              <div className="mt-6 space-y-8">
                {shown.map(
                  ({
                    project,
                    listing,
                    repositories,
                    snapshot,
                    source,
                    transport,
                    requests,
                    key,
                    label,
                    state: hostState,
                  }) => {
                    const icon = icons.get(projectIconKey(snapshot.epoch, project));
                    return (
                      <section key={key} aria-label={label}>
                        {
                          <h3 className="mb-3 flex items-center gap-2 text-ui font-medium">
                            <ProjectImage
                              key={icon?.source ?? "fallback"}
                              source={icon?.source ?? null}
                              isGit={icon?.isGit ?? false}
                              name={project.name}
                            />
                            <span className="min-w-0 truncate">{label}</span>
                            <span className="text-xs font-normal text-muted-foreground tabular-nums">
                              {workspaceOpenCount(listing)}
                            </span>
                          </h3>
                        }
                        <div className="space-y-3">
                          {repositories.map((item) => (
                            <Repository
                              key={item.name}
                              repository={item}
                              state={view.state}
                              actions={
                                transport?.state.status === "ready" &&
                                !!transport.state.daemon.capabilities?.includes(
                                  PULL_REQUEST_ACTIONS_CAPABILITY,
                                )
                              }
                              pullRequests={visible(item)}
                              mine={mine}
                              onLoadMore={() =>
                                void requests?.loadMore(snapshot, project, item.name)
                              }
                              pagination={
                                hostState.pagination?.repository === item.name.toLowerCase()
                                  ? hostState.pagination
                                  : null
                              }
                              paginationBusy={paginationBusy}
                              onOpen={(number) => {
                                if (source?.indexed && fleet) {
                                  fleet.visit(source.host, {
                                    kind: "pull-requests",
                                    projectId: project.id,
                                    repository: item.name,
                                    number,
                                  });
                                  return;
                                }
                                listScrollTop.current =
                                  bodyScroll.current?.scrollTop ??
                                  scrollContainer.current?.scrollTop ??
                                  0;
                                onNavigate({
                                  ...view,
                                  pullRequest: {
                                    machine: source?.host.machineId,
                                    projectId: project.id,
                                    repository: item.name,
                                    number,
                                  },
                                });
                              }}
                              onAction={(number, action) => {
                                setNotice(null);
                                setQuick({
                                  target: {
                                    machine: source?.host.machineId,
                                    projectId: project.id,
                                    repository: item.name,
                                    number,
                                  },
                                  action,
                                });
                              }}
                            />
                          ))}
                        </div>
                      </section>
                    );
                  },
                )}
              </div>
            )}
            {quick && (!quick.target.machine || quickSource) && (
              <MachineScope source={quickSource}>
                <QuickAction
                  key={JSON.stringify(quick)}
                  workspace={quickSource ? quickSource.connection.workspace : workspace}
                  target={quick.target}
                  action={quick.action}
                  onFinish={(result) => {
                    setQuick(null);
                    if (!result) return;
                    setNotice(result);
                    changed();
                  }}
                />
              </MachineScope>
            )}
          </div>
        </div>
      </div>
    </TeamHeaderLeadingContext.Provider>
  );
}

function Repository({
  repository,
  state,
  actions,
  pullRequests,
  mine,
  onLoadMore,
  pagination,
  paginationBusy,
  onOpen,
  onAction,
}: {
  repository: PullRequestRepository;
  state: PullRequestState;
  actions: boolean;
  pullRequests: PullRequest[];
  mine: boolean;
  onLoadMore: () => void;
  pagination: { error: string | null } | null;
  paginationBusy: boolean;
  onOpen: (number: number) => void;
  onAction: (number: number, action: "merge" | "close") => void;
}) {
  const folders = foldersLabel(repository);
  return (
    <article
      aria-label={repository.name}
      className="overflow-hidden rounded-lg border bg-background text-ui shadow-xs"
    >
      <header
        className={cn(
          "flex items-center gap-2 bg-muted/50 px-4 py-2.5",
          (repository.error || pullRequests.length > 0) && "border-b",
        )}
      >
        <h4 className="min-w-0 truncate font-medium">{repository.name}</h4>
        {folders && (
          <span className="min-w-0 truncate text-xs text-muted-foreground">in {folders}</span>
        )}
        <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
          {repository.error
            ? "Unavailable"
            : mine && repository.openCount && !pullRequests.length
              ? repository.nextCursor
                ? "None by you on loaded pages"
                : "None opened by you"
              : `${repository.openCount} ${state}`}
        </span>
      </header>
      {/* A repository with nothing to list stays a one-line header. */}
      {repository.error ? (
        <p className="px-4 py-3 text-muted-foreground">{repository.error}</p>
      ) : (
        pullRequests.length > 0 && (
          <ul className="divide-y">
            {pullRequests.map((pullRequest) => (
              <PullRequestRow
                key={pullRequest.number}
                pullRequest={pullRequest}
                permission={repository.permission}
                actions={actions}
                onOpen={() => onOpen(pullRequest.number)}
                onAction={(action) => onAction(pullRequest.number, action)}
              />
            ))}
          </ul>
        )
      )}
      {!repository.error &&
        (repository.nextCursor || repository.openCount > repository.pullRequests.length) && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2">
            <p className="text-xs text-muted-foreground">
              Showing {repository.pullRequests.length} of {repository.openCount} {state}.
            </p>
            {repository.nextCursor && (
              <Button size="sm" variant="outline" onClick={onLoadMore} disabled={paginationBusy}>
                {pagination && pagination.error === null ? "Loading more…" : "Load more"}
              </Button>
            )}
            {pagination?.error && (
              <p role="status" className="w-full text-xs text-destructive">
                {pagination.error}
              </p>
            )}
          </div>
        )}
    </article>
  );
}

const rowState = {
  open: [GitPullRequest, "text-emerald-600 dark:text-emerald-500"],
  draft: [GitPullRequestDraft, "text-muted-foreground"],
  merged: [GitMerge, "text-violet-600 dark:text-violet-400"],
  closed: [GitPullRequestClosed, "text-destructive"],
} as const;

function PullRequestRow({
  pullRequest,
  permission,
  actions,
  onOpen,
  onAction,
}: {
  pullRequest: PullRequest;
  permission: PullRequestRepository["permission"];
  actions: boolean;
  onOpen: () => void;
  onAction: (action: "merge" | "close") => void;
}) {
  const state = pullRequest.state ?? "open";
  const [Icon, tone] = rowState[state === "open" && pullRequest.draft ? "draft" : state];
  return (
    <li className="flex items-start gap-2 pr-3 hover:bg-muted/70 has-[>button:focus-visible]:bg-muted/70">
      <button
        type="button"
        onClick={onOpen}
        data-pull-request={pullRequest.number}
        data-pull-request-state={state}
        className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 text-left focus-visible:outline-none"
      >
        <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">{pullRequest.title}</p>
          <p className="mt-0.5 flex min-w-0 gap-2 text-xs text-muted-foreground">
            <span className="shrink-0">#{pullRequest.number}</span>
            {pullRequest.author && <span className="shrink-0">{pullRequest.author}</span>}
            <span className="min-w-0 truncate">{pullRequest.branch}</span>
            <span className="shrink-0">{shortAge(pullRequest.updatedAt)}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 text-xs text-muted-foreground">
          {pullRequest.draft && state === "open" && (
            <span className="rounded-md border px-1.5 py-0.5 max-sm:hidden">Draft</span>
          )}
          {pullRequest.review && state === "open" && (
            <span
              className={cn(
                "max-sm:hidden",
                pullRequest.review === "approved" && "text-emerald-600 dark:text-emerald-500",
                pullRequest.review === "changes-requested" && "text-destructive",
              )}
            >
              {reviewLabel[pullRequest.review]}
            </span>
          )}
          {pullRequest.checks && <Checks state={pullRequest.checks} />}
        </div>
      </button>
      {state === "open" && (
        <RowActions
          pullRequest={pullRequest}
          offered={rowActions({
            supported: actions,
            permission,
            draft: pullRequest.draft,
            mine: pullRequest.mine,
          })}
          onOpen={onOpen}
          onAction={onAction}
        />
      )}
    </li>
  );
}

/**
 * Merge, with Close and details behind its menu, without opening the pull request. Only what the
 * machine's GitHub account may do is offered; an older daemon that does not report access leaves
 * the decision to GitHub.
 */
function RowActions({
  pullRequest,
  offered,
  onOpen,
  onAction,
}: {
  pullRequest: PullRequest;
  offered: ReturnType<typeof rowActions>;
  onOpen: () => void;
  onAction: (action: "merge" | "close") => void;
}) {
  if (!offered) return null;
  if (!offered.merge)
    return (
      <Button
        variant="outline"
        className="mt-2.5 shrink-0"
        aria-label={`Close pull request #${pullRequest.number}`}
        onClick={() => onAction("close")}
      >
        <GitPullRequestClosed />
        <span className="max-sm:sr-only">Close</span>
      </Button>
    );
  return (
    // Both halves share one height, including the taller touch targets on phones.
    <div className="mt-2.5 flex shrink-0 items-stretch">
      <SidebarTooltip
        place="above"
        disabled={offered.merge === "draft"}
        hidden={offered.merge !== "draft"}
        content="Drafts can't be merged"
      >
        <Button
          variant="outline"
          className="rounded-r-none"
          disabled={offered.merge === "draft"}
          aria-label={`Merge #${pullRequest.number}`}
          onClick={() => onAction("merge")}
        >
          <GitMerge />
          <span className="max-sm:sr-only">Merge</span>
        </Button>
      </SidebarTooltip>
      <DropdownMenu>
        <SidebarTooltip place="above" content="More actions">
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="-ml-px h-auto w-7 rounded-l-none"
              aria-label={`More actions for #${pullRequest.number}`}
            >
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
        </SidebarTooltip>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuItem onSelect={onOpen}>
            <GitPullRequest /> View details
          </DropdownMenuItem>
          {offered.close && (
            <DropdownMenuItem variant="destructive" onSelect={() => onAction("close")}>
              <GitPullRequestClosed /> Close pull request
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function Checks({ state }: { state: NonNullable<PullRequest["checks"]> }) {
  const Icon = state === "passing" ? CircleCheck : state === "failing" ? CircleX : CircleDot;
  return (
    <span role="img" aria-label={checksLabel[state]} title={checksLabel[state]}>
      <Icon
        aria-hidden="true"
        className={cn(
          "size-4",
          state === "passing" && "text-emerald-600 dark:text-emerald-500",
          state === "failing" && "text-destructive",
          state === "pending" && "text-amber-500",
        )}
      />
    </span>
  );
}

function Status({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="my-16 text-center text-ui text-muted-foreground">
      {children}
    </p>
  );
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20 text-center">
      <div className="flex size-14 items-center justify-center rounded-xl border bg-muted/50">
        <GitPullRequest className="size-6 text-muted-foreground" />
      </div>
      <div className="flex max-w-sm flex-col items-center">
        <h3 className="text-lg font-medium">{title}</h3>
        <div className="mt-2 text-ui leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  );
}
