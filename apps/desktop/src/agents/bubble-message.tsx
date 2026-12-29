import { useContext } from "react";
import { GitFork } from "lucide-react";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { OwnMessage } from "@/components/ui/own-message";
import { ArrivalsContext } from "@/team/arrivals";
import { usePacedText } from "@/team/paced-text";
import { BubbleArticle, BubbleRow, BubbleToolbar, LiveBubble } from "@/team/bot-bubbles";
import { bubbleActions, ownBubbleClass } from "@/team/bubble-classes";
import { MessageAttachments } from "./attachment-preview";
import type { BubbleSpot } from "./bubble-groups";
import { ChatBotContext } from "./chat-bot";
import { AgentMarkdown, CopyButton } from "./markdown";
import { promptSourceLabel } from "./prompt-source";
import type { TimelineEntry } from "./thinking";

/** Your message on its way: your bubble, so nothing moves once it is sent. */
export function SendingBubble({ text, files }: { text: string; files: string[] }) {
  const bot = useContext(ChatBotContext);
  return (
    <BubbleRow
      side="own"
      first
      last
      above={
        !!files.length && (
          <p className="mb-ds-1 truncate text-xs text-fg-secondary">{files.join(", ")}</p>
        )
      }
      bubble={
        text && (
          <OwnMessage tint={bot?.tint} className={ownBubbleClass}>
            <p className="whitespace-pre-wrap">{text}</p>
          </OwnMessage>
        )
      }
    />
  );
}

/** A message of a personal bot's conversation, in the same bubbles as a team bot's. */
export function BubbleMessage({
  item,
  spot,
  working,
  worked,
  running,
  final,
  onFork,
  forkDisabled,
}: {
  item: TimelineEntry;
  spot: BubbleSpot;
  /** Whether its turn is still in progress, which its avatar shows. */
  working: boolean;
  worked: string | undefined;
  running: boolean;
  final: boolean;
  onFork?: ((turnId: string) => void) | undefined;
  forkDisabled: boolean;
}) {
  const bot = useContext(ChatBotContext);
  const arrivals = useContext(ArrivalsContext);
  const own = item.kind === "user";
  const source = promptSourceLabel(item);
  // Only what arrives at the live foot fades and rises in: paging keeps the reader's place by
  // measuring rows, so a row loaded with a page never slides.
  const arriving =
    arrivals?.arrives({
      id: item.id,
      createdAt: item.createdAt,
      text: item.text,
      fromBot: !own,
    }) ?? false;
  // A reply is written out however it came: one that arrives whole starts from its first word.
  const written = usePacedText(item.text, arriving && !own);
  const settled = !running && !written.writing;
  return (
    <BubbleArticle>
      <BubbleRow
        side={own ? "own" : "bot"}
        first={spot.first}
        last={spot.last}
        still={!arriving}
        avatar={bot?.avatar(working)}
        above={
          own &&
          (source || !!item.attachments?.length) && (
            <div className="mb-ds-1 flex flex-col items-end gap-ds-1">
              {source && (
                <p className="flex flex-wrap gap-x-ds-2 text-xs text-fg-secondary">
                  {source.map((part) => (
                    <span key={part}>{part}</span>
                  ))}
                </p>
              )}
              <MessageAttachments item={item} />
            </div>
          )
        }
        bubble={
          own ? (
            item.text && (
              <OwnMessage tint={bot?.tint} className={ownBubbleClass}>
                <p className="whitespace-pre-wrap">{item.text}</p>
              </OwnMessage>
            )
          ) : (
            // The same bubble while it is written and after, so finishing mounts nothing again:
            // it grows and fades its new words in, and once still it stays still.
            <LiveBubble text={written.text}>
              <AgentMarkdown item={item} writing={!settled}>
                {written.text}
              </AgentMarkdown>
            </LiveBubble>
          )
        }
        toolbar={
          settled && (
            <BubbleToolbar side={own ? "own" : "bot"} at={item.createdAt}>
              {!own && (final || onFork) && (
                <div className={bubbleActions}>
                  {final && <CopyButton text={item.text} />}
                  {onFork && (
                    <SidebarTooltip place="above" content="Fork from here">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Fork from here"
                        disabled={forkDisabled}
                        onClick={() => onFork(item.turnId)}
                      >
                        <GitFork />
                      </Button>
                    </SidebarTooltip>
                  )}
                </div>
              )}
            </BubbleToolbar>
          )
        }
        below={
          !own &&
          settled &&
          worked && <p className="mt-ds-1 text-xs text-fg-secondary">Worked for {worked}</p>
        }
      />
    </BubbleArticle>
  );
}
