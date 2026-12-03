import { Fragment, type ReactNode } from "react";
import { MessageSquarePlus, MessageSquareReply, MoreHorizontal, SmilePlus } from "lucide-react";
import type { DmCard, DmMember, DmMessage } from "@concors/api-client";
import { AgentMarkdown } from "@/agents/markdown";
import { AgentLoadingIcon } from "@/agents/activity";
import { BotLabel } from "@/bots/bot-label";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { openExternal } from "@/tauri";
import { MemberAvatar } from "@/direct-messages/avatars";
import { withMentions } from "@/direct-messages/mentions";
import { tagStatusLabel } from "@/direct-messages/model";
import { SessionCard } from "@/direct-messages/session-card";
import { cardKey } from "@/direct-messages/chat-panel-state";
import { splitWatchLinks } from "@/team/open-watch-link";
import { WatchLinkAnchor } from "@/team/watch-link-anchor";
import {
  messageTime,
  REACTION_EMOJI,
  reactionNames,
  repliesLabel,
  rowTime,
  shortTime,
} from "./model";

/*
 * One row of a channel or a thread, as Slack draws them: full width, the face and name on the
 * left, the same person again within five minutes without either (the time shows on hover), then
 * the text, live chat cards, reactions, and under a message with replies, who replied and when.
 * Hovering shows its tools: a reaction, Reply in thread, and … with Start a chat from this thread.
 */

export interface RowActions {
  me: { id: string; name: string };
  /** Joined: may react and reply. A reader of a public channel only reads. */
  joined: boolean;
  /** May start a chat on the machine this window is connected to. */
  canStart: boolean;
  openedCard: string | null;
  onOpenCard: (card: Extract<DmCard, { access: "open" }>) => void;
  onReact: (message: DmMessage, emoji: string) => void;
  onOpenThread: (message: DmMessage) => void;
  onStartChat: (threadId: string) => void;
}

/** A person's words with mentions as chips, watch links opening inside the app, and links. */
function channelBody(body: string, names: readonly string[]): ReactNode[] {
  return splitWatchLinks(body, window.location.origin).map((part, index) => {
    if (part.kind === "watch")
      return (
        <WatchLinkAnchor key={index} id={part.id} href={part.url}>
          {part.url}
        </WatchLinkAnchor>
      );
    const pieces = part.text.split(/(https?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;:!?])/g);
    return (
      <Fragment key={index}>
        {pieces.map((piece, at) =>
          at % 2 ? (
            <a
              key={at}
              href={piece}
              onClick={(event) => {
                event.preventDefault();
                void openExternal(piece);
              }}
              className="text-[var(--link)] hover:underline"
            >
              {piece}
            </a>
          ) : (
            <Fragment key={at}>{withMentions(piece, names)}</Fragment>
          ),
        )}
      </Fragment>
    );
  });
}

