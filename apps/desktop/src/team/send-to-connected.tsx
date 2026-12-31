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
import {
  canSubmit,
  sendOutcome,
  UNCONFIRMED,
  type ConnectedBot,
  type ExternalProvider,
} from "./external-provider";
import { useShareAction } from "./use-share-action";

// A connected bot cannot see the chat or the machine, so the form says what it does get.
const leaves = (provider: ExternalProvider, name: string) =>
  provider === "devin"
    ? `Only this text goes to ${name}. It works in Devin, not in this chat.`
    : `Only this text goes to ${name}. Its answer shows in its chat here.`;

// How long the form waits for the bot's service to take a message: about 20 seconds. The server
// gives the service 15, so its own word on a slow delivery normally arrives first.
const WAITS = 28;
const WAIT_MS = 750;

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
  // What the bot's service said about the last send, when it did not take it.
  const [note, setNote] = useState("");
  const status = room.data?.external;
  const blocked = !!room.data && !canSubmit(status);
  const submit = async () => {
    const body = text.trim();
    if (!body || blocked) return;
    if (body !== retry.current.key) retry.current = { key: body, id: crypto.randomUUID() };
    const { id } = retry.current;
    setNote("");
    await api.sendTeamMessage(team, roomId, { id, text: body, binding: null, external: provider });
    // The server answers before the bot's service has the message, so wait for what it said.
    let outcome: ReturnType<typeof sendOutcome> = "waiting";
    let unsure = false;
    for (let tries = 0; outcome === "waiting" && tries < WAITS; tries++) {
      if (tries) await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      const chat = await api.teamRoom(team, roomId);
      // A Grok Bot answers in this chat, so only the request the server keeps says it was taken.
      const kept =
        provider === "grok-bot" && chat.external?.state !== "sending"
          ? await api.grokTasks(team).then(
              (list) => list.tasks.some((task) => task.id === id + ":" + bot.id),
              // A server without the list cannot say, so the chat alone decides.
              () => undefined,
            )
          : undefined;
      // A service that never answered may still have the message. And without the list, a Grok
      // Bot's message after ours may be its answer or a refusal.
      unsure =
        chat.external?.state === "uncertain" || (provider === "grok-bot" && kept === undefined);
      outcome = sendOutcome(chat, id, bot.id, kept);
    }
    room.resource.invalidate();
    if (outcome === "waiting") {
      // The chat stays busy until the service answers, so there is nothing to send again here.
      setNote(UNCONFIRMED);
      return;
    }
    if (outcome !== "sent") {
      // The service did not take it, so the same text is a new message next time. When that is
      // not certain the id is kept, so sending again cannot start the work twice.
      if (!unsure) retry.current = { key: "", id: "" };
      setNote(outcome.note);
      return;
    }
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
          {/* While a send waits for the service the chat is busy with it, which is not a fault. */}
          {(note || (blocked && !busy)) && (
            <p role="status" className="text-xs wrap-anywhere text-fg-secondary">
              {note ||
                (status?.detail ??
                  `${bot.name} can’t take a message now. Open its chat to check it.`)}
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
