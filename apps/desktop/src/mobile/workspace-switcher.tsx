import { useId, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, FolderOpen } from "lucide-react";
import type { MobileTarget } from "@concors/client-core";
import type { WorkspaceProject, WorkspaceSnapshot } from "@concors/protocol";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useNativeSurface } from "@/components/native-surface";
import { useAgents } from "@/agents/context";
import { useTerminalSessions } from "@/terminal/use-terminal-sessions";
import { workspaceAttention, workspaceAttentionLabel } from "@/agents/agent-status";
import { ProjectImage } from "@/workspace/project-image";
import { AttentionBadge } from "@/workspace/sidebar-item";
import { clashingWorkspaceParents } from "@/workspace/workspace-parents";
import { projectIconKey } from "@/workspace/project-icons";
import { useProjectIcons } from "@/workspace/use-project-icons";
import { TabButton } from "@/workspace/tab-button";
import { EmptyState } from "@/components/ui/empty-state";
import { projectTabs, type ProjectPane } from "./selection";

/**
 * The header's project name, which opens the Projects sheet: every open project as the sidebar
 * draws it (icon, name, the parent folder when two share a name, a dot when a chat wants a look),
 * the one on screen unfolded into its chats. Chats that sit side by side in one desktop tab are
 * listed under that tab's name beside one line, as the strip outlines them. Another project
 * unfolds in place, and a chat's row goes to it; nothing here moves a chat. "Open project" leads
 * to the sidebar's "+" sheet. Work in progress has no dot on a project; its chats' rows show it.
 *
 * iPhone draws only the button natively. Its grouped sheet has no nested rows, so the list is the
 * web sheet everywhere.
 */