export function ChannelMessage({
  message,
  members,
  grouped,
  inThread = false,
  actions,
}: {
  message: DmMessage;
  members: ReadonlyMap<string, DmMember>;
  grouped: boolean;
  /** In the thread panel: no Reply in thread, no replies row. */
  inThread?: boolean;
  actions: RowActions;
}) {
  const author = message.author;
  if (author.kind === "system")
    return (
      <p
        data-dm-message="system"
        className="py-1 text-center text-xs text-muted-foreground"
        style={{ paddingInline: "var(--ch-pad)" }}
      >
        {message.body}
      </p>
    );
  const names = [...members.values()].map((m) => m.name);
  const pending = message.tags.flatMap((tag) => {
    const label = tagStatusLabel(members.get(tag.memberId)?.name ?? "The bot", tag.status);
    return label ? [label] : [];
  });
  const threadId = message.threadId ?? message.id;
  const face = grouped ? (
    <time
      dateTime={message.createdAt}
      className="pt-px text-xs leading-5 whitespace-nowrap text-muted-foreground tabular-nums opacity-0 group-hover/row:opacity-100"
    >
      {shortTime(message.createdAt)}
    </time>
  ) : author.kind === "bot" ? (
    <MemberAvatar
      member={{
        kind: "bot",
        name: author.name,
        color: author.color,
        botId: author.memberId ? members.get(author.memberId)?.botId : undefined,
      }}
      size={27}
      live
      className="mt-0.5 w-8 justify-center"
    />
  ) : (
    <MemberAvatar
      member={{ kind: "person", name: author.name, color: null }}
      size={32}
      className="mt-0.5"
    />
  );
  return (
    <article
      data-ch-message={message.id}
      data-dm-message={author.kind}
      className="group/row relative flex gap-3 focus-within:bg-muted/40 hover:bg-muted/40"
      style={{
        margin: "0 calc(-1 * var(--ch-pad))",
        padding: grouped ? "2px var(--ch-pad)" : "8px var(--ch-pad) 4px",
      }}
    >
      {/* One fixed slot for the face or the time, so grouped rows line up with the first. */}
      <div className="flex w-8 min-w-8 shrink-0 items-start justify-center">{face}</div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <span className="font-medium">{author.name}</span>
            {author.kind === "bot" && <BotLabel />}
            <time className="text-xs text-muted-foreground" dateTime={message.createdAt}>
              {rowTime(message.createdAt, !inThread)}
            </time>
          </p>
        )}
        {author.kind === "bot" ? (
          <AgentMarkdown>{message.body}</AgentMarkdown>
        ) : (
          message.body && (
            <div className="chat-markdown break-words">
              <p className="whitespace-pre-wrap">{channelBody(message.body, names)}</p>
            </div>
          )
        )}
        {message.cards.length > 0 && (
          <div className="mt-2 flex flex-col gap-2">
            {message.cards.map((card) => (
              <SessionCard
                key={card.id}
                card={card}
                open={card.access === "open" && actions.openedCard === cardKey(card)}
                onOpen={actions.onOpenCard}
              />
            ))}
          </div>
        )}
        {pending.map((label) => (
          <p
            key={label}
            role="status"
            className="mt-2 flex items-center gap-2 text-xs text-muted-foreground"
          >
            <AgentLoadingIcon className="size-3.5" />
            {label}
          </p>
        ))}
        <Reactions message={message} actions={actions} />
        {!inThread && message.replyCount > 0 && (
          <RepliesRow message={message} onOpen={() => actions.onOpenThread(message)} />
        )}
      </div>
      {actions.joined && (
        <Tools
          message={message}
          inThread={inThread}
          actions={actions}
          onStart={() => actions.onStartChat(threadId)}
        />
      )}
    </article>
  );
}

function Reactions({ message, actions }: { message: DmMessage; actions: RowActions }) {
  if (!message.reactions.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1" aria-label="Reactions">
      {message.reactions.map((reaction) => {
        const names = reactionNames(reaction, actions.me.id);
        return (
          <SidebarTooltip key={reaction.emoji} place="title-bar" content={names}>
            <button
              type="button"
              aria-pressed={reaction.mine}
              aria-label={`${reaction.emoji} ${reaction.count}, ${names}`}
              disabled={!actions.joined}
              onClick={() => actions.onReact(message, reaction.emoji)}
              className="flex h-6 items-center gap-1 rounded-full border bg-muted px-2 text-xs hover:bg-accent disabled:pointer-events-none"
              style={reaction.mine ? { borderColor: "var(--link)" } : undefined}
            >
              <span aria-hidden="true">{reaction.emoji}</span>
              <span
                aria-hidden="true"
                className={`tabular-nums ${reaction.mine ? "text-[var(--link)]" : "text-muted-foreground"}`}
              >
                {reaction.count}
              </span>
            </button>
          </SidebarTooltip>
        );
      })}
      {actions.joined && (
        <ReactionPicker
          onPick={(emoji) => actions.onReact(message, emoji)}
          className="flex h-6 items-center rounded-full border px-1.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 hover:text-foreground focus-visible:opacity-100 aria-expanded:opacity-100"
          iconClassName="size-3.5"
        />
      )}
    </div>
  );
}

