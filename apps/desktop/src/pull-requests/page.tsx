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
  GitBranch,
  ChevronDown,
  CircleCheck,
  CircleDot,
  CircleX,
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
import { EmptyState, type EmptyStateProps } from "@/components/ui/empty-state";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TeamHeader } from "@/team/parts";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { ProjectImage } from "@/workspace/project-image";
import { PageMenu, type PageOption } from "@/components/page-menu";
import { projectIconKey } from "@/workspace/project-icons";
import { useProjectIcons } from "@/workspace/use-project-icons";
import { Badge } from "@/components/ui/badge";
import { Collapse } from "@/components/ui/collapse";
import { readPref, writePref } from "@/personal/task-prefs";
import { PullRequestView } from "./detail";
import {
  groupByRepository,
  holderNames,
  shownPullRequests,
  type GroupedPullRequest,
  type RepositoryGroup,
} from "./groups";
import { shortAge } from "@/lib/format-date";
import { checksLabel, foldersLabel, repositoryLabel, reviewLabel, rowActions } from "./labels";
import { invalidatePullRequests, totalOpenCount, workspaceOpenCount } from "./store";
import { QuickAction } from "./quick-action";
import { useInventory } from "./inventory";
import type { PullRequestTarget, PullRequestsView } from "./view";
import { SplitButton, SplitButtonAction, SplitButtonMenu } from "@/components/ui/split-button";

const states = [
  {
    state: "open",
    label: "Open",
    Icon: GitPullRequest,
    tone: "text-status-info-mark",
  },
  {
    state: "merged",
    label: "Merged",
    Icon: GitMerge,
    tone: "text-status-success-mark",
  },
  { state: "closed", label: "Closed", Icon: GitPullRequestClosed, tone: "text-status-danger-mark" },
] as const;

const FOLDED = "concors.pull-requests.folded";
function readFolded(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(readPref(FOLDED) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((name) => typeof name === "string") : []);
  } catch {
    return new Set();
  }
}
const toggled = (names: ReadonlySet<string>, name: string) => {
  const next = new Set(names);
  if (!next.delete(name)) next.add(name);
  return next;
};

