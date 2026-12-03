import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, LoaderCircle, MessageSquare, X } from "lucide-react";
import type { DmMessage } from "@concors/api-client";
import type { RemoteChat, WorkspaceSnapshot } from "@concors/protocol";
import { Chat } from "@/agents/chat";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { ProjectFileLinks } from "@/files/provider";
import { useMachineList, useSharedMachines } from "@/machines/use-machines";
import {
  OwnMachineChatScope,
  RemoteChatBody,
  RemoteChatScope,
  RemoteNotice,
  RemoteWorkspaceName,
} from "@/team/remote-chat";
import { WatchLinkChat } from "@/team/watch-link-page";
import { watchLinkCard } from "@/team/open-watch-link";
import { useWatchLinkWay } from "@/team/use-watch-link-way";
import { useAgents } from "@/agents/context";
import { cardKey, latestCard, panelCovers, panelKey, type DmPanel } from "./chat-panel-state";
import { ConversationPage } from "./conversation";
import { cardPlace, type CardPlace, type OpenDmCard } from "./open-card";
import { useDmSnapshot } from "./use-direct-messages";

/*
 * A conversation with the chat one of its cards opened, beside it on the right, so the people
 * talking about the chat and the chat itself are on screen together. Where the window is too
 * narrow for both it covers the conversation instead, as a sub-agent's panel covers its chat.
 * The chat is the ordinary one: from the machine this window is connected to, or through its
 * own connection to the machine it runs on (as a teammate's chat pane on the desk is), so that
 * machine still decides whether this person may watch it or also type in it. A watch link clicked
 * in the conversation opens here too, read only, through the link (docs/watch-links.md).
 */

export function ConversationWithChat({
  conversationId,
  panel,
  selectedMachineId,
  organizationId,
  me,
  here,
  onClose,
  onOpenInWorkspace,
}: {
  conversationId: string;
  panel: DmPanel | null;
  selectedMachineId: string;
  organizationId: string | undefined;
  /** Owner of this person's own machines, as a chat from one of them is labelled. */
  me: { name: string };
  /** The machine this window is connected to. */
  here: { workspace: WorkspaceSnapshot | null; canEdit: boolean };
  onClose: () => void;
  /** What clicking a card did before: the chat in its workspace, on its machine. */
  onOpenInWorkspace: (card: OpenDmCard) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    setWidth(element.clientWidth);
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const covers = !!panel && panelCovers(width);
  const open = panel ? panelKey(panel) : null;

  // Escape closes it, wherever focus is on the page, unless something nearer used the key first
  // (a menu, the mention list, or the chat stopping its turn).
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useEffect(() => {
    if (!open) return;
    const keydown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey
      )
        return;
      if (
        document.querySelector(
          ':is([role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([data-state="closed"])',
        )
      )
        return;
      event.preventDefault();
      close.current();
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  }, [open]);

  // Closed, focus goes back to the card it came from when it would otherwise be lost.
  const wasOpen = useRef<string | null>(null);
  useEffect(() => {
    const previous = wasOpen.current;
    wasOpen.current = open;
    if (!previous || previous === open) return;
    const focused = document.activeElement;
    if (focused && focused !== document.body && root.current?.contains(focused)) return;
    root.current
      ?.querySelector<HTMLElement>(`[data-chat-key="${CSS.escape(previous)}"]`)
      ?.focus({ preventScroll: true });
  }, [open]);

  return (
    <div ref={root} className="relative flex h-full min-h-0 min-w-0">
      <div
        className="flex h-full min-h-0 min-w-0 flex-1 flex-col"
        inert={covers || undefined}
        aria-hidden={covers || undefined}
      >
        <ConversationPage key={conversationId} conversationId={conversationId} />
      </div>
      {panel && "watchLink" in panel && (
        <WatchPanel
          key={open}
          id={panel.watchLink}
          conversationId={conversationId}
          covers={covers}
          selectedMachineId={selectedMachineId}
          organizationId={organizationId}
          me={me}
          here={here}
          onClose={onClose}
          onOpenInWorkspace={onOpenInWorkspace}
        />
      )}
      {panel && "card" in panel && (
        <ChatPanel
          key={open}
          conversationId={conversationId}
          card={panel.card}
          covers={covers}
          selectedMachineId={selectedMachineId}
          organizationId={organizationId}
          me={me}
          here={here}
          onClose={onClose}
          onOpenInWorkspace={onOpenInWorkspace}
        />
      )}
    </div>
  );
}

/** Where the card's chat is, as the lists of machines arrive. */
function useCardPlace(
  card: OpenDmCard,
  selectedMachineId: string,
  organizationId: string | undefined,
): CardPlace {
  const elsewhere = card.machineId !== selectedMachineId;
  const shared = useSharedMachines(elsewhere);
  const mine = useMachineList(organizationId, elsewhere);
  return cardPlace(
    card,
    selectedMachineId,
    shared.data ?? (shared.error ? [] : undefined),
    mine.data ?? (mine.error ? [] : undefined),
  );
}

