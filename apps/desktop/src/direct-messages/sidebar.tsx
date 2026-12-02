import { useState } from "react";
import { Plus, RotateCcw } from "lucide-react";
import { cn } from "cn";
import { SidebarEmpty, SidebarSection } from "@/components/sidebar-section";
import { SidebarTooltip } from "@/components/sidebar-tooltip";
import { Button } from "@/components/ui/button";
import { MemberStack } from "./avatars";
import { useDirectMessages, useDmSnapshot } from "./use-direct-messages";
import { othersOf } from "./model";
import { NewMessageDialog } from "./new-message";

/**
 * "Direct messages" in the sidebar: the team's conversations, each with its unread count, and New
 * message. Shown only to someone in a team; on their own, nothing changes.
 */
export function DirectMessagesSection({ selected }: { selected: boolean }) {
  const context = useDirectMessages();
  const snapshot = useDmSnapshot();
  const [composing, setComposing] = useState(false);
  if (!context) return null;
  return (
    <div>
      <SidebarSection
        title="Direct messages"
        action={
          <div className="flex items-center">
            <SidebarTooltip content="New message">
              <button
                type="button"
                aria-label="New message"
                onClick={() => setComposing(true)}
                className="rounded-md p-1 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground"
              >
                <Plus className="size-4" aria-hidden="true" />
              </button>
            </SidebarTooltip>
          </div>
        }
      >
        <ul aria-label="Direct messages" className="space-y-0.5">
          {snapshot.conversations.map((conversation) => {
            const current = selected && context.selectedId === conversation.id;
            const others = othersOf(conversation.members, context.me.id);
            return (
              <li key={conversation.id}>
                <button
                  type="button"
                  onClick={() => context.onSelect(conversation.id)}
                  aria-current={current ? "page" : undefined}
                  aria-label={
                    conversation.unread
                      ? `${conversation.name}, ${conversation.unread} unread`
                      : conversation.name
                  }
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-ui hover:bg-sidebar-accent/70",
                    current
                      ? "bg-sidebar-accent text-sidebar-foreground hover:bg-sidebar-accent"
                      : conversation.unread
                        ? "font-medium text-sidebar-foreground"
                        : "text-muted-foreground",
                  )}
                >
                  <MemberStack members={others} />
                  <span className="min-w-0 flex-1 truncate text-left">{conversation.name}</span>
                  {conversation.unread > 0 && (
                    <span
                      aria-hidden="true"
                      className="rounded-full bg-destructive px-1.5 text-[11px] leading-4 font-medium text-white tabular-nums"
                    >
                      {conversation.unread}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {snapshot.loaded &&
          !snapshot.conversations.length &&
          (snapshot.error ? (
            <LoadProblem onRetry={() => context.store.poll()} />
          ) : (
            <SidebarEmpty>No messages yet.</SidebarEmpty>
          ))}
      </SidebarSection>
      {composing && <NewMessageDialog onClose={() => setComposing(false)} />}
    </div>
  );
}

/**
 * The list could not be read (offline, or the server is down): a calm note in the sidebar's empty
 * style and a way to try now. The list also tries again by itself every few seconds.
 */
function LoadProblem({ onRetry }: { onRetry: () => Promise<void> }) {
  const [trying, setTrying] = useState(false);
  return (
    <div role="status" className="mt-1 flex flex-col items-start gap-2 pr-2 pb-1 pl-8">
      <p className="pt-1.5 text-xs text-muted-foreground">Messages are not loading right now.</p>
      <Button
        variant="outline"
        size="sm"
        disabled={trying}
        onClick={() => {
          setTrying(true);
          void onRetry().finally(() => setTrying(false));
        }}
      >
        <RotateCcw data-icon="inline-start" aria-hidden="true" />
        {trying ? "Trying…" : "Try again"}
      </Button>
    </div>
  );
}
