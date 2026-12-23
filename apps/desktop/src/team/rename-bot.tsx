import { useState } from "react";
import { Pencil } from "lucide-react";
import type { TeamView } from "@concors/api-client";
import type { DaemonConnection } from "@concors/daemon-client";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import type { AgentBot } from "./agent-bots";
import { useSubmit } from "./use-submit";

export function ManagedBotRename({
  bot,
  teamId,
  user,
  refresh,
}: {
  bot: TeamView["bots"][number];
  teamId: string;
  user: string | null;
  refresh: () => Promise<unknown>;
}) {
  if (bot.owner !== user) return null;
  return (
    <RenameBot
      name={bot.name}
      save={async (name) => {
        // External providers support only a name change. Leave all runtime settings alone.
        await api.teamCommand(teamId, { kind: "configure_bot", botId: bot.id, name });
        await refresh();
      }}
    />
  );
}

export function PersonalBotRename({
  agent,
  connection,
  canEdit,
}: {
  agent: AgentBot;
  connection: DaemonConnection | null;
  canEdit: boolean;
}) {
  if (!canEdit || !connection) return null;
  const { name, role, instructions } = agent.personalBot;
  return (
    <RenameBot
      name={name}
      save={async (next) => {
        const { outcome } = await connection.requestAgent(
          {
            kind: "edit-personal-bot",
            sessionId: agent.id,
            expectedRevision: agent.revision,
            profile: { name: next, role, instructions },
          },
          crypto.randomUUID(),
        );
        if (outcome.status === "error") throw new Error(outcome.message);
      }}
    />
  );
}

interface RenameProps {
  name: string;
  save: (name: string) => Promise<void>;
}

function RenameBot(props: RenameProps) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title="Rename bot"
          aria-label="Rename bot"
          className="text-fg-secondary"
        >
          <Pencil className="size-ds-icon-xs" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Rename bot</DialogTitle>
          <DialogDescription>
            Renaming changes how you @mention the bot. Your conversations stay here.
          </DialogDescription>
        </DialogHeader>
        <RenameForm {...props} close={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ name, save, close }: RenameProps & { close: () => void }) {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    const next = String(form.get("name") ?? "")
      .trim()
      .toLowerCase();
    if (next !== name) await save(next);
    close();
  });
  return (
    <form className={fieldStack} onSubmit={onSubmit}>
      <Field label="Bot name" error={error && <span role="alert">{error}</span>}>
        <Input
          required
          name="name"
          defaultValue={name}
          maxLength={31}
          pattern="[a-zA-Z][a-zA-Z0-9_\-]*"
          title="Start with a letter. Use letters, numbers, underscores or hyphens."
          autoCapitalize="none"
          spellCheck={false}
          onFocus={(e) => e.currentTarget.select()}
          disabled={busy}
        />
      </Field>
      <DialogFooter>
        <Button type="button" variant="ghost" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {busy ? "Saving…" : "Save name"}
        </Button>
      </DialogFooter>
    </form>
  );
}