export function ChatPanel({
  conversationId,
  card: clicked,
  covers,
  selectedMachineId,
  organizationId,
  me,
  here,
  onClose,
  onOpenInWorkspace,
  messages,
  onBack,
  besideClassName,
}: {
  conversationId: string;
  card: OpenDmCard;
  covers: boolean;
  selectedMachineId: string;
  organizationId: string | undefined;
  me: { name: string };
  here: { workspace: WorkspaceSnapshot | null; canEdit: boolean };
  onClose: () => void;
  onOpenInWorkspace: (card: OpenDmCard) => void;
  /** Where the card's newest copy is: a channel's messages and its open thread. */
  messages?: readonly Pick<DmMessage, "cards">[] | undefined;
  /** Back to what was open in the panel before (a channel's thread). */
  onBack?: (() => void) | undefined;
  besideClassName?: string | undefined;
}) {
  const thread = useDmSnapshot().threads.get(conversationId);
  const card = latestCard(clicked, messages ?? thread?.messages ?? []);
  const place = useCardPlace(card, selectedMachineId, organizationId);
  // Whose machine it runs on: a teammate's shared with this person, or one of their own.
  const owner =
    place.kind === "shared" ? place.entry.owner.name : place.kind === "own" ? me.name : null;
  // One description of the chat for the scope (as a teammate's pane on the desk has it), kept
  // stable so the scope's connection state is not rebuilt each render.
  const remote = useMemo<RemoteChat | null>(
    () =>
      owner === null
        ? null
        : {
            machineId: card.machineId,
            projectId: card.projectId,
            sessionId: card.sessionId,
            owner: owner.trim().slice(0, 120) || "Teammate",
            title: card.name.trim().slice(0, 120) || "Chat",
          },
    [owner, card.machineId, card.projectId, card.sessionId, card.name],
  );
  const header = (workspaceName: ReactNode) => (
    <PanelHeader
      title={card.name}
      sessionId={card.sessionId}
      subtitle={workspaceName}
      onClose={onClose}
      onBack={onBack}
      actions={
        <Button
          size="sm"
          variant="ghost"
          className="shrink-0 text-muted-foreground hover:text-foreground"
          onClick={() => onOpenInWorkspace(card)}
        >
          Open in workspace
        </Button>
      }
    />
  );
  const shell = (children: ReactNode) => (
    <PanelShell
      label={card.name}
      sessionId={card.sessionId}
      covers={covers}
      besideClassName={besideClassName}
    >
      {children}
    </PanelShell>
  );
  // A chat's keys (Escape stops its turn, the dictation shortcut) act where focus is inside its
  // pane, which the workspace marks with this attribute; so does this panel, as Supervisor does.
  const body = (children: ReactNode) => (
    <div data-pane-id={`dm-chat:${cardKey(card)}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {children}
    </div>
  );

  if (place.kind === "here") {
    const workspace = here.workspace;
    const project = workspace?.projects.find((item) => item.id === card.projectId);
    const name =
      project?.name ?? workspace?.closedProjects?.find((item) => item.id === card.projectId)?.name;
    const chat = <Chat key={card.sessionId} sessionId={card.sessionId} canEdit={here.canEdit} />;
    return shell(
      <>
        {header(name)}
        {body(project ? <ProjectFileLinks project={project}>{chat}</ProjectFileLinks> : chat)}
      </>,
    );
  }
  if (remote && place.kind === "shared") {
    const kept = place.entry.names.workspaces.find((item) => item.projectId === card.projectId);
    return (
      <RemoteChatScope remote={remote}>
        {shell(
          <>
            {header(<RemoteWorkspaceName projectId={card.projectId} fallback={kept?.name} />)}
            {body(<RemoteChatBody />)}
          </>,
        )}
      </RemoteChatScope>
    );
  }
  if (remote && place.kind === "own")
    return (
      <OwnMachineChatScope remote={remote} machine={place.machine}>
        {shell(
          <>
            {header(<RemoteWorkspaceName projectId={card.projectId} />)}
            {body(<RemoteChatBody />)}
          </>,
        )}
      </OwnMachineChatScope>
    );
  if (place.kind === "unreachable")
    return shell(
      <>
        {header(null)}
        <RemoteNotice title="This chat is on a machine you cannot reach from here">
          It shows here once that machine is shared with you.
        </RemoteNotice>
      </>,
    );
  return shell(
    <>
      {header(null)}
      <div
        role="status"
        className="flex min-h-0 flex-1 items-center justify-center gap-2 p-6 text-ui text-muted-foreground"
      >
        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        Finding this chat…
      </div>
    </>,
  );
}

/** The panel itself: beside the conversation (half each), or over it where both do not fit. */
export function PanelShell({
  label,
  sessionId,
  covers,
  besideClassName = "basis-1/2",
  children,
}: {
  label: string;
  /** Names the panel when `label` is empty (a watch link's chat): as the machine names it. */
  sessionId?: string;
  covers: boolean;
  /** Its size beside: half of a conversation, a fixed width beside a channel. */
  besideClassName?: string | undefined;
  children: ReactNode;
}) {
  const name = useChatName(label, sessionId);
  return (
    <aside
      aria-label={name}
      data-dm-chat-panel={covers ? "over" : "beside"}
      className={`flex min-h-0 min-w-0 flex-col bg-background ${covers ? "absolute inset-0 z-30" : `shrink-0 border-l ${besideClassName}`}`}
    >
      {children}
    </aside>
  );
}

/**
 * A chat's header in a panel: its name, a line under it, what it offers, and Close. The watch
 * link page of the app has the same header, so a watched chat looks alike wherever it opens.
 */
export function PanelHeader({
  title: given,
  sessionId,
  subtitle,
  badge,
  actions,
  onClose,
  onBack,
  icon,
  closeLabel = "Close chat",
}: {
  title: string;
  /** Names the chat when `title` is empty, as `PanelShell` does. */
  sessionId?: string;
  subtitle?: ReactNode;
  badge?: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  /** Back to what the panel showed before. */
  onBack?: (() => void) | undefined;
  icon?: ReactNode;
  closeLabel?: string;
}) {
  const title = useChatName(given, sessionId);
  return (
    <header className="flex min-w-0 shrink-0 items-center gap-2.5 border-b px-3 py-2">
      {onBack && (
        <SidebarTooltip place="title-bar" content="Back">
          <Button variant="ghost" size="icon" aria-label="Back" onClick={onBack} className="-mr-1">
            <ArrowLeft className="size-4" />
          </Button>
        </SidebarTooltip>
      )}
      {icon ?? (
        <MessageSquare className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="min-w-0 truncate text-sm font-medium" title={title}>
            {title}
          </h2>
          {badge}
        </div>
        {subtitle && <p className="truncate text-xs text-muted-foreground">{subtitle}</p>}
      </div>
      {actions}
      <SidebarTooltip place="title-bar" content="Close" keys="Esc">
        <Button variant="ghost" size="icon" aria-label={closeLabel} onClick={onClose}>
          <X className="size-4" />
        </Button>
      </SidebarTooltip>
    </header>
  );
}

/** A watch link's chat: its name once it shows, whose machine, and Watch, as everyone watching sees. */
export function WatchHeader({
  chat,
  onClose,
}: {
  chat: { name: string; owner: string } | null;
  onClose: () => void;
}) {
  return (
    <PanelHeader
      title={chat?.name ?? "Watch link"}
      subtitle={chat ? `On ${chat.owner}` : null}
      badge={
        chat && (
          <Badge variant="secondary" aria-label="Your role: Watch">
            Watch
          </Badge>
        )
      }
      onClose={onClose}
    />
  );
}

/**
 * A name given, or the chat's own name on the machine in reach (inside a remote chat's scope, that
 * machine's), for a chat opened from a watch link, which does not carry one.
 */
function useChatName(given: string, sessionId: string | undefined): string {
  const agents = useAgents();
  if (given || !sessionId) return given;
  const agent = agents.find((item) => item.id === sessionId);
  return agent?.paneName ?? agent?.tabName ?? agent?.name ?? "Chat";
}

/**
 * A watch link clicked in the conversation. Someone who already sees that chat (on their machine,
 * or shared with them) gets it as a chat card would open it, with their own access; anyone else
 * gets it through the link, read only.
 */
function WatchPanel({
  id,
  conversationId,
  covers,
  selectedMachineId,
  organizationId,
  me,
  here,
  onClose,
  onOpenInWorkspace,
}: {
  id: string;
  conversationId: string;
  covers: boolean;
  selectedMachineId: string;
  organizationId: string | undefined;
  me: { name: string };
  here: { workspace: WorkspaceSnapshot | null; canEdit: boolean };
  onClose: () => void;
  onOpenInWorkspace: (card: OpenDmCard) => void;
}) {
  const way = useWatchLinkWay(organizationId);
  return (
    <WatchLinkChat
      id={id}
      embedded
      instead={(access) => {
        const decided = way(access);
        if (decided === "wait") return { kind: "wait" };
        if (decided === "link") return null;
        return {
          kind: "show",
          node: (
            <ChatPanel
              conversationId={conversationId}
              card={watchLinkCard(id, access)}
              covers={covers}
              selectedMachineId={selectedMachineId}
              organizationId={organizationId}
              me={me}
              here={here}
              onClose={onClose}
              onOpenInWorkspace={onOpenInWorkspace}
            />
          ),
        };
      }}
      frame={({ chat, body }) => (
        <PanelShell label={chat ? `${chat.name}, watching` : "Watch link"} covers={covers}>
          <WatchHeader chat={chat} onClose={onClose} />
          <div
            data-pane-id={`dm-chat:watch:${id}`}
            className="flex min-h-0 min-w-0 flex-1 flex-col"
          >
            {body}
          </div>
        </PanelShell>
      )}
    />
  );
}
