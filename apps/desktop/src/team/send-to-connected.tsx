import { useRef, useState } from "react";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Textarea } from "@/components/ui/textarea";
import { useApiResource } from "@/data/api-resource";
import { canSubmit, type ConnectedBot, type ExternalProvider } from "./external-provider";
import { useShareAction } from "./use-share-action";

// A connected bot cannot see the chat or the machine, so the form says what it does get.
const leaves = (provider: ExternalProvider, name: string) =>
  provider === "devin"
    ? `Only this text goes to ${name}. It works in Devin, not in this chat.`
    : `Only this text goes to ${name}. Its answer shows in its chat here.`;

/**
 * Gives a task to a connected bot (Devin, Grok). Such a bot cannot steer a chat on this machine,
 * so nothing is assigned: the task's goal is sent to the bot's private chat as the person's own
 * message, exactly as typing it there would, and the bot's work then shows as its own row in Tasks.
 * The chat the task came from is left as it is.
 */
export function SendToConnected({
  team,
  target,
  title,
  close,
  sent,
}: {
  team: string;
  target: ConnectedBot;
  title: string;
  close: () => void;
  sent: () => void;
}) {
  const { bot, provider, roomId } = target;
  const room = useApiResource("team-room:" + team + ":" + roomId, () => api.teamRoom(team, roomId));
  const { run, busy, error } = useShareAction();
  const [text, setText] = useState(title.slice(0, 4000));
  // A retry of the same text reuses its id, so a lost receipt cannot send it twice.
  const retry = useRef({ key: "", id: "" });
  const status = room.data?.external;
  const blocked = !!room.data && !canSubmit(status);
  const submit = async () => {
    const body = text.trim();
    if (!body || blocked) return;
    if (body !== retry.current.key) retry.current = { key: body, id: crypto.randomUUID() };
    await api.sendTeamMessage(team, roomId, {
      id: retry.current.id,
      text: body,
      binding: null,
      external: provider,
    });
    room.resource.invalidate();
    sent();
    close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send to {bot.name}</DialogTitle>
          <DialogDescription>{leaves(provider, bot.name)}</DialogDescription>
        </DialogHeader>
        <DialogBody className={fieldStack}>
          <Field label="Goal">
            <Textarea
              autoFocus
              className="max-h-48 min-h-12 resize-none"
              value={text}
              maxLength={4000}
              placeholder="Fix the failing checkout test"
              onChange={(e) => setText(e.currentTarget.value)}
            />
          </Field>
          {blocked && (
            <p role="status" className="text-xs text-fg-secondary">
              {status?.detail ?? `${bot.name} can’t take a message now. Open its chat to check it.`}
            </p>
          )}
          {error}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={busy || blocked || !room.data || !text.trim()}
            onClick={() => void run(submit)}
          >
            Send to {bot.name}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
