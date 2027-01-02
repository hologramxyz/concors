import { useEffect, useLayoutEffect, useState, type ReactNode, type RefObject } from "react";
import { ApiError, type TeamRoomView, type TeamView } from "@concors/api-client";
import { AgentMarkdown } from "@/agents/markdown";
import { api } from "@/auth/api";
import type { Resource } from "@/data/resource-cache";
import { BotAvatar } from "./avatars";
import { BubbleLive, BubbleParts, BubbleWorking } from "./bot-bubbles";
import { MentionText, MessageAuthor } from "./parts";
import { replyParts } from "./reply-parts";
import { showEnd } from "./show-end";
import { workingLabel } from "./working-label";
import { THINKING, type WorkingFace } from "./working-face";
import { WorkingStatus } from "./working-status";

type Turn = TeamRoomView["turns"][number];

// The native bridge only supports request/response calls. Its room reads also
// carry the latest snapshot and use a shorter interval while an answer is live.
export const canStreamReplies = "streamTeamReply" in api;

/** Each run has its own cursor. Room polls and a reconnect can both be behind the live text. */
function useReply(
  team: string,
  room: string,
  turn: Turn | undefined,
  resource: Resource<TeamRoomView>,
) {
  // The live frame belongs to its turn: a row that moves on to the next turn starts from that one's.
  const [live, setLive] = useState(() => ({ id: turn?.id, frame: turn?.stream }));
  const enabled = turn?.stream !== undefined && canStreamReplies;
  const id = turn?.id;
  useEffect(() => {
    if (!enabled || !id) return;
    let connection: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let wait = 400;
    const disconnect = () => {
      clearTimeout(retry);
      connection?.abort();
    };
    const connect = async () => {
      disconnect();
      if (document.hidden || !navigator.onLine) return;
      connection = new AbortController();
      const { signal } = connection;
      try {
        const done = await api.streamTeamReply(team, room, id, signal, (frame) => {
          setLive((previous) =>
            previous.id !== id || !previous.frame || frame.seq > previous.frame.seq
              ? { id, frame }
              : previous,
          );
        });
        if (signal.aborted) return;
        if (done) {
          // A poll started before settlement may still be in flight.
          resource.invalidate();
          void resource.load(0, true);
          return;
        }
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          void resource.load(0, true);
          return;
        }
      }
      retry = setTimeout(() => void connect(), wait);
      wait = Math.min(5000, wait * 2);
    };
    const resume = () => void connect();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    window.addEventListener("offline", disconnect);
    resume();
    return () => {
      disconnect();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", disconnect);
    };
  }, [team, room, id, enabled, resource]);
  const frame = live.id === id ? live.frame : undefined;
  const current = frame && (!turn?.stream || frame.seq > turn.stream.seq) ? frame : turn?.stream;
  return { text: current?.text ?? "", status: current?.status };
}

export function WorkingRow({
  bot,
  direct = false,
  face = THINKING,
  quiet = false,
  arriveAfter,
}: {
  bot: TeamView["bots"][number] | undefined;
  direct?: boolean;
  /** In a bot conversation it arrives like a message, after your own (BubbleWorking). */
  arriveAfter?: number | undefined;
  /**
   * What the turn says it is doing (a personal bot's: working-face.ts): the character's state, the
   * loader and the word. A team bot's turn says nothing more, so it is thinking (THINKING).
   */
  face?: WorkingFace | undefined;
  /** The row reports something that is over, not work under way: its words alone, as said. */
  quiet?: boolean;
}) {
  // The row shows one short word; its accessible name says in full what the turn does.
  const status = face.word;
  // In a bot conversation, the working avatar in the bubbles' avatar column, under the last one.
  if (direct)
    return (
      <BubbleWorking
        role="status"
        aria-label={quiet ? face.label : workingLabel(face.label)}
        data-team-working=""
        status={status}
        loader={face.loader}
        quiet={quiet}
        arriveAfter={arriveAfter}
        avatar={
          <BotAvatar
            name={bot?.name ?? "bot"}
            appearance={bot?.appearance}
            size={24}
            working={face.state !== "needsInput"}
            state={face.state}
          />
        }
      />
    );
  return <ChannelReply bot={bot} status={status} label={face.label} text="" />;
}

/**
 * A bot's reply in a channel while it is written, from working to the last word in one shape: the
 * 36px avatar, the bot's name, then the reply's first line, which holds the dots (and what the bot
 * is doing) until the words take their place. The avatar and name never move.
 */