/**
 * Pull requests in the GitHub repositories of every workspace, or of one workspace or repository,
 * each repository once: open ones by default, those whose branch a workspace has first and the rest
 * behind "Show more", merged or closed on request. Open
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
  onOpenChat,
}: {
  workspace: WorkspaceSnapshot | null;
  connected: boolean;
  connectionFailed: boolean;
  canOpenFolder: boolean;
  onOpenFolder: (mode: "open" | "clone", trigger?: HTMLElement | null) => void;
  view: PullRequestsView;
  scrollContainer: RefObject<HTMLElement | null>;
  onNavigate: (view: PullRequestsView) => void;
  /** Shows a chat on this machine: the one working on a pull request's branch. */
  onOpenChat?: ((sessionId: string) => void) | undefined;
}) {
  const compact = useContext(CompactLayoutContext);
  const connection = useContext(TerminalConnectionContext);
  const open = useInventory(workspace);
  const state = useInventory(workspace, view.state);
  const icons = useProjectIcons(workspace);
  const [mine, setMine] = useState(false);
  // Held here rather than by each repository, so opening a pull request and going back keeps them.
  const [folded, setFolded] = useState(readFolded);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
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
  const groups = groupByRepository(
    (filtered ? listings.filter((item) => item.project === filtered) : listings).map((row) => ({
      ...row,
      live: row.transport?.state.status === "ready",
    })),
  ).filter(
    (item) => !repository || item.repository.name.toLowerCase() === repository.toLowerCase(),
  );
  const filter = (projectId: string | null, repository: string | null = null) =>
    onNavigate({ ...view, projectId, repository, pullRequest: null });
  if (target)
    return (
      <>
        <div className="flex h-full min-h-0 flex-col">
          {!compact && (
            <TeamHeader
              icon={<GitPullRequest className="size-ds-icon-sm text-fg-secondary" />}
              title="Pull requests"
            />
          )}
          <div ref={bodyScroll} className="min-h-0 flex-1 overflow-y-auto px-ds-gutter">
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
                // A chat on another machine is named, not opened: this window shows one machine.
                onOpenChat={
                  target.machine && fleet && target.machine !== fleet.focused
                    ? undefined
                    : onOpenChat
                }
              />
            </MachineScope>
          </div>
        </div>
      </>
    );
  const total = totalOpenCount(listings.map((item) => item.listing));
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
  for (const { project, key, machine, listing, snapshot } of state.projects) {
    // A workspace opened from the sidebar can have no listings in the selected state.
    if (project !== filtered && !listing?.repositories.length) continue;
    const icon = icons.get(projectIconKey(snapshot.epoch, project));
    workspaces.push({
      value: key,
      label: project.name,
      ...(machine ? { description: machine } : {}),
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
    <>
      <div className="flex h-full min-h-0 flex-col">
        {!compact && (
          <TeamHeader
            icon={<GitPullRequest className="size-ds-icon-sm text-fg-secondary" />}
            title="Pull requests"
          />
        )}
        <div
          ref={bodyScroll}
          data-pull-request-list=""
          className="min-h-0 flex-1 overflow-y-auto px-ds-2 sm:px-ds-gutter"
        >
          {/* A row list: the reading width, centred inside the page gutters. On a phone the
              filters keep their narrower edge, so the Yours chip still fits beside the switch. */}
          <div className="mx-auto flex min-h-full w-full max-w-ds-reading flex-col py-ds-gutter">
            {(showStates || listed) && (
              <div className="mobile-hit-gap-below flex flex-wrap items-center gap-ds-2">
                {showStates && (
                  <div
                    role="tablist"
                    aria-label="Pull request state"
                    className="inline-flex rounded-ds-md bg-(--ds-segmented-track) p-[2px]"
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
                            "mobile-hit-area flex h-[28px] items-center gap-ds-2 rounded-ds-pill px-ds-3 text-ui font-medium transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus",
                            view.state === option
                              ? "bg-(--ds-segmented-thumb) text-(--ds-segmented-thumb-ink)"
                              : "text-fg-secondary hover:text-fg-primary",
                          )}
                        >
                          <Icon
                            className={cn("size-ds-icon-xs", view.state !== option && tone)}
                            aria-hidden="true"
                          />
                          {label}
                          {count !== null && (
                            <span className="text-xs tabular-nums opacity-70">{count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {showStates && showMine && (
                  <button
                    type="button"
                    aria-pressed={mine}
                    onClick={() => setMine(!mine)}
                    className={cn(
                      // The state switch's height (its 28px tabs in a 2px track), so the two read as
                      // one row of controls.
                      "mobile-hit-area ml-auto flex h-(--ds-size-control-lg) shrink-0 items-center rounded-ds-pill px-ds-3 text-ui transition-colors duration-(--ds-motion-duration-fast) outline-none focus-visible:ring-1 focus-visible:ring-focus",
                      mine
                        ? "bg-fill-active text-fg-primary"
                        : "text-fg-secondary hover:bg-fill-hover hover:text-fg-primary",
                    )}
                  >
                    <span className="sm:hidden">Yours</span>
                    <span className="hidden sm:inline">Opened by you</span>
                  </button>
                )}
                {listed && (
                  <div
                    className={cn(
                      "flex min-w-0 items-center gap-ds-2 max-sm:basis-full max-sm:justify-between",
                      !(showStates && showMine) && "sm:ml-auto",
                    )}
                  >
                    <PageMenu
                      label="Project"
                      value={filterRow?.key ?? "all"}
                      options={workspaces}
                      onChange={(id) => {
                        bodyScroll.current?.scrollTo({ top: 0 });
                        filter(id === "all" ? null : id);
                      }}
                    />
                    {!noRepositories && (
                      <Button
                        variant="outline"
                        size="md"
                        onClick={state.refresh}
                        disabled={paginationBusy}
                      >
                        <RefreshCw
                          className={cn("size-ds-icon-xs", state.refreshing && "animate-spin")}
                        />
                        Refresh
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
            {listed && filtered && repository && (
              <button
                type="button"
                aria-label={`Show every repository in ${filtered.name}`}
                onClick={() => filter(filterRow?.key ?? null)}
                className="mobile-hit-area mt-ds-3 flex h-(--ds-size-control) max-w-full items-center gap-ds-2 self-start rounded-ds-pill bg-fill-active px-ds-3 text-ui text-fg-primary outline-none focus-visible:ring-1 focus-visible:ring-focus"
              >
                <span className="truncate">
                  {repositoryLabel(
                    repository,
                    listings.flatMap((item) =>
                      item.listing.repositories.map((entry) => entry.name),
                    ),
                  )}
                </span>
                <X className="size-ds-icon-xs shrink-0 text-fg-secondary" aria-hidden="true" />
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
              connectionFailed && (
                <Empty
                  title="No machine connected"
                  description="Connect a machine to see its pull requests."
                />
              )
            ) : !supported ? (
              <Empty
                title="Update this machine"
                description={
                  view.state === "open"
                    ? "Update its Concors service to see pull requests."
                    : `Update its Concors service to see ${view.state} pull requests.`
                }
              />
            ) : state.status === "signed-out" ? (
              <Empty
                title="Sign in to GitHub on this machine"
                description={
                  <span title={state.message ?? undefined}>
                    Run <code className="font-mono select-all">gh auth login</code> in a terminal,
                    then try again.
                  </span>
                }
                action={
                  <Button size="xl" onClick={state.refresh}>
                    Try again
                  </Button>
                }
              />
            ) : state.status === "error" ? (
              <Empty
                title="Could not load pull requests"
                description={state.message ?? undefined}
                action={
                  <Button size="xl" onClick={state.refresh}>
                    Try again
                  </Button>
                }
              />
            ) : state.status !== "listed" ? (
              <Status>Loading pull requests…</Status>
            ) : !groups.length ? (
              <Empty
                title={
                  filtered
                    ? `No GitHub repositories in ${filtered.name}`
                    : "No GitHub repositories yet"
                }
                description="Open a repository to see its pull requests."
                action={
                  !filtered && (
                    <Button
                      size="xl"
                      disabled={!canOpenFolder}
                      onClick={(event) => onOpenFolder("open", event.currentTarget)}
                    >
                      Open folder
                    </Button>
                  )
                }
                secondary={
                  !filtered && (
                    <Button
                      size="xl"
                      variant="ghost"
                      disabled={!canOpenFolder}
                      onClick={(event) => onOpenFolder("clone", event.currentTarget)}
                    >
                      Clone repository
                    </Button>
                  )
                }
              />
            ) : (
              <div className="mt-6 space-y-3">
                {groups.map((group) => {
                  const { name } = group.repository;
                  const { requests, snapshot, project, state: hostState } = group.via;
                  const key = name.toLowerCase();
                  const target = (row: (typeof group.held)[number]): PullRequestTarget => ({
                    machine: row.via.source?.host.machineId,
                    projectId: row.via.project.id,
                    repository: row.repository.name,
                    number: row.pullRequest.number,
                  });
                  return (
                    <Repository
                      key={key}
                      group={group}
                      state={view.state}
                      mine={mine}
                      // With one project listed, every tag would only repeat it.
                      held={(row) =>
                        filtered || listings.length < 2 ? [] : holderNames(row.holders, listings)
                      }
                      folders={filtered ? foldersLabel(group.repository) : null}
                      open={!folded.has(key)}
                      onToggle={() => {
                        const next = toggled(folded, key);
                        writePref(FOLDED, JSON.stringify([...next]));
                        setFolded(next);
                      }}
                      expanded={expanded.has(key)}
                      onExpand={() => setExpanded(toggled(expanded, key))}
                      onLoadMore={() => void requests?.loadMore(snapshot, project, name)}
                      pagination={
                        hostState.pagination?.repository === key ? hostState.pagination : null
                      }
                      paginationBusy={paginationBusy}
                      actions={({ via: { transport } }) =>
                        transport?.state.status === "ready" &&
                        !!transport.state.daemon.capabilities?.includes(
                          PULL_REQUEST_ACTIONS_CAPABILITY,
                        )
                      }
                      onOpen={(row) => {
                        const from = row.via.source;
                        if (from?.indexed && fleet) {
                          fleet.visit(from.host, {
                            kind: "pull-requests",
                            projectId: row.via.project.id,
                            repository: name,
                            number: row.pullRequest.number,
                          });
                          return;
                        }
                        listScrollTop.current =
                          bodyScroll.current?.scrollTop ?? scrollContainer.current?.scrollTop ?? 0;
                        onNavigate({ ...view, pullRequest: target(row) });
                      }}
                      onAction={(row, action) => {
                        setNotice(null);
                        setQuick({ target: target(row), action });
                      }}
                    />
                  );
                })}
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
    </>
  );
}

function Repository<T>({
  group,
  state,
  mine,
  held,
  folders,
  open,
  onToggle,
  expanded,
  onExpand,
  actions,
  onLoadMore,
  pagination,
  paginationBusy,
  onOpen,
  onAction,
}: {
  group: RepositoryGroup<T>;
  state: PullRequestState;
  mine: boolean;
  /** The projects to name on a row. */
  held: (row: GroupedPullRequest<T>) => readonly string[];
  folders: string | null;
  open: boolean;
  onToggle: () => void;
  /** Shows what is behind "Show more" too. */
  expanded: boolean;
  onExpand: () => void;
  actions: (row: GroupedPullRequest<T>) => boolean;
  onLoadMore: () => void;
  pagination: { error: string | null } | null;
  paginationBusy: boolean;
  onOpen: (row: GroupedPullRequest<T>) => void;
  onAction: (row: GroupedPullRequest<T>, action: "merge" | "close") => void;
}) {
  const { repository } = group;
  const all = [...group.held, ...group.others];
  // Opened by you is short already, and history is loaded a page at a time: neither folds its rows.
  const { shown, more } = mine
    ? { shown: all.filter(({ pullRequest }) => pullRequest.mine), more: [] }
    : state === "open"
      ? shownPullRequests(group)
      : { shown: all, more: [] };
  const paged = !!repository.nextCursor || repository.openCount > repository.pullRequests.length;
  // A repository with nothing to list stays a one-line header.
  const foldable = !!repository.error || shown.length > 0 || paged;
  const list = (rows: readonly GroupedPullRequest<T>[]) => (
    <ul className="space-y-px px-ds-1">
      {rows.map((row) => (
        <PullRequestRow
          key={row.pullRequest.number}
          pullRequest={row.pullRequest}
          permission={row.repository.permission}
          actions={actions(row)}
          held={held(row)}
          onOpen={() => onOpen(row)}
          onAction={(action) => onAction(row, action)}
        />
      ))}
    </ul>
  );
  const heading = (
    <>
      {foldable && (
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "size-ds-icon-sm shrink-0 text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move motion-reduce:transition-none",
            !open && "-rotate-90",
          )}
        />
      )}
      <GitBranch aria-hidden="true" className="size-ds-icon-sm shrink-0 text-fg-secondary" />
      <span className="min-w-0 truncate">{repository.name}</span>
      {folders && (
        <span className="min-w-0 truncate text-xs font-normal text-fg-secondary">in {folders}</span>
      )}
      <span className="ml-auto shrink-0 text-xs font-normal text-fg-secondary tabular-nums">
        {repository.error
          ? "Unavailable"
          : mine && repository.openCount && !shown.length
            ? repository.nextCursor
              ? "None by you on loaded pages"
              : "None opened by you"
            : `${repository.openCount} ${state}`}
      </span>
    </>
  );
  const header = "flex h-(--ds-size-control-xl) w-full min-w-0 items-center gap-ds-2 px-ds-3";
  return (
    <article
      aria-label={repository.name}
      className="overflow-hidden rounded-ds-lg bg-surface-raised p-ds-1 text-ui"
    >
      <h3 className="font-medium">
        {foldable ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={onToggle}
            className={cn(
              header,
              "rounded-ds-md text-left outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus pointer-coarse:h-(--ds-size-touch)",
            )}
          >
            {heading}
          </button>
        ) : (
          <span className={header}>{heading}</span>
        )}
      </h3>
      {foldable && (
        <Collapse open={open} className="-mx-ds-1">
          {repository.error && (
            <p className="px-ds-4 py-ds-2 text-fg-secondary">{repository.error}</p>
          )}
          {!repository.error && shown.length > 0 && list(shown)}
          {!repository.error && more.length > 0 && (
            <>
              <Collapse open={expanded}>
                <div className="pt-px">{list(more)}</div>
              </Collapse>
              <div className="px-ds-2 pt-ds-1">
                <Button
                  variant="ghost"
                  size="md"
                  aria-expanded={expanded}
                  onClick={onExpand}
                  className="text-fg-secondary"
                >
                  {expanded ? "Show fewer" : `Show ${more.length} more`}
                  <ChevronDown className={cn("size-ds-icon-sm", expanded && "rotate-180")} />
                </Button>
              </div>
            </>
          )}
          {!repository.error && paged && (state !== "open" || expanded || !more.length) && (
            <div className="flex flex-wrap items-center justify-between gap-ds-2 px-ds-4 pt-ds-1 pb-ds-2">
              <p className="text-xs text-fg-secondary">
                Showing {repository.pullRequests.length} of {repository.openCount} {state}.
              </p>
              {repository.nextCursor && (
                <Button size="md" variant="outline" onClick={onLoadMore} disabled={paginationBusy}>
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
        </Collapse>
      )}
    </article>
  );
}

const rowState = {
  open: [GitPullRequest, "text-status-info-mark"],
  draft: [GitPullRequestDraft, "text-fg-secondary"],
  merged: [GitMerge, "text-status-success-mark"],
  closed: [GitPullRequestClosed, "text-status-danger-mark"],
} as const;

function PullRequestRow({
  pullRequest,
  permission,
  actions,
  held,
  onOpen,
  onAction,
}: {
  pullRequest: PullRequest;
  permission: PullRequestRepository["permission"];
  actions: boolean;
  /** Projects whose folder has its branch, to name on the row. */
  held: readonly string[];
  onOpen: () => void;
  onAction: (action: "merge" | "close") => void;
}) {
  const state = pullRequest.state ?? "open";
  const [Icon, tone] = rowState[state === "open" && pullRequest.draft ? "draft" : state];
  return (
    <li className="flex min-h-(--ds-size-row-avatar) items-start gap-ds-2 rounded-ds-sm pr-ds-3 transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover has-[>button:focus-visible]:bg-fill-hover has-[>button:focus-visible]:ring-1 has-[>button:focus-visible]:ring-focus">
      <button
        type="button"
        onClick={onOpen}
        data-pull-request={pullRequest.number}
        data-pull-request-state={state}
        className="flex min-w-0 flex-1 items-start gap-ds-3 py-ds-2 pl-ds-3 text-left focus-visible:outline-none"
      >
        <Icon className={cn("mt-0.5 size-4 shrink-0", tone)} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium break-words">{pullRequest.title}</p>
          <p className="mt-0.5 flex min-w-0 gap-ds-2 text-xs text-fg-secondary">
            <span className="shrink-0">#{pullRequest.number}</span>
            {pullRequest.author && <span className="shrink-0">{pullRequest.author}</span>}
            {held.length > 0 && (
              <span className="min-w-0 truncate text-fg-primary sm:hidden">{held.join(", ")}</span>
            )}
            <span className={cn("min-w-0 truncate", held.length > 0 && "max-sm:hidden")}>
              {pullRequest.branch}
            </span>
            <span className="shrink-0">{shortAge(pullRequest.updatedAt)}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-ds-2 text-xs text-fg-secondary">
          {held[0] && (
            <Badge
              data-pull-request-project=""
              variant="outline"
              className="max-w-48 min-w-0 max-sm:hidden"
              title={held.join("\n")}
            >
              <span className="truncate">{held[0]}</span>
              {held.length > 1 && <span className="shrink-0">+{held.length - 1}</span>}
            </Badge>
          )}
          {pullRequest.draft && state === "open" && (
            <span className="rounded-ds-sm bg-fill-control px-ds-1 max-sm:hidden">Draft</span>
          )}
          {pullRequest.review && state === "open" && (
            <span
              className={cn(
                "max-sm:hidden",
                pullRequest.review === "approved" && "text-status-success",
                pullRequest.review === "changes-requested" && "text-status-danger",
              )}
            >
              {reviewLabel[pullRequest.review]}
            </span>
          )}
          {pullRequest.checks === "failing" && state === "open" && (
            <span className="text-status-danger max-sm:hidden" aria-hidden="true">
              Failing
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
        className="mt-ds-2 shrink-0"
        aria-label={`Close pull request #${pullRequest.number}`}
        onClick={() => onAction("close")}
      >
        <GitPullRequestClosed />
        <span className="max-sm:sr-only">Close</span>
      </Button>
    );
  return (
    // Both halves share one height, including the taller touch targets on phones.
    <SplitButton className="mt-ds-2">
      <SidebarTooltip
        place="above"
        disabled={offered.merge === "draft"}
        hidden={offered.merge !== "draft"}
        content="Drafts can't be merged"
      >
        <SplitButtonAction
          disabled={offered.merge === "draft"}
          aria-label={`Merge #${pullRequest.number}`}
          onClick={() => onAction("merge")}
        >
          <GitMerge />
          <span className="max-sm:sr-only">Merge</span>
        </SplitButtonAction>
      </SidebarTooltip>
      <DropdownMenu>
        <SidebarTooltip place="above" content="More actions">
          <DropdownMenuTrigger asChild>
            <SplitButtonMenu aria-label={`More actions for #${pullRequest.number}`}>
              <ChevronDown />
            </SplitButtonMenu>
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
    </SplitButton>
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
          state === "passing" && "text-status-success",
          state === "failing" && "text-status-danger",
          state === "pending" && "text-status-warning",
        )}
      />
    </span>
  );
}

function Status({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="my-16 text-center text-ui text-fg-secondary">
      {children}
    </p>
  );
}

function Empty({ title, ...props }: Omit<EmptyStateProps, "icon">) {
  return <EmptyState icon={<GitPullRequest />} title={title} {...props} />;
}
