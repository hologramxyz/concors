import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { ApiError, type TeamRoomView, type TeamView } from "@concors/api-client";
import { AgentMarkdown } from "@/agents/markdown";
import { api } from "@/auth/api";
import type { Resource } from "@/data/resource-cache";
import { BotAvatar } from "./avatars";
import { BotBubble, BubbleRow, BubbleWorking } from "./bot-bubbles";
import { MentionText } from "./parts";
import { workingLabel } from "./working-label";
import { WorkingStatus } from "./working-status";

type Turn = TeamRoomView["turns"][number];

// The native bridge only supports request/response calls. Its room reads also
// carry the latest snapshot and use a shorter interval while an answer is live.
export const canStreamReplies = "streamTeamReply" in api;

/** Each run has its own cursor. Room polls and a reconnect can both be behind the live text. */
function useReply(team: string, room: string, turn: Turn, resource: Resource<TeamRoomView>) {
  const [live, setLive] = useState(turn.stream);
  const enabled = turn.stream !== undefined && canStreamReplies;
  const id = turn.id;
  useEffect(() => {
    if (!enabled) return;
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
          setLive((previous) => (!previous || frame.seq > previous.seq ? frame : previous));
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
  const current = live && (!turn.stream || live.seq > turn.stream.seq) ? live : turn.stream;
  return current?.text ?? "";
}

export function WorkingRow({
  bot,
  direct = false,
  status,
}: {
  bot: TeamView["bots"][number] | undefined;
  direct?: boolean;
  /** What the turn says it is doing, if it says. */
  status?: string | undefined;
}) {
  // In a bot conversation, the working avatar in the bubbles' avatar column, under the last one.
  if (direct)
    return (
      <BubbleWorking
        role="status"
        aria-label={workingLabel(status)}
        data-team-working=""
        status={status}
        avatar={
          <BotAvatar name={bot?.name ?? "bot"} appearance={bot?.appearance} size={24} working />
        }
      />
    );
  return (
    <div
      role="status"
      aria-label={workingLabel(status)}
      className="my-3 flex min-w-0 items-center gap-ds-2 py-1"
      data-team-working=""
    >
      <BotAvatar name={bot?.name ?? "bot"} appearance={bot?.appearance} size={36} working />
      <WorkingStatus label={status} />
    </div>
  );
}

export function StreamingReply({
  team,
  room,
  turn,
  view,
  direct,
  showWorking,
  resource,
  nearEnd,
  end,
}: {
  team: string;
  room: string;
  turn: Turn;
  view: TeamView;
  direct: boolean;
  showWorking: boolean;
  resource: Resource<TeamRoomView>;
  nearEnd: RefObject<boolean>;
  end: RefObject<HTMLDivElement | null>;
}) {
  const text = useReply(team, room, turn, resource);
  const bot = view.bots.find((b) => b.id === turn.botId);
  useLayoutEffect(() => {
    if (text && nearEnd.current) end.current?.scrollIntoView({ block: "nearest" });
  }, [text, nearEnd, end]);

  if (!text)
    return showWorking ? (
      <WorkingRow bot={bot} direct={direct} />
    ) : (
      <span role="status" aria-label="Agent is working" className="sr-only" />
    );
  if (direct)
    return (
      <BubbleRow
        side="bot"
        first
        last
        data-team-stream={turn.id}
        aria-busy="true"
        aria-live="off"
        className="selectable wrap-anywhere"
        avatar={
          <BotAvatar
            name={bot?.name ?? "bot"}
            appearance={bot?.appearance}
            size={24}
            working={showWorking}
          />
        }
        bubble={
          <BotBubble>
            <AgentMarkdown>{text}</AgentMarkdown>
          </BotBubble>
        }
      />
    );
  return (
    <div
      data-team-stream={turn.id}
      aria-busy="true"
      aria-live="off"
      className="selectable mb-5 min-w-0 wrap-anywhere"
    >
      {
        <div className="mt-3 flex items-start gap-ds-2 py-1">
          <BotAvatar name={bot?.name ?? "bot"} appearance={bot?.appearance} size={36} working />
          <div className="min-w-0 text-ui leading-[24px]">
            <div className="font-semibold">{bot?.name}</div>
            <MentionText text={text} view={view} />
          </div>
        </div>
      }
    </div>
  );
}
