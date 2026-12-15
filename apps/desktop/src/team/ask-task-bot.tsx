import { useContext, useRef, useState } from "react";
import { AtSign, ArrowUpRight, Check, LoaderCircle } from "lucide-react";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { BotAvatar } from "./avatars";
import { ensureBotRoom } from "./bot-room";
import { TeamBindingContext, useTeam } from "./state";
import { taskMention, taskRequest, type TaskTarget } from "./task-mention";

/** Asking is a private bot turn. The board comment and the agent's own composer stay untouched. */
export function AskTaskBot({
  target,
  title,
  card,
}: {
  target: TaskTarget;
  title: string;
  /** Keep the request above moving cards so a status change can't discard a draft. */
  card?: { ask: () => void } | { dismiss: () => void };
}) {
  const { user, home, team, data, solo, soloData, go, goSolo } = useTeam();
  const binding = useContext(TeamBindingContext);
  // Board IDs are meaningful only in their own space. A local chat can be referenced in
  // either kind of private bot conversation, with the destination visible before sending.
  const spaces = [
    ...(target.kind === "chat" && solo ? [{ space: solo, data: soloData, open: goSolo }] : []),
    ...(team ? [{ space: team, data, open: go }] : []),
  ];
  const bots = spaces.flatMap(({ space, data, open }) => {
    const view = data.data;
    if (!view) return [];
    return view.bots
      .filter((b) => b.canDm)
      .map((bot) => ({
        ...bot,
        space: space.id,
        label: space.name,
        view,
        data,
        open,
      }));
  });
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<{ space: string; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ name: string; open: () => void } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const retry = useRef({ key: "", id: "" });
  if (!user || !bots.length) return null;

  const { options, instruction, recipient } = taskMention(bots, text, choice);
  const message = taskRequest(target, instruction);
  const offline = target.kind === "chat" && !binding;
  const ready = recipient && instruction && message.length <= 4000 && !offline && !busy;
  const choose = (bot: (typeof bots)[number]) => {
    setChoice({ space: bot.space, id: bot.id, name: bot.name });
    setText(`@${bot.name} ${instruction}`);
    setError("");
    field.current?.focus();
  };
  const send = async () => {
    if (!ready || !recipient) return;
    if (home.data && home.data.micros < home.data.turnReserve) {
      setError("Not enough bot credits. Check Settings → Usage.");
      void home.refresh();
      return;
    }
    setBusy(true);
    setError("");
    // Keep the request ID if the network loses the receipt. The server deduplicates it.
    const key = JSON.stringify([user, recipient.space, recipient.id, message, binding]);
    if (retry.current.key !== key) retry.current = { key, id: crypto.randomUUID() };
    const { id } = retry.current;
    try {
      const room = await ensureBotRoom(recipient.space, recipient.view, user, recipient.id);
      await api.sendTeamMessage(recipient.space, room, { id, text: message, binding });
      retry.current.key = "";
      // A poll may have started before the first DM was created. Refresh the room list
      // before offering its link, and discard a cached thread from a previous visit.
      apiCache().invalidate("team-room:" + recipient.space + ":" + room);
      recipient.data.resource.invalidate();
      void home.refresh();
      await recipient.data.refresh();
      setSent({ name: recipient.name, open: () => recipient.open("room", room) });
    } catch (cause) {
      setError(describeAuthError(cause));
    } finally {
      setBusy(false);
    }
  };

  if (card && "ask" in card)
    return (
      <Button
        type="button"
        size="xs"
        variant="ghost"
        className="gap-1 px-1.5 text-xs font-normal text-muted-foreground"
        title="Ask a bot"
        aria-label={`Ask a bot about ${title}`}
        onClick={card.ask}
      >
        <AtSign /> Ask
      </Button>
    );
  const visible = open || !!card;
  return (
    <Dialog
      open={visible}
      onOpenChange={(next) => {
        if (!next) card?.dismiss();
        setOpen(next);
        if (!next && sent) {
          setText("");
          setChoice(null);
          setSent(null);
        }
      }}
    >
      {!card && (
        <DialogTrigger asChild>
          <Button variant="outline" size="sm" aria-label="Ask a bot" title="Ask a bot">
            <AtSign /> <span className="hidden sm:inline">Ask a bot</span>
          </Button>
        </DialogTrigger>
      )}
      {visible && (
        <DialogContent className="max-w-md gap-4">
          <DialogHeader>
            <DialogTitle>Ask a bot</DialogTitle>
            <DialogDescription className="truncate">{title}</DialogDescription>
          </DialogHeader>
          {sent ? (
            <>
              <p role="status" className="flex items-center gap-2 text-ui">
                <Check className="size-4" /> Sent privately to @{sent.name}.
              </p>
              <DialogFooter>
                <Button onClick={sent.open}>
                  Open bot chat <ArrowUpRight />
                </Button>
              </DialogFooter>
            </>
          ) : (
            <form
              className="grid min-w-0 gap-3"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <Textarea
                ref={field}
                aria-label="Bot request"
                placeholder="@bot What should it do?"
                rows={3}
                value={text}
                disabled={busy}
                onChange={(e) => {
                  const value = e.target.value;
                  setText(value);
                  if (choice && !value.startsWith(`@${choice.name} `)) setChoice(null);
                  setError("");
                }}
                onKeyDown={(e) => {
                  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
                  if (e.metaKey || e.ctrlKey) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  } else if (!e.shiftKey && !instruction && options.length === 1 && options[0]) {
                    e.preventDefault();
                    choose(options[0]);
                  }
                }}
              />
              <div
                className="max-h-44 space-y-1 overflow-y-auto"
                aria-label="Available bots"
                role="group"
              >
                {(recipient && (choice || instruction) ? [recipient] : options).map((bot) => (
                  <Button
                    type="button"
                    key={bot.id}
                    variant={recipient === bot ? "secondary" : "ghost"}
                    className="w-full justify-start"
                    disabled={busy}
                    onClick={() => choose(bot)}
                  >
                    <BotAvatar name={bot.name} appearance={bot.appearance} />
                    <span className="truncate">@{bot.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {bot.label}
                    </span>
                  </Button>
                ))}
                {!options.length && (
                  <p className="text-ui text-muted-foreground">
                    No matching bot. Type @ to see available bots.
                  </p>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {target.kind === "chat"
                  ? "The bot can read this chat and work on your machine. Your request is private."
                  : binding
                    ? "Your request is private. The bot can update this board and work on your machine."
                    : "Your request is private. Reconnect your machine for coding work. The bot can still update the board."}{" "}
                Uses your bot credits.
              </p>
              {(error || offline || message.length > 4000) && (
                <p className="text-ui text-destructive" role="alert">
                  {error ||
                    (offline
                      ? "Reconnect this machine to ask about this chat."
                      : "Shorten your request to include the task reference.")}
                </p>
              )}
              <DialogFooter>
                <Button type="submit" className="max-w-full" disabled={!ready}>
                  {busy && <LoaderCircle className="animate-spin" />}
                  <span className="truncate">
                    {recipient ? `Send to @${recipient.name}` : "Send request"}
                  </span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}