export function WorkspaceSwitcher({
  workspace,
  project,
  paneId,
  onSelect,
  onOpenWorkspace,
  canOpenWorkspace,
}: {
  workspace: WorkspaceSnapshot;
  project: WorkspaceProject;
  /** The chat on screen, which the sheet ticks. */
  paneId: string | undefined;
  canOpenWorkspace: boolean;
  onSelect(target: MobileTarget): void;
  onOpenWorkspace(): void;
}) {
  const [open, setOpen] = useState(false);
  // "Open workspace" opens its sheet once this one has gone, so the two never stack.
  const opening = useRef(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const icons = useProjectIcons(workspace);
  const parents = clashingWorkspaceParents(workspace.projects);
  const chats = useAgents();
  const terminals = useTerminalSessions();
  // The projects unfolded besides the one on screen; each sheet starts from that one alone.
  const [unfolded, setUnfolded] = useState<ReadonlySet<string> | null>(null);
  const expanded = unfolded ?? new Set([project.id]);
  const show = (next: boolean) => {
    if (next) setUnfolded(null);
    setOpen(next);
  };
  const toggle = (projectId: string) => {
    const next = new Set(expanded);
    if (!next.delete(projectId)) next.add(projectId);
    setUnfolded(next);
  };
  const choose = (target: MobileTarget) => {
    setOpen(false);
    if (target.projectId !== project.id || target.paneId !== paneId) onSelect(target);
  };
  const rows = workspace.projects.map((item) => {
    const attention = workspaceAttention(item, chats, terminals);
    return {
      project: item,
      attention,
      attentionLabel: attention.kind ? workspaceAttentionLabel(attention) : "",
      icon: icons.get(projectIconKey(workspace.epoch, item)),
      parent: parents.get(item.id),
      tabs: projectTabs(item, chats, terminals),
    };
  });
  const native = useNativeSurface(
    trigger,
    { kind: "button", icon: "chevron", label: "Project", title: project.name, disabled: false },
    (event) => {
      if (event.kind === "press" && event.control === "activate") show(!open);
    },
  );
  const chat = (item: WorkspaceProject, { tab, pane, label }: ProjectPane) => {
    const current = item.id === project.id && pane.id === paneId;
    return (
      <div key={pane.id} className="mobile-pane-row">
        <TabButton
          tab={tab}
          pane={pane}
          label={label}
          selected={current}
          aria-pressed={undefined}
          aria-current={current ? "page" : undefined}
          data-chat-choice={pane.id}
          className="mobile-pane-choice mobile-project-chat"
          onClick={() => choose({ projectId: item.id, tabId: tab.id, paneId: pane.id })}
        />
        {current && <Check className="mobile-pane-selected mr-2.5" />}
      </div>
    );
  };
  return (
    <Dialog open={open} onOpenChange={show}>
      <DialogTrigger asChild>
        <button
          ref={trigger}
          data-native-surface={native || undefined}
          aria-hidden={native || undefined}
          tabIndex={native ? -1 : undefined}
          type="button"
          className="mobile-select-trigger mobile-picker mobile-glass"
          aria-label={`Project: ${project.name}`}
          aria-haspopup="dialog"
          aria-controls={id}
          aria-expanded={open}
        >
          <span className="mobile-picker-breadcrumb">
            <span>{project.name}</span>
          </span>
          <span className="mobile-select-chevron">
            <ChevronDown />
          </span>
        </button>
      </DialogTrigger>
      <DialogContent
        id={id}
        className="mobile-select-sheet mobile-workspace-sheet"
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const current =
            list.current?.querySelector<HTMLElement>('[aria-current="page"]') ??
            list.current?.querySelector<HTMLElement>("button");
          current?.focus({ preventScroll: true });
          // A long project keeps the chat on screen in view.
          current?.scrollIntoView({ block: "nearest" });
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (opening.current) {
            opening.current = false;
            onOpenWorkspace();
            return;
          }
          requestAnimationFrame(() => {
            if (!document.querySelector('[data-slot="dialog-content"][data-state="open"]'))
              trigger.current?.focus({ preventScroll: true });
          });
        }}
      >
        <DialogHeader>
          <DialogTitle>Projects</DialogTitle>
        </DialogHeader>
        <div
          ref={list}
          className="mobile-workspace-list"
          onKeyDown={(event) => {
            const items = [...(list.current?.querySelectorAll<HTMLElement>("button") ?? [])];
            const index = items.indexOf(document.activeElement as HTMLElement);
            const next =
              event.key === "ArrowDown"
                ? items[(index + 1) % items.length]
                : event.key === "ArrowUp"
                  ? items[(index - 1 + items.length) % items.length]
                  : event.key === "Home"
                    ? items[0]
                    : event.key === "End"
                      ? items.at(-1)
                      : null;
            if (next) {
              event.preventDefault();
              next.focus();
            }
          }}
        >
          {rows.map(({ project: item, attention, attentionLabel, icon, parent, tabs }) => {
            const isOpen = expanded.has(item.id);
            const count = tabs.reduce((sum, group) => sum + group.panes.length, 0);
            const name = attentionLabel ? `${item.name}, ${attentionLabel}` : item.name;
            return (
              <div key={item.id} className="mobile-projects-item" data-project={item.id}>
                <div className="mobile-pane-row">
                  <button
                    type="button"
                    data-workspace-choice={item.id}
                    data-current-project={item.id === project.id ? "" : undefined}
                    aria-expanded={count ? isOpen : undefined}
                    aria-label={isOpen ? name : `${name}, ${count} ${count === 1 ? "tab" : "tabs"}`}
                    className="mobile-pane-choice"
                    // A project with no tabs has nothing to unfold, so its row goes to it.
                    onClick={() => (count ? toggle(item.id) : choose({ projectId: item.id }))}
                  >
                    <span className="relative flex shrink-0">
                      <ProjectImage
                        key={icon?.source ?? "fallback"}
                        source={icon?.source ?? null}
                        isGit={icon?.isGit ?? false}
                        name={item.name}
                      />
                      <AttentionBadge attention={attention} label={attentionLabel} />
                    </span>
                    {/* Trimmed to its capitals, as the sidebar's names are, so they centre on the icon. */}
                    <span className="block min-w-0 truncate py-1 font-medium [text-box:trim-both_cap_alphabetic]">
                      {item.name}
                    </span>
                    {parent && (
                      <span className="block min-w-0 shrink-[2] truncate text-muted-foreground">
                        {parent}
                      </span>
                    )}
                    <span className="flex-1" />
                    {!isOpen && count > 0 && (
                      <span className="text-muted-foreground tabular-nums">{count}</span>
                    )}
                    {count === 0 ? null : isOpen ? (
                      <ChevronDown className="mobile-project-fold" />
                    ) : (
                      <ChevronRight className="mobile-project-fold" />
                    )}
                  </button>
                </div>
                {isOpen && (
                  <div className="mobile-project-chats">
                    {tabs.length === 0 && <EmptyState compact title="No tabs" />}
                    {tabs.map((group) =>
                      group.panes.length === 1 ? (
                        group.panes.map((entry) => chat(item, entry))
                      ) : (
                        <div
                          key={group.tab.id}
                          role="group"
                          aria-label={`${group.name}, ${group.panes.length} side by side`}
                          data-tab-group={group.tab.id}
                        >
                          <p aria-hidden="true" className="mobile-project-tab-name">
                            {group.name}
                          </p>
                          <div className="mobile-project-tab-chats">
                            {group.panes.map((entry) => chat(item, entry))}
                          </div>
                        </div>
                      ),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          className="mobile-new-tab-button"
          disabled={!canOpenWorkspace}
          onClick={() => {
            opening.current = true;
            setOpen(false);
          }}
        >
          <FolderOpen />
          Open project
        </button>
      </DialogContent>
    </Dialog>
  );
}
