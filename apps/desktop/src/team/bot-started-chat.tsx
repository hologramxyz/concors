import { useContext } from "react";
import { MessageSquare } from "lucide-react";
import type { AgentInfo } from "@concors/protocol";
import type { TeamView } from "@concors/api-client";
import { chatName } from "@/agents/chat-actions";
import { useConversation } from "@/agents/conversation";
import { timelineView } from "@/agents/thinking";
import { TimelineItem } from "@/agents/timeline-item";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { PaneHeaderIcon } from "@/components/ui/pane-header";
import { SidePanel, SidePanelClose } from "@/components/ui/side-panel";
import { BotAvatar } from "./avatars";
import { botStartFor } from "./bot-start";
import { TeamContext } from "./state";

type Bot = TeamView["bots"][number];

function OwnerAvatar({ bot }: { bot: Bot }) {
  const label = "Started by " + bot.name;
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      data-bot-start-owner=""
      className="flex shrink-0 overflow-hidden rounded-ds-pill"
    >
      <BotAvatar name={bot.name} appearance={bot.appearance} />
    </span>
  );
}

export function BotStartedChatOwner({ agent }: { agent: AgentInfo | undefined }) {
  const state = useContext(TeamContext);
  const solo = botStartFor(agent, state?.user, state?.solo?.id);
  const team = botStartFor(agent, state?.user, state?.team?.id);
  const bot = solo
    ? state?.soloData.data?.bots.find((bot) => bot.id === solo.botId)
    : state?.data.data?.bots.find((bot) => bot.id === team?.botId);
  return bot ? <OwnerAvatar bot={bot} /> : null;
}

export function BotStartedChatPanel({
  agent,
  bot,
  onClose,
}: {
  agent: AgentInfo;
  bot: Bot;
  onClose: () => void;
}) {
  const { items, ready, error, hasEarlier, hasNewer, loading, load } = useConversation(agent.id);
  const title = chatName(agent);
  return (
    <SidePanel
      label={title}
      data-bot-started-chat-panel=""
      className="w-full max-w-md shrink-0 bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-(--ds-shadow-floating) max-sm:max-w-none lg:w-1/2"
      header={
        <>
          <PaneHeaderIcon aria-hidden="true">
            <MessageSquare />
          </PaneHeaderIcon>
          <h2 className="min-w-0 flex-1 truncate text-ui" title={title}>
            {title}
          </h2>
          <OwnerAvatar bot={bot} />
          <SidePanelClose label="Close bot-started chat" onClick={onClose} />
        </>
      }
    >
      <div
        aria-label="Chat history"
        tabIndex={0}
        className="chat-scroll selectable min-h-0 flex-1 space-y-ds-4 overflow-y-auto px-ds-gutter py-ds-group"
      >
        {hasEarlier && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!!loading}
            onClick={() => void load("earlier")}
          >
            Load earlier messages
          </Button>
        )}
        {timelineView(items).map((entry) => (
          <TimelineItem
            key={entry.id}
            item={entry}
            live={entry.status === "running"}
            animate={false}
          />
        ))}
        {hasNewer && (
          <Button
            variant="ghost"
            size="sm"
            disabled={!!loading}
            onClick={() => void load("latest")}
          >
            Show latest messages
          </Button>
        )}
        {!ready && !error && (
          <p role="status" className="text-sm text-fg-secondary">
            Reading conversation…
          </p>
        )}
        {ready && !items.length && !error && (
          <EmptyState compact title="No messages yet" inset="flush" />
        )}
        {error && (
          <p role="alert" className="text-sm text-status-danger">
            {error.message}
          </p>
        )}
      </div>
    </SidePanel>
  );
}
