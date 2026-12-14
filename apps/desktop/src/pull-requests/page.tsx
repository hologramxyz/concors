import {
  useContext,
  useEffect,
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
import { tabStripFades } from "@/workspace/tab-strip-scroll";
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
import {
  invalidatePullRequests,
  pullRequestKey,
  totalOpenCount,
  workspaceOpenCount,
} from "./store";
import { QuickAction } from "./quick-action";
import { usePullRequests } from "./use-pull-requests";
import type { PullRequestTarget, PullRequestsView } from "./view";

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
  const connection = useContext(TerminalConnectionContext);
  const open = usePullRequests(workspace);
  const state = usePullRequests(workspace, view.state);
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
  const capabilities =
    connection?.state.status === "ready" ? connection.state.daemon.capabilities : undefined;
  /** A daemon that only lists pull requests cannot merge or close them. */
  const actions = !!capabilities?.includes(PULL_REQUEST_ACTIONS_CAPABILITY);
  const supported =
    !!capabilities?.includes(PULL_REQUESTS_CAPABILITY) &&
    (view.state === "open" || capabilities.includes(PULL_REQUEST_STATES_CAPABILITY));
  const changed = () => {
    if (connection) invalidatePullRequests(connection);
    open.refresh();
    if (view.state !== "open") state.refresh();
  };
  const listings = (workspace?.projects ?? []).flatMap((project) => {
    const listing = state.workspaces.get(pullRequestKey(workspace?.epoch ?? "", project));
    return listing?.repositories.length ? [{ project, listing }] : [];
  });
  // A filter for a workspace that has since closed falls back to every workspace.
  const filtered = workspace?.projects.find((project) => project.id === view.projectId);
  const repository = filtered ? view.repository : null;
  const shown = (filtered ? listings.filter((item) => item.project === filtered) : listings).map(
    ({ project, listing }) => ({
      project,
      listing,
      repositories: byOpenCount(listing.repositories).filter(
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
          <TeamHeader
            icon={<GitPullRequest className="size-ds-icon-sm text-fg-secondary" />}
            title="Pull requests"
          />
          <div ref={bodyScroll} className="min-h-0 flex-1 overflow-y-auto px-ds-gutter">
            <PullRequestView
              key={JSON.stringify(target)}
              workspace={workspace}
              target={target}
              onBack={() => {
                restoreListScroll.current = true;
                onNavigate({ ...view, pullRequest: null });
              }}
              onChanged={changed}
            />
          </div>
        </div>
      </TeamHeaderLeadingContext.Provider>
    );
  const total = totalOpenCount(listings.map((item) => item.listing));
  const visible = (repository: PullRequestRepository) =>
    mine
      ? repository.pullRequests.filter((pullRequest) => pullRequest.mine)
      : repository.pullRequests;
  const listed = connected && supported && state.status === "listed";
  // Asked of the open list, which the filters below do not change: nothing to filter or refresh
  // yet, and the merged and closed lists would only say the same thing.
  const noRepositories =
    open.status === "listed" &&
    ![...open.workspaces.values()].some((listing) => listing.repositories.length);
  const showStates =
    connected && !!capabilities?.includes(PULL_REQUESTS_CAPABILITY) && !noRepositories;
  const showChips = listed && (listings.length > 0 || !!filtered);
  const showMine = showChips && !!state.viewer;
  const loadingMore = state.pagination !== null && state.pagination.error === null;
  const paginationBusy = state.refreshing || loadingMore;
  return (
    <TeamHeaderLeadingContext.Provider value={sidebarToggle ?? null}>
      <div className="flex h-full min-h-0 flex-col">
        <TeamHeader
          icon={<GitPullRequest className="size-ds-icon-sm text-fg-secondary" />}
          title="Pull requests"
        >
          {listed && !noRepositories && (
            <Button variant="outline" size="md" onClick={state.refresh} disabled={paginationBusy}>
              <RefreshCw className={cn("size-ds-icon-xs", state.refreshing && "animate-spin")} />
              Refresh
            </Button>
          )}
        </TeamHeader>
        <div
          ref={bodyScroll}
          data-pull-request-list=""
          className="min-h-0 flex-1 overflow-y-auto px-3 sm:px-ds-gutter"
        >
          {/* A row list: the reading width, centred inside the page gutters. On a phone the
              filters keep their narrower edge, so the Yours chip still fits beside the switch. */}
          <div className="mx-auto flex min-h-full w-full max-w-ds-reading flex-col py-ds-gutter">
            <p className="text-ui text-muted-foreground">
              Pull requests in your workspaces&rsquo; GitHub repositories.
            </p>
            {showStates && (
              <div className="mobile-hit-gap-below mt-5 flex flex-wrap items-center gap-2">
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
                          "mobile-hit-area flex h-[28px] items-center gap-ds-2 rounded-ds-pill px-ds-3 text-ui font-medium transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-1 focus-visible:ring-focus",
                          view.state === option
                            ? "bg-(--ds-segmented-thumb) text-(--ds-segmented-thumb-ink)"
                            : "text-fg-secondary hover:text-fg-primary",
                        )}
                      >
                        <Icon
                          className={cn("size-3.5", view.state !== option && tone)}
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
                {/* On a phone the workspace chips scroll sideways, where this filter would sit past the
              edge unseen; next to the state switch it is always in view. "Yours" keeps the two on
              one line even with a count on Merged or Closed. */}
                {showMine && (
                  <MineFilter mine={mine} onChange={setMine} className="ml-auto sm:hidden">
                    Yours
                  </MineFilter>
                )}
              </div>
            )}
            {showChips && (
              <FilterStrip>
                <FilterChip pressed={!filtered} onClick={() => filter(null)} count={total}>
                  All workspaces
                </FilterChip>
                {listings.map(({ project, listing }) => {
                  const icon = icons.get(projectIconKey(workspace?.epoch ?? "", project));
                  return (
                    <FilterChip
                      key={project.id}
                      pressed={filtered === project && !repository}
                      onClick={() => filter(project.id)}
                      count={workspaceOpenCount(listing)}
                      icon={
                        <ProjectImage
                          key={icon?.source ?? "fallback"}
                          source={icon?.source ?? null}
                          isGit={icon?.isGit ?? false}
                          name={project.name}
                          size={16}
                        />
                      }
                    >
                      {project.name}
                    </FilterChip>
                  );
                })}
                {filtered && repository && (
                  <button
                    type="button"
                    aria-label={`Show every repository in ${filtered.name}`}
                    onClick={() => filter(filtered.id)}
                    className={cn(
                      "mobile-hit-area flex shrink-0 items-center gap-ds-2 bg-fill-active px-ds-3 text-ui text-fg-primary outline-none focus-visible:ring-1 focus-visible:ring-focus",
                      CHIP_SIZE,
                    )}
                  >
                    {repositoryLabel(
                      repository,
                      listings.flatMap((item) =>
                        item.listing.repositories.map((entry) => entry.name),
                      ),
                    )}
                    <X className="size-ds-icon-xs text-fg-secondary" aria-hidden="true" />
                  </button>
                )}
                {showMine && (
                  <span className={showStates ? "hidden sm:contents" : "contents"}>
                    <span className="mx-ds-1 h-4 w-px shrink-0" aria-hidden="true" />
                    <MineFilter mine={mine} onChange={setMine}>
                      Opened by you
                    </MineFilter>
                  </span>
                )}
              </FilterStrip>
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
            {!connected ? (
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
                <code className="mt-ds-3 block rounded-ds-sm bg-surface-sunken px-ds-3 py-ds-2 font-mono text-xs text-fg-primary select-all">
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
                {shown.map(({ project, listing, repositories }) => {
                  const icon = icons.get(projectIconKey(workspace?.epoch ?? "", project));
                  return (
                    <section key={project.id} aria-label={project.name}>
                      {
                        <h3 className="mb-3 flex items-center gap-2 text-ui font-medium">
                          <ProjectImage
                            key={icon?.source ?? "fallback"}
                            source={icon?.source ?? null}
                            isGit={icon?.isGit ?? false}
                            name={project.name}
                          />
                          <span className="min-w-0 truncate">{project.name}</span>
                          <span className="text-xs font-normal text-fg-secondary tabular-nums">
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
                            actions={actions}
                            pullRequests={visible(item)}
                            mine={mine}
                            onLoadMore={() => state.loadMore(project, item.name)}
                            pagination={
                              state.pagination?.repository === item.name.toLowerCase()
                                ? state.pagination
                                : null
                            }
                            paginationBusy={paginationBusy}
                            onOpen={(number) => {
                              listScrollTop.current =
                                bodyScroll.current?.scrollTop ??
                                scrollContainer.current?.scrollTop ??
                                0;
                              onNavigate({
                                ...view,
                                pullRequest: {
                                  projectId: project.id,
                                  repository: item.name,
                                  number,
                                },
                              });
                            }}
                            onAction={(number, action) => {
                              setNotice(null);
                              setQuick({
                                target: { projectId: project.id, repository: item.name, number },
                                action,
                              });
                            }}
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
            {quick && (
              <QuickAction
                key={JSON.stringify(quick)}
                workspace={workspace}
                target={quick.target}
                action={quick.action}
                onFinish={(result) => {
                  setQuick(null);
                  if (!result) return;
                  setNotice(result);
                  changed();
                }}
              />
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
      className="overflow-hidden rounded-ds-lg bg-surface-raised text-ui"
    >
      <header
        className={cn(
          "flex min-h-[36px] items-center gap-ds-2 px-ds-4 pt-ds-2",
          !(repository.error || pullRequests.length > 0) && "pb-ds-2",
        )}
      >
        <h4 className="min-w-0 truncate font-medium">{repository.name}</h4>
        {folders && (
          <span className="min-w-0 truncate text-xs text-fg-secondary">in {folders}</span>
        )}
        <span className="ml-auto shrink-0 text-xs text-fg-secondary tabular-nums">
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
        <p className="px-ds-4 py-ds-3 text-fg-secondary">{repository.error}</p>
      ) : (
        pullRequests.length > 0 && (
          <ul className="space-y-px p-ds-1">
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
          <div className="flex flex-wrap items-center justify-between gap-ds-2 px-ds-4 pt-ds-1 pb-ds-3">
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
    <li className="flex min-h-(--ds-size-row-avatar) items-start gap-ds-2 rounded-ds-sm pr-ds-3 transition-colors duration-(--ds-motion-duration-hover) hover:bg-fill-hover has-[>button:focus-visible]:bg-fill-hover has-[>button:focus-visible]:ring-1 has-[>button:focus-visible]:ring-focus">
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
            <span className="min-w-0 truncate">{pullRequest.branch}</span>
            <span className="shrink-0">{shortAge(pullRequest.updatedAt)}</span>
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-ds-2 text-xs text-fg-secondary">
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
    <div className="mt-ds-2 flex shrink-0 items-stretch">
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
          state === "passing" && "text-status-success",
          state === "failing" && "text-status-danger",
          state === "pending" && "text-status-warning",
        )}
      />
    </span>
  );
}

/**
 * A chip's size: on a phone, the state switch's full height and rounding, so the two rows of
 * controls read as one set and "Opened by you" sits flush beside the switch; on wider screens, the
 * height of a tab inside the switch.
 */
const CHIP_SIZE = "h-[28px] rounded-ds-pill max-sm:h-[32px]";

function MineFilter({
  mine,
  onChange,
  className,
  children,
}: {
  mine: boolean;
  onChange: (mine: boolean) => void;
  className?: string;
  children: ReactNode;
}) {
  return (
    <FilterChip pressed={mine} onClick={() => onChange(!mine)} className={className}>
      {children}
    </FilterChip>
  );
}

/**
 * The workspace chips. A phone keeps them on one line that scrolls sideways, without a scrollbar,
 * and fades an edge with more chips past it so the row reads as scrollable rather than cut off.
 * Wider screens wrap them instead, so nothing overflows and no fade shows.
 */
function FilterStrip({ children }: { children: ReactNode }) {
  const listRef = useRef<HTMLDivElement>(null);
  const [fades, setFades] = useState({ start: false, end: false });
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const sync = () => {
      const next = tabStripFades(list);
      setFades((shown) => (shown.start === next.start && shown.end === next.end ? shown : next));
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(list);
    if (list.firstElementChild) observer.observe(list.firstElementChild);
    list.addEventListener("scroll", sync, { passive: true });
    return () => {
      observer.disconnect();
      list.removeEventListener("scroll", sync);
    };
  }, []);
  return (
    <div className="mobile-hit-gap-above relative -mx-4 mt-3 sm:mx-0">
      <div ref={listRef} className="tab-strip mobile-hit-strip overflow-x-auto px-4 sm:px-0">
        <div
          role="toolbar"
          aria-label="Filter pull requests"
          className="flex w-max items-center gap-1.5 sm:w-auto sm:flex-wrap"
        >
          {children}
        </div>
      </div>
      <div
        aria-hidden="true"
        data-visible={fades.start}
        className="tab-strip-fade left-0 bg-linear-to-r from-background to-transparent"
      />
      <div
        aria-hidden="true"
        data-visible={fades.end}
        className="tab-strip-fade right-0 bg-linear-to-l from-background to-transparent"
      />
    </div>
  );
}

function FilterChip({
  pressed,
  onClick,
  count,
  icon,
  className,
  children,
}: {
  pressed: boolean;
  onClick: () => void;
  count?: number;
  icon?: ReactNode;
  className?: string | undefined;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "mobile-hit-area flex max-w-56 shrink-0 items-center gap-ds-2 text-ui transition-colors duration-(--ds-motion-duration-hover) outline-none focus-visible:ring-1 focus-visible:ring-focus",
        CHIP_SIZE,
        icon ? "pr-ds-3 pl-ds-2" : "px-ds-3",
        pressed
          ? "bg-fill-active text-fg-primary"
          : "text-fg-secondary hover:bg-fill-hover hover:text-fg-primary",
        className,
      )}
    >
      {icon}
      <span className="truncate">{children}</span>
      {count !== undefined && <span className="text-xs tabular-nums opacity-70">{count}</span>}
    </button>
  );
}

function Status({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="my-16 text-center text-ui text-fg-secondary">
      {children}
    </p>
  );
}

function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 py-20 text-center">
      <div className="flex size-14 items-center justify-center rounded-ds-lg bg-fill-control">
        <GitPullRequest className="size-ds-icon-lg text-fg-secondary" />
      </div>
      <div className="flex max-w-sm flex-col items-center">
        <h3 className="text-xl font-medium">{title}</h3>
        <div className="mt-ds-2 text-ui leading-relaxed text-fg-secondary">{children}</div>
      </div>
    </div>
  );
}
