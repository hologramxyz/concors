import { useContext, useRef, useState, type ReactNode } from "react";
import type { SupervisorBot, WorkspaceSnapshot } from "@concors/protocol";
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
import { BOT_ROLES, botRole } from "./bot-roles";
import { BotAvatar } from "./bot-avatar";
import { botShape } from "./bot-shapes";

/**
 * Names a bot and gives it a role, as the desktop's other small dialogs name things: the fields,
 * then the main button where those dialogs put theirs. The placeholders say what each field is; a
 * role is optional, and the role choices under its field fill it in. Used to make a bot and, from
 * its avatar, to change one: then it starts from the bot's name and role, shows its avatar, and
 * Save waits for a change.
 */
export function BotDialog({
  title,
  submit,
  avatar,
  name: initialName = "",
  role: initialRole = "",
  onSubmit,
  onClose,
}: {
  title: string;
  submit: string;
  avatar?: ReactNode;
  name?: string;
  role?: string;
  onSubmit: (name: string, role: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [role, setRole] = useState(initialRole);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  const changed = name.trim() !== initialName.trim() || role.trim() !== initialRole.trim();
  const ready = !!name.trim() && changed && !pending;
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
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            setPending(true);
            setError(null);
            void onSubmit(name.trim(), role.trim())
              .then(onClose)
              .catch((cause: unknown) =>
                setError(cause instanceof Error ? cause.message : "Could not save the bot"),
              )
              .finally(() => setPending(false));
          }}
        >
          {avatar && <div className="flex justify-center">{avatar}</div>}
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
            <Button type="submit" disabled={!ready}>
              {submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** A bot's settings, from its avatar on its page or Edit in its sidebar row's menu. */
export function BotSettingsDialog({
  workspace,
  bot,
  working = false,
  onClose,
}: {
  workspace: Pick<WorkspaceSnapshot, "bots"> | null;
  bot: SupervisorBot;
  working?: boolean;
  onClose: () => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  return (
    <BotDialog
      key={bot.id}
      title={bot.name}
      submit="Save"
      name={bot.name}
      role={bot.role ?? ""}
      avatar={
        <BotAvatar
          shape={botShape(workspace, bot.id)}
          animate
          working={working}
          className="size-[40px] text-foreground"
          aria-hidden="true"
        />
      }
      onSubmit={async (name, role) => {
        if (!connection) throw new Error("Connect to this machine to change the bot.");
        const result = await connection.requestSupervisor(
          { kind: "update-bot", botId: bot.id, name, role },
          crypto.randomUUID(),
        );
        if (result.outcome.status === "error") throw new Error(result.outcome.message);
      }}
      onClose={onClose}
    />
  );
}