/** The smiley: six emoji to pick from. */
function ReactionPicker({
  onPick,
  className,
  iconClassName,
}: {
  onPick: (emoji: string) => void;
  className: string;
  iconClassName: string;
}) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger aria-label="Add a reaction" title="Add a reaction" className={className}>
        <SmilePlus className={iconClassName} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max">
        <div role="group" aria-label="Reactions to add" className="flex gap-0.5 p-0.5">
          {REACTION_EMOJI.map((emoji) => (
            <DropdownMenuItem
              key={emoji}
              aria-label={`React ${emoji}`}
              onSelect={() => onPick(emoji)}
              className="flex size-8 items-center justify-center p-0 text-base"
            >
              {emoji}
            </DropdownMenuItem>
          ))}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RepliesRow({ message, onOpen }: { message: DmMessage; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-1.5 flex max-w-full items-center gap-2 rounded-md py-0.5 pr-2 text-xs hover:bg-muted/70"
    >
      <span className="flex shrink-0 items-center -space-x-1" aria-hidden="true">
        {message.replyAuthors.slice(0, 3).map((who, index) => (
          <MemberAvatar
            key={index}
            member={
              who.kind === "bot"
                ? { kind: "bot", name: who.name, color: who.color }
                : { kind: "person", name: who.name, color: null }
            }
            size={18}
            className="ring-2 ring-background"
          />
        ))}
      </span>
      <span className="shrink-0 font-medium text-[var(--link)]">
        {repliesLabel(message.replyCount)}
      </span>
      {message.lastReplyAt && (
        <span className="min-w-0 truncate text-muted-foreground">
          Last reply {messageTime(message.lastReplyAt)}
        </span>
      )}
    </button>
  );
}

function Tools({
  message,
  inThread,
  actions,
  onStart,
}: {
  message: DmMessage;
  inThread: boolean;
  actions: RowActions;
  onStart: () => void;
}) {
  const button =
    "flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted";
  return (
    <div className="absolute top-1 right-2 z-10 flex items-center gap-0.5 rounded-lg border bg-background p-0.5 opacity-0 shadow-xs group-focus-within/row:opacity-100 group-hover/row:opacity-100 has-[[aria-expanded=true]]:opacity-100">
      <ReactionPicker
        onPick={(emoji) => actions.onReact(message, emoji)}
        className={button}
        iconClassName="size-4"
      />
      {!inThread && (
        <button
          type="button"
          onClick={() => actions.onOpenThread(message)}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <MessageSquareReply className="size-3.5" aria-hidden="true" />
          Reply in thread
        </button>
      )}
      {actions.canStart && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger aria-label="More message actions" className={button}>
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-max">
            {!inThread && (
              <DropdownMenuItem onSelect={() => actions.onOpenThread(message)}>
                <MessageSquareReply aria-hidden="true" />
                Reply in thread
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onSelect={onStart}>
              <MessageSquarePlus aria-hidden="true" />
              Start a chat from this thread
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Slack's red line where the reader stopped reading. */
export function NewLine() {
  return (
    <div
      role="separator"
      aria-label="New messages"
      className="flex items-center gap-2 py-1 text-xs font-medium text-destructive"
    >
      <span className="h-px flex-1 bg-destructive" />
      <span className="shrink-0">New</span>
    </div>
  );
}

/** The day line: its label stays at the top while that day's messages scroll under it. */
export function DayLine({ label }: { label: string }) {
  // Only the label sticks to the top; the rule stays where the day starts, so it never runs
  // through the messages scrolling under the label.
  return (
    <>
      <div className="relative h-0" aria-hidden="true">
        <span className="absolute inset-x-0 top-[19px] h-px bg-border" />
      </div>
      <div className="pointer-events-none sticky top-0 z-[5] flex items-center justify-center py-2 text-xs text-muted-foreground">
        <span className="pointer-events-auto rounded-full border bg-background px-3 py-0.5 leading-4 font-medium">
          {label}
        </span>
      </div>
    </>
  );
}
