import { useContext, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { SUPERVISOR_BOTS_CAPABILITY, type WorkspaceSnapshot } from "@concors/protocol";
import { cn } from "cn";
import { chatAgentStatus } from "@/agents/agent-status";
import { useAgents } from "@/agents/context";
import { AgentLoadingIcon } from "@/agents/activity";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { chatState } from "@/workspace/sidebar-rows";
import { SidebarDot } from "@/workspace/sidebar-tabs";
import { supervisorPane } from "./pane";
import { botShape } from "./bot-shapes";
import { BotIcon } from "./bot-icon";
import { useChatOwners, useSupervisorSidebar } from "./use-overview";
import { ChatOwnerContext } from "./chat-owner";
import { BOT_ROLES, botRole } from "./bot-roles";
import { SidebarSection } from "@/components/sidebar-section";

export function SupervisorNav({
  workspace,
  selected,
  onClick,
  botId = null,
  count,
  detail,
}: {
  workspace: Pick<WorkspaceSnapshot, "supervisor" | "bots"> | null;
  selected: boolean;
  onClick: () => void;
  /** A bot's row; null is the original Supervisor's. */
  botId?: string | null;
  /** Its Needs you count, at the right as the Pull requests row shows its count. */
  count?: number | undefined;
  /** A second line: its last message, or a new bot's role. One line when absent. */
  detail?: string | undefined;
}) {
  const sessionId = supervisorPane(workspace, botId)?.sessionId;
  const agent = useAgents().find((item) => item.id === sessionId);
  const bot = botId ? workspace?.bots?.find((item) => item.id === botId) : undefined;
  const name = bot?.name ?? "Supervisor";

  // Its chat is in no workspace, so this row is where it shows what a chat's row would: a
  // question or failure, a finish not yet read, or a reply still coming.
  const state = agent && chatState(agent);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={name}
      aria-current={selected ? "page" : undefined}
      data-bot-id={botId ?? undefined}
      className={cn(
        "flex w-full flex-col rounded-md px-2 py-2 text-ui hover:bg-sidebar-accent/70",
        selected
          ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
          : "text-muted-foreground",
      )}
    >
      <span className="flex w-full items-center gap-2">
        <BotIcon
          shape={botShape(workspace, bot?.id ?? null)}
          className="size-4 shrink-0"
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate text-left">{name}</span>
        {agent && (state === "attention" || state === "done" || state === "working") && (
          <span
            role="img"
            aria-label={`Agent status: ${chatAgentStatus(agent).status}`}
            data-row-state={state}
            className="flex size-4 shrink-0 items-center justify-center"
          >
            {state === "working" ? (
              <AgentLoadingIcon className="size-3.5" />
            ) : (
              <SidebarDot dot={state} />
            )}
          </span>
        )}
        {!!count && (
          <span className="text-xs tabular-nums" aria-label={`${count} need you`}>
            {count}
          </span>
        )}
      </span>
      {detail && (
        // Under the name, past the icon and its gap.
        <span
          data-bot-detail
          className="block w-full truncate pl-6 text-left text-xs text-muted-foreground"
        >
          {detail}
        </span>
      )}
    </button>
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
  const { counts, latest } = useSupervisorSidebar(workspace);
  const [creating, setCreating] = useState(false);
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
          count={workspace?.supervisor ? counts.get(workspace.supervisor.id) : undefined}
          detail={workspace?.supervisor ? latest.get(workspace.supervisor.id) : undefined}
        />
        {(workspace?.bots ?? []).map((bot) => (
          <SupervisorNav
            key={bot.id}
            workspace={workspace}
            botId={bot.id}
            selected={selected === bot.id}
            onClick={() => onOpen(bot.id)}
            count={counts.get(bot.id)}
            detail={latest.get(bot.id) ?? bot.role}
          />
        ))}
      </div>
      {creating && (
        <NewBotDialog
          onCreate={async (name, role) => {
            if (!connection) throw new Error("Connect to this machine to make a bot.");
            const result = await connection.requestSupervisor(
              { kind: "create-bot", name, ...(role ? { role } : {}) },
              crypto.randomUUID(),
            );
            if (result.outcome.status === "error") throw new Error(result.outcome.message);
            const id = result.outcome.project?.id;
            if (id) onOpen(id);
          }}
          onClose={() => setCreating(false)}
        />
      )}
    </SidebarSection>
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

/**
 * Names a new bot, as the desktop's other small dialogs name things: the fields, then the main
 * button where those dialogs put theirs. The placeholders say what each field is; a role is
 * optional, so Create waits only for a name. The role choices under the field fill it in.
 */
function NewBotDialog({
  onCreate,
  onClose,
}: {
  onCreate: (name: string, role: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const canCreate = !!name.trim() && !pending;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent
        className="max-w-md"
        aria-describedby={undefined}
        showCloseButton={!pending}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          first.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canCreate) return;
            setPending(true);
            setError(null);
            void onCreate(name.trim(), role.trim())
              .then(onClose)
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not make the bot"),
              )
              .finally(() => setPending(false));
          }}
        >
          <div className="space-y-2">
            <Input
              ref={first}
              aria-label="Name"
              placeholder="Name"
              value={name}
              maxLength={60}
              disabled={pending}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
            <Input
              aria-label="Role"
              placeholder="Role"
              value={role}
              maxLength={200}
              disabled={pending}
              autoComplete="off"
              onChange={(event) => setRole(event.target.value)}
            />
            {/* Fills the role; the field stays free to edit or clear. */}
            <div role="group" aria-label="Role choices" className="flex flex-wrap gap-1.5">
              {BOT_ROLES.map((choice) => (
                <Button
                  key={choice}
                  type="button"
                  size="xs"
                  variant={botRole(role) === choice ? "secondary" : "outline"}
                  aria-pressed={botRole(role) === choice}
                  disabled={pending}
                  onClick={() => setRole(choice)}
                >
                  {choice}
                </Button>
              ))}
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!canCreate}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
