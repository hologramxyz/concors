import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import {
  SUPERVISOR_BOTS_CAPABILITY,
  type SupervisorBot,
  type WorkspaceSnapshot,
} from "@concors/protocol";
import { cn } from "cn";
import { chatAgentStatus } from "@/agents/agent-status";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { chatState } from "@/workspace/sidebar-rows";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { supervisorPane } from "./pane";
import { BotCharacterMark } from "./bot-character-mark";
import { useChatOwners, useSupervisorSidebar } from "./use-overview";
import { ChatOwnerContext } from "./chat-owner";
import { BotDialog, BotSettingsDialog, SupervisorSettingsDialog } from "./bot-dialog";
import { canSaveSupervisorLook, freshLook } from "./bot-look";
import { SidebarSection } from "@/components/sidebar-section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Each Bots row's character: the row about 52px tall with its padding. */
const ROW_MARK = 36;

export function SupervisorNav({
  workspace,
  selected,
  onClick,
  botId = null,
  count,
  failed = 0,
  detail,
  onEdit,
  onDelete,
}: {
  workspace: Pick<WorkspaceSnapshot, "supervisor" | "bots"> | null;
  selected: boolean;
  onClick: () => void;
  /** A bot's row; null is the original Supervisor's. */
  botId?: string | null;
  /**
   * Its Needs you count, at the right as the Pull requests row shows its count: its header's
   * number, the whole team's for the original Supervisor.
   */
  count?: number | undefined;
  /**
   * How many of those are failed turns, the ones the Kanban and Overview mark Failed. A row whose
   * waiting items are all failures shows its dot and count in red; any other item keeps them yellow.
   */
  failed?: number | undefined;
  /** A second line: its last message. One line, the name centred, when absent. */
  detail?: string | undefined;
  /** A bot's menu items; the original Supervisor's row has neither, and no menu. */
  onEdit?: (() => void) | undefined;
  onDelete?: (() => void) | undefined;
}) {
  const sessionId = supervisorPane(workspace, botId)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const bot = botId ? workspace?.bots?.find((item) => item.id === botId) : undefined;
  const name = bot?.name ?? "Supervisor";

  // Its chat is in no workspace, so this row is where it shows what a chat's row would: a
  // question or failure, a finish not yet read, or a reply still coming. The selected row's page
  // already says what waits, in its header, so it shows no dot and no count; only the spinner.
  const state = agent && chatState(agent);
  const dot = !selected && (state === "attention" || state === "done");
  const failedOnly = !!count && failed === count;
  const red = !selected && failedOnly;
  // A row with anything waiting on the person (a bot's own chat or a chat it owns; the whole team,
  // for the original Supervisor) has its dot beside the count: yellow, red when failures are all
  // that waits.
  const waits = !selected && !!count;
  const working = state === "working";
  // A bot's row has a menu, from its "⋯" or a right-click, built as a chat row's is. The original
  // Supervisor's has none: it can't be changed or deleted.
  const [menu, setMenu] = useState(false);
  // A bot's row edits and deletes it; the original Supervisor's only edits its look.
  const actions = !!onEdit && (!bot || !!onDelete);
  return (
    <div
      data-bot-row={botId ?? "supervisor"}
      onContextMenu={
        actions
          ? (event) => {
              event.preventDefault();
              setMenu(true);
            }
          : undefined
      }
      className={cn(
        "group/row flex items-center rounded-md hover:bg-sidebar-accent/70 has-[[aria-expanded=true]]:bg-sidebar-accent/70",
        selected &&
          "bg-sidebar-accent hover:bg-sidebar-accent has-[[aria-expanded=true]]:bg-sidebar-accent",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        aria-label={name}
        aria-current={selected ? "page" : undefined}
        data-bot-id={botId ?? undefined}
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-2 text-ui",
          selected ? "text-sidebar-foreground" : "text-muted-foreground",
        )}
      >
        {/* Its character, still, centred on the row: a bot's own, or the Supervisor's. */}
        <BotCharacterMark workspace={workspace} botId={bot?.id ?? null} size={ROW_MARK} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex w-full items-center gap-2">
            <span
              data-bot-row-name=""
              className="min-w-0 flex-1 truncate text-left text-sm font-medium text-foreground"
            >
              {name}
            </span>
            {agent && working && (
              <span
                role="img"
                aria-label={`Agent status: ${chatAgentStatus(agent).status}`}
                data-row-state="working"
                className="flex size-4 shrink-0 items-center justify-center"
              >
                <AgentLoadingIcon className="size-3.5" />
              </span>
            )}
            {(waits || (agent && dot && !working)) && (
              <span
                role="img"
                aria-label={
                  // The original Supervisor's own chat, when it is what waits, says so as before.
                  waits && (bot || !(agent && dot))
                    ? `Agent status: ${red ? "failed" : "needs you"}`
                    : `Agent status: ${agent ? chatAgentStatus(agent).status : ""}`
                }
                data-row-state={waits ? (red ? "failed" : "attention") : state}
                className="flex size-4 shrink-0 items-center justify-center"
              >
                <SidebarDot
                  dot={waits || state !== "done" ? "attention" : "done"}
                  failed={bot || waits ? failedOnly : agent?.status === "failed"}
                />
              </span>
            )}
            {!!count && !selected && (
              <span
                // The original Supervisor's counts the whole team, failures as needing the person.
                data-bot-count={bot && failedOnly ? "failed" : "needs-you"}
                className="text-xs tabular-nums"
                aria-label={bot && failedOnly ? `${count} failed` : `${count} need you`}
              >
                {count}
              </span>
            )}
          </span>
          {detail && (
            <span
              data-bot-detail
              className="block w-full truncate text-left text-xs text-muted-foreground"
            >
              {detail}
            </span>
          )}
        </span>
      </button>
      {actions ? (
        <DropdownMenu open={menu} onOpenChange={setMenu}>
          <SidebarTooltip content="Bot options">
            <DropdownMenuTrigger
              aria-label={`Actions for ${name}`}
              className="mobile-tap-target flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 hover:text-sidebar-foreground aria-expanded:opacity-100 [@media(hover:none)]:opacity-100"
            >
              <Ellipsis className="size-4" />
            </DropdownMenuTrigger>
          </SidebarTooltip>
          <DropdownMenuContent align="start" className="w-56">
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil /> Edit
            </DropdownMenuItem>
            {onDelete && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span aria-hidden="true" className="mobile-row-spacer size-6 shrink-0" />
      )}
    </div>
  );
}

/**
 * The sidebar's Bots section: the original Supervisor first, then each bot, each with its Needs
 * you count and last message, and a "+" at the heading's right edge to make another, as Workspaces
 * has one to add a workspace.
 */
export function SupervisorBotsNav({
  workspace,
  selected,
  onOpen,
}: {
  workspace: WorkspaceSnapshot | null;
  /** The bot whose page is showing (null for the original), or undefined on any other page. */
  selected: string | null | undefined;
  onOpen: (botId: string | null) => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const { counts, failed, latest } = useSupervisorSidebar(workspace);
  // The original Supervisor's header counts the whole team, so its row does too.
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const totalFailed = [...failed.values()].reduce((sum, count) => sum + count, 0);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<SupervisorBot | null>(null);
  const [editingSupervisor, setEditingSupervisor] = useState(false);
  const [deleting, setDeleting] = useState<SupervisorBot | null>(null);
  // A deleted bot's page, here or from another device, gives way to the Supervisor's. Only a bot
  // the list held: a new bot's page can open before the list that has it arrives.
  const listed = useRef(new Set<string>());
  const botIds = (workspace?.bots ?? []).map((bot) => bot.id).join(" ");
  useEffect(() => {
    const ids = new Set(botIds.split(" ").filter(Boolean));
    if (typeof selected === "string" && listed.current.has(selected) && !ids.has(selected))
      onOpen(null);
    listed.current = ids;
  }, [botIds, selected, onOpen]);
  const supported =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(SUPERVISOR_BOTS_CAPABILITY);
  return (
    <SidebarSection
      title="Bots"
      action={
        supported ? (
          <SidebarTooltip content="New bot">
            <button
              type="button"
              aria-label="New bot"
              onClick={() => setCreating(true)}
              className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
            >
              <Plus className="size-4" />
            </button>
          </SidebarTooltip>
        ) : undefined
      }
    >
      <div className="space-y-0.5">
        <SupervisorNav
          workspace={workspace}
          selected={selected === null}
          onClick={() => onOpen(null)}
          count={total}
          failed={totalFailed}
          detail={workspace?.supervisor ? latest.get(workspace.supervisor.id) : undefined}
          onEdit={canSaveSupervisorLook(connection) ? () => setEditingSupervisor(true) : undefined}
        />
        {(workspace?.bots ?? []).map((bot) => (
          <SupervisorNav
            key={bot.id}
            workspace={workspace}
            botId={bot.id}
            selected={selected === bot.id}
            onClick={() => onOpen(bot.id)}
            count={counts.get(bot.id)}
            failed={failed.get(bot.id)}
            detail={latest.get(bot.id)}
            onEdit={() => setEditing(bot)}
            onDelete={() => setDeleting(bot)}
          />
        ))}
      </div>
      {creating && (
        <BotDialog
          title="New bot"
          submit="Create"
          // A look no other bot has yet, as the person may still change it.
          appearance={freshLook(workspace)}
          onSubmit={async (name, appearance) => {
            if (!connection) throw new Error("Connect to this machine to make a bot.");
            const result = await connection.requestSupervisor(
              { kind: "create-bot", name, appearance },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
            const id = result.outcome.project?.id;
            if (id) onOpen(id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
      {editingSupervisor && (
        <SupervisorSettingsDialog
          workspace={workspace}
          onClose={() => setEditingSupervisor(false)}
        />
      )}
      {editing && (
        <BotSettingsDialog
          // The saved bot, so the dialog starts from its current name and look.
          bot={workspace?.bots?.find((bot) => bot.id === editing.id) ?? editing}
          workspace={workspace}
          onClose={() => setEditing(null)}
        />
      )}
      {deleting && (
        <DeleteBotDialog
          bot={deleting}
          onDelete={async () => {
            if (!connection) throw new Error("Connect to this machine to delete the bot.");
            const result = await connection.requestSupervisor(
              { kind: "delete-bot", botId: deleting.id },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
            if (selected === deleting.id) onOpen(null);
          }}
          onClose={() => setDeleting(null)}
        />
      )}
    </SidebarSection>
  );
}

/** Confirms deleting a bot, as a chat's delete is confirmed. */
function DeleteBotDialog({
  bot,
  onDelete,
  onClose,
}: {
  bot: SupervisorBot;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent showCloseButton={!pending}>
        <DialogHeader>
          <DialogTitle>Delete “{bot.name}”?</DialogTitle>
          <DialogDescription>
            Its chats stay in your workspaces and move to Supervisor.
          </DialogDescription>
        </DialogHeader>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={() => {
              setPending(true);
              setError(null);
              void onDelete()
                .then(onClose)
                .catch((cause: unknown) =>
                  setError(cause instanceof Error ? cause.message : "Could not delete the bot"),
                )
                .finally(() => setPending(false));
            }}
          >
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Tells the workspace list which Supervisor each chat belongs to. */
export function SidebarChatOwners({
  workspace,
  children,
}: {
  workspace: WorkspaceSnapshot | null;
  children: ReactNode;
}) {
  return <ChatOwnerContext value={useChatOwners(workspace)}>{children}</ChatOwnerContext>;
}