function ChannelReply({
  bot,
  status = THINKING.word,
  label = THINKING.label,
  text,
  view,
  turn,
}: {
  bot: TeamView["bots"][number] | undefined;
  /** The word on its first line while it works: a team bot's is always Thinking. */
  status?: string | undefined;
  /** What it is doing in full, for the row's accessible name. */
  label?: string | undefined;
  text: string;
  view?: TeamView;
  turn?: string | undefined;
}) {
  return (
    <div
      {...(text
        ? { "data-team-stream": turn, "aria-busy": true, "aria-live": "off" as const }
        : { role: "status", "aria-label": workingLabel(label), "data-team-working": "" })}
      className="selectable mb-5 min-w-0 wrap-anywhere"
    >
      <div className="mt-3 flex items-start gap-ds-2 py-1">
        <BotAvatar name={bot?.name ?? "bot"} appearance={bot?.appearance} size={36} working />
        <div className="min-w-0 text-ui leading-[24px]">
          <div className="flex items-baseline gap-ds-2">
            <MessageAuthor
              author={{ kind: "bot", name: bot?.name ?? "Unknown bot" }}
              className="font-bold"
            />
          </div>
          {text && view ? (
            <MentionText text={text} view={view} />
          ) : (
            // The first line of the reply, where the words will be.
            <div className="flex h-[24px] items-center">
              <WorkingStatus label={status} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function StreamingReply({
  team,
  room,
  turn,
  bot: botOf,
  view,
  direct,
  showWorking,
  resource,
  nearEnd,
  end,
  onText,
  onTalking,
  avatar,
  arriveAfter,
}: {
  team: string;
  room: string;
  turn: Turn | undefined;
  /** Whose reply it is before the turn says. */
  bot?: TeamView["bots"][number] | undefined;
  view: TeamView;
  direct: boolean;
  showWorking: boolean;
  resource: Resource<TeamRoomView>;
  nearEnd: RefObject<boolean>;
  end: RefObject<HTMLDivElement | null>;
  /** What it shows, so the settled reply that replaces it is known as the same words. */
  onText?: (prompt: string, text: string) => void;
  /** Its first words have arrived: the bot is pleased once (`success`, on its kept avatar). */
  onTalking?: (prompt: string) => void;
  /**
   * Its avatar in a bot conversation, when the conversation keeps it (useAvatarKeeper) so the
   * stored reply that replaces this row has the very same one.
   */
  avatar?: ReactNode;
  /** In a bot conversation the row arrives like a message, after your own (BubbleLive). */
  arriveAfter?: number | undefined;
}) {
  // `status`: what it is doing while a tool runs ("" before it says), from servers that say.
  const { text, status } = useReply(team, room, turn, resource);
  const bot = (turn && view.bots.find((b) => b.id === turn.botId)) ?? botOf;
  if (turn && text) onText?.(turn.messageId, text);
  const talking = !!text;
  const prompt = turn?.messageId;
  useEffect(() => {
    if (talking && prompt) onTalking?.(prompt);
  }, [talking, prompt, onTalking]);
  useLayoutEffect(() => {
    if (text && nearEnd.current) showEnd(end.current);
  }, [text, nearEnd, end]);

  // A bot conversation: one row from working to the last word (BubbleLive), in the bubbles its
  // stored reply will have.
  const parts = replyParts(text);
  const writing = parts.at(-1) ?? "";
  if (direct && (text || showWorking))
    return (
      <BubbleLive
        {...(text
          ? { "data-team-stream": turn?.id, "aria-busy": true, "aria-live": "off" as const }
          : {
              role: "status",
              "aria-label": workingLabel(status || THINKING.label),
              "data-team-working": "",
            })}
        className="selectable wrap-anywhere"
        arriveAfter={arriveAfter}
        status={status || THINKING.word}
        text={writing}
        earlier={
          parts.length > 1 && (
            <BubbleParts
              parts={parts.slice(0, -1).map((part) => (
                <AgentMarkdown key={part}>{part}</AgentMarkdown>
              ))}
            />
          )
        }
        paragraph={parts.length - 1}
        working={text ? status : undefined}
        avatar={
          avatar ?? (
            <BotAvatar
              name={bot?.name ?? "bot"}
              appearance={bot?.appearance}
              size={24}
              working={showWorking}
            />
          )
        }
      >
        {(written) => written && <AgentMarkdown streaming>{written}</AgentMarkdown>}
      </BubbleLive>
    );
  if (!text && !showWorking)
    return <span role="status" aria-label="Agent is working" className="sr-only" />;
  // A channel: one row from working to the last word, so the avatar stays where it is.
  return (
    <ChannelReply
      bot={bot}
      text={text}
      view={view}
      turn={turn?.id}
      status={status || undefined}
      label={status || undefined}
    />
  );
}
