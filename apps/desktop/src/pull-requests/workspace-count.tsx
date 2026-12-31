import { useContext, useState } from "react";
import { cn } from "cn";
import { ArrowRight, GitPullRequest } from "lucide-react";
import type { WorkspacePullRequests, WorkspaceProject } from "@concors/protocol";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card";
import { CompactLayoutContext } from "@/components/compact-layout";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { pullRequestsLabel, repositoryLabel } from "./labels";
import { heldCount, workspaceOpenCount } from "./store";

/**
 * The open pull requests a workspace holds, in its sidebar row. Hovering
 * shows each repository's share, each opening that repository's pull requests; clicking the count
 * (or tapping, where there is no hover) opens the whole workspace's. Nothing is shown when the
 * workspace has none. Everything stays in Concors.
 */
export function WorkspacePullRequestCount({
  project,
  listing,
  onOpen,
}: {
  project: WorkspaceProject;
  listing: WorkspacePullRequests | undefined;
  onOpen: (projectId: string, repository?: string) => void;
}) {
  const mobile = useContext(CompactLayoutContext);
  const [open, setOpen] = useState(false);
  const count = workspaceOpenCount(listing);
  if (!listing || !count) return null;
  const trigger = (
    <button
      type="button"
      data-pull-request-count={count}
      aria-label={`${pullRequestsLabel(count)} in ${project.name}`}
      onClick={() => {
        setOpen(false);
        onOpen(project.id);
      }}
      className="mobile-tap-target flex h-6 shrink-0 items-center justify-center gap-1 rounded px-1.5 ds-sidebar-meta text-muted-foreground tabular-nums hover:text-sidebar-foreground data-[state=open]:text-sidebar-foreground"
    >
      <GitPullRequest
        className={cn("size-ds-icon-xs", mobile && "text-status-info-mark")}
        aria-hidden="true"
      />
      {count}
    </button>
  );
  if (mobile) return trigger;
  const repositories = listing.repositories
    .filter((repository) => repository.error || heldCount(repository))
    .sort((a, b) => heldCount(b) - heldCount(a) || a.name.localeCompare(b.name));
  const names = repositories.map((repository) => repository.name);
  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>{trigger}</HoverCardTrigger>
      <HoverCardContent side="right" align="start" sideOffset={10} className="w-72">
        <p className="truncate px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
          {project.name}, {pullRequestsLabel(count)}
        </p>
        <ul aria-label={`Pull requests by repository in ${project.name}`}>
          {repositories.map((repository) => (
            <li key={repository.name}>
              <SidebarTooltip place="menu" content={repository.error ?? repository.name}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpen(project.id, repository.name);
                  }}
                  className="group/repository flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-ui hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {repositoryLabel(repository.name, names)}
                  </span>
                  <ArrowRight
                    className="size-ds-icon-xs text-fg-secondary opacity-0 group-hover/repository:opacity-100 group-focus-visible/repository:opacity-100"
                    aria-hidden="true"
                  />
                  <span className="w-5 text-right text-xs text-muted-foreground tabular-nums">
                    {repository.error ? "–" : heldCount(repository)}
                  </span>
                </button>
              </SidebarTooltip>
            </li>
          ))}
        </ul>
        <div className="-mx-1 my-1 h-px bg-border" />
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpen(project.id);
          }}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-ui hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
        >
          <span className="flex-1">View all</span>
          <ArrowRight className="size-ds-icon-xs text-fg-secondary" aria-hidden="true" />
        </button>
      </HoverCardContent>
    </HoverCard>
  );
}
