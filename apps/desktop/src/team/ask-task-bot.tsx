import { useContext, useRef, useState } from "react";
import { ArrowUp, AtSign, ArrowUpRight, Check, LoaderCircle } from "lucide-react";
import { isPersonalBotChat } from "@concors/protocol";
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
import { useAgentBots } from "./agent-bots";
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
  card?:
    | { ask: () => void }
    | { review: (draft: string) => void }
    | { dismiss: () => void; draft: string };
}) {
  const { user, home, team, data, solo, soloData, go, goSolo } = useTeam();
  const binding = useContext(TeamBindingContext);
  // Board IDs are meaningful only in their own space. A local chat can be referenced in
  // either kind of private bot conversation, with the destination visible before sending.
  const spaces = [
    ...(target.kind === "chat" && solo ? [{ space: solo, data: soloData, open: goSolo }] : []),
    ...(team ? [{ space: team, data, open: go }] : []),
  ];
  const { bots: localBots, connection, available } = useAgentBots();
  // Managed agents cannot inspect a personal bot's chat, even by session ID.
  const privateChat =
    target.kind === "chat" &&
    connection?.agents.some((a) => a.id === target.sessionId && isPersonalBotChat(a));
  const managed = (privateChat ? [] : spaces).flatMap(({ space, data, open }) => {
    const view = data.data;
    if (!view) return [];
    return view.bots
      .filter((b) => b.canDm)
      .map((bot) => ({
        ...bot,
        kind: "managed" as const,
        space: space.id,
        label: [space.name, "Managed"],
        view,
        data,
        open,
      }));
  });
  // Only a coding session can be sent to a local bot. Shared work stays managed.
  const local =
    available && target.kind === "chat" && !privateChat
      ? localBots.map((agent) => ({
          kind: "agent" as const,
          name: agent.personalBot.name,
          appearance: null,
          id: agent.id,
          bot: agent.personalBot.id,
          space: "agent",
          label: ["Your agent", agent.providerLabel ?? agent.provider],
        }))
      : [];
  const bots = [...local, ...managed];
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(card && "draft" in card ? card.draft : "");
  const [choice, setChoice] = useState<{ space: string; id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<{ name: string; open: () => void } | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const retry = useRef({ key: "", id: "" });
  if (!bots.length) return null;

  const { options, instruction, recipient } = taskMention(bots, text, choice);
  const own = recipient?.kind === "agent";
  const message = taskRequest(target, instruction);
  const offline = own ? !available : target.kind === "chat" && !binding;
  const ready = recipient && instruction && message.length <= 4000 && !offline && !busy;
  const choose = (bot: (typeof bots)[number]) => {
    setChoice({ space: bot.space, id: bot.id, name: bot.name });
    setText(`@${bot.name} ${instruction}`);
    setError("");
    field.current?.focus();
  };
  const send = async () => {
    if (!ready || !recipient) return;
    if (!own && home.data && home.data.micros < home.data.turnReserve) {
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
      if (recipient.kind === "agent") {
        if (
          !connection ||
          !connection.agents.some(
            (agent) => agent.id === recipient.id && agent.personalBot?.id === recipient.bot,
          )
        )
          throw new Error("Reconnect the machine where you created this bot.");
        const { outcome } = await connection.requestAgent(
          { kind: "queue-add", sessionId: recipient.id, text: message },
          id,
        );
        if (outcome.status === "error") throw new Error(outcome.message);
        retry.current.key = "";
        setSent({ name: recipient.name, open: () => go("agent-bot", recipient.bot) });
        return;
      }
      if (!user) throw new Error("Sign in to use a managed bot.");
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

  // Overview used one Supervisor. Keep its one-line prompt, then let the person
  // choose the private recipient and see the account or credits before sending.
  if (card && "review" in card)
    return (
      <form
        data-needs-you-reply=""
        // The popup's own surface, radius and left edge, so it reads as the foot of it.
        className="relative flex shrink-0 items-center gap-ds-2 rounded-ds-xl ds-glass-rim ds-floating py-ds-2 pr-ds-2 pl-ds-6 outline-transparent [--ds-floating-edge:var(--ds-glass-shade)] has-data-keyboard-focus:outline-1 has-data-keyboard-focus:-outline-offset-1 has-data-keyboard-focus:outline-focus pointer-coarse:min-h-(--ds-size-touch)"
        onSubmit={(event) => {
          event.preventDefault();
          if (text.trim()) card.review(text);
        }}
      >
        <AtSign className="size-ds-icon-sm text-fg-secondary" />
        <input
          aria-label="Ask a bot about this"
          placeholder="Ask a bot about this"
          className="min-w-0 flex-1 bg-transparent text-ui outline-none placeholder:text-fg-tertiary"
          value={text}
          maxLength={4000}
          onChange={(event) => setText(event.target.value)}
        />
        <Button
          type="submit"
          size="icon-sm"
          disabled={!text.trim()}
          aria-label="Choose a bot"
          title="Choose a bot"
        >
          <ArrowUp />
        </Button>
      </form>
    );
  if (card && "ask" in card)
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="font-normal text-fg-secondary"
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
          <Button variant="outline" size="md" aria-label="Ask a bot" title="Ask a bot">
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
              <p role="status" className="flex items-center gap-ds-2 text-ui">
                <Check className="size-ds-icon-sm text-status-success-mark" /> Sent privately to @
                {sent.name}.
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
                    <span className="ml-auto truncate text-xs text-fg-secondary">
                      <span className="mr-ds-2">{bot.label[0]}</span> {bot.label[1]}
                    </span>
                  </Button>
                ))}
                {!options.length && (
                  <p className="text-ui text-fg-secondary">
                    No matching bot. Type @ to see available bots.
                  </p>
                )}
              </div>
              <p className="text-xs text-fg-secondary">
                {own ? (
                  "Your agent can read this chat and send it work. No Concors credits."
                ) : !recipient && local.length ? (
                  "Choose a bot to see which account it uses."
                ) : (
                  <>
                    {target.kind === "chat"
                      ? "The bot can read this chat and work on your machine. Your request is private."
                      : binding
                        ? "Your request is private. The bot can update this board and work on your machine."
                        : "Your request is private. Reconnect your machine for coding work. The bot can still update the board."}{" "}
                    Uses your bot credits.
                  </>
                )}
              </p>
              {(error || offline || message.length > 4000) && (
                <p className="text-ui text-status-danger" role="alert">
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
