import { EmptyState } from "@/components/ui/empty-state";
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ArrowUp, Bookmark, Eye, FileText } from "lucide-react";
import type { ChatShare } from "@concors/api-client";
import { Button } from "@/components/ui/button";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PaneHeaderIcon } from "@/components/ui/pane-header";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { SidePanel, SidePanelClose } from "@/components/ui/side-panel";
import { Textarea } from "@/components/ui/textarea";
import { AgentProviderIdSchema } from "@concors/protocol";
import { AgentLoadingIcon } from "@/agents/activity";
import { ProviderIcon } from "@/agents/provider-icon";
import { SharedTimeline } from "./shared-timeline";
import { ShareDestination } from "./share-destination";
import { pickerClass } from "./share-controls";
import { stateLabel } from "./share-choices";
import { useShareAction } from "./use-share-action";
import type { Sharing } from "./share-types";
import { useWatchSnapshot } from "./watch-publisher";

function SaveArtifact({ sharing, share }: { sharing: Sharing; share: ChatShare }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [audience, setAudience] = useState<"private" | "channel">("private");
  const { busy, error, run } = useShareAction();
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" title="Save artifact" aria-label="Save artifact">
          <FileText />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" aria-label="Save artifact" className={pickerClass}>
        <div className={fieldStack}>
          <Field label="Title">
            <Input
              value={title}
              disabled={busy}
              onChange={(e) => setTitle(e.currentTarget.value)}
              maxLength={120}
            />
          </Field>
          <Field label="Note or link">
            <Textarea
              value={body}
              className="max-h-48"
              disabled={busy}
              onChange={(e) => setBody(e.currentTarget.value)}
              maxLength={4000}
            />
          </Field>
          <Field label="Who can see this">
            <Select
              value={audience}
              disabled={busy}
              onValueChange={(value) => setAudience(value === "channel" ? "channel" : "private")}
            >
              <SelectOption value="private">Only you</SelectOption>
              <SelectOption value="channel">Everyone in this channel</SelectOption>
            </Select>
          </Field>
          {error}
          <Button
            disabled={busy || !title.trim() || !body.trim()}
            onClick={() =>
              void run(async () => {
                const text = body.trim();
                const content =
                  /^https:\/\/\S+$/i.test(text) && text.length <= 2048 && URL.canParse(text)
                    ? { url: text }
                    : { body: text };
                await sharing.saveArtifact?.(share, { title: title.trim(), audience, content });
                setOpen(false);
                setTitle("");
                setBody("");
                setAudience("private");
              })
            }
          >
            Save artifact
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Steer access: the message goes to the host's app, which puts it in the chat. */
function SteerComposer({
  sharing,
  share,
  messages,
}: {
  sharing: Sharing;
  share: ChatShare;
  /** How many messages people have sent into the chat so far. */
  messages: number;
}) {
  const [text, setText] = useState("");
  // The count when a message was sent: the note goes once the chat shows one more.
  const [sent, setSent] = useState<number | null>(null);
  const waiting = sent !== null && messages <= sent;
  const { busy, error, run } = useShareAction();
  const phone = useContext(CompactLayoutContext);
  const send = () => {
    const message = text.trim();
    if (!message) return;
    void run(async () => {
      await sharing.steer?.(share, message);
      setText("");
      setSent(messages);
    });
  };
  const field = {
    value: text,
    disabled: busy,
    maxLength: 4000,
    "aria-label": "Message this chat",
    placeholder: "Message this chat",
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => {
      setText(e.currentTarget.value);
      setSent(null);
    },
    onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        send();
      }
    },
  };
  return (
    <form
      className={
        phone
          ? "grid gap-ds-2 px-3 pb-3"
          : "dock-aware-steer grid gap-ds-2 px-ds-gutter pb-ds-group"
      }
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      {error}
      {waiting && !error && (
        <p role="status" className="text-xs text-fg-secondary">
          Sent. It appears here once the host’s machine picks it up.
        </p>
      )}
      {/* On a phone it is the chat's own reply box: one rounded field holding the text and Send. */}
      <div
        className={
          phone
            ? "mobile-composer flex items-center gap-ds-1 rounded-2xl border bg-background p-2 shadow-sm focus-within:border-primary/40"
            : "flex items-end gap-ds-2"
        }
      >
        {phone ? (
          <textarea
            {...field}
            rows={1}
            data-steer-composer
            className="agent-composer-input block field-sizing-content min-w-0 flex-1 resize-none bg-transparent px-3 outline-none"
          />
        ) : (
          <Textarea {...field} className="max-h-48 min-w-0 flex-1 resize-none" />
        )}
        {phone ? (
          <span className="mobile-composer-primary">
            <button
              type="submit"
              aria-label="Send"
              disabled={busy || !text.trim()}
              className="rounded-lg bg-primary text-primary-foreground disabled:bg-surface-disabled disabled:text-fg-disabled"
            >
              <ArrowUp className="size-ds-icon-sm" />
            </button>
          </span>
        ) : (
          <Button
            type="submit"
            size="icon"
            disabled={busy || !text.trim()}
            aria-label="Send"
            title="Send"
          >
            <ArrowUp />
          </Button>
        )}
      </div>
    </form>
  );
}

export function SharedChatPanel({
  sharing,
  share,
  host,
}: {
  sharing: Sharing;
  share: ChatShare;
  host: string;
}) {
  const { snapshot, status } = useWatchSnapshot(
    sharing.teamId,
    share.revoked ? undefined : share.id,
  );
  const { busy, error, run } = useShareAction();
  const log = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const revoked = share.revoked || status === "revoked";
  const current = !revoked && status === "ready" ? snapshot : null;
  const turns = current?.turns;
  const running = current?.status === "working" || current?.status === "starting";
  const provider = AgentProviderIdSchema.safeParse(share.provider);
  const hasContent = !!(turns?.length || current?.activity?.length);
  const length = (turns?.length ?? 0) + (current?.activity?.length ?? 0);
  const owner = share.hostId === sharing.user;
  const steer = !owner && !revoked && share.access === "steer" && !!sharing.steer;
  useLayoutEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [length, running]);
  const close = () => sharing.select(null);
  return (
    <SidePanel
      label="Shared chat"
      data-shared-chat-panel=""
      className="w-full max-w-xl shrink-0 bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-(--ds-shadow-floating) max-sm:max-w-none lg:w-1/2"
      header={
        <>
          <PaneHeaderIcon aria-hidden="true">
            {!revoked && provider.success ? <ProviderIcon provider={provider.data} /> : <Eye />}
          </PaneHeaderIcon>
          <h2 className="min-w-0 flex-1 truncate text-ui">
            {revoked ? "Shared chat" : share.title}
          </h2>
          {sharing.fork && turns && turns.length > 0 && (
            <ShareDestination sharing={sharing} source={{ kind: "fork", share, turns }} />
          )}
          {!revoked && sharing.save && (
            <Button
              size="icon"
              variant="ghost"
              disabled={busy}
              aria-pressed={share.saved}
              aria-label={share.saved ? "Remove from saved chats" : "Save for later"}
              title={share.saved ? "Remove from saved chats" : "Save for later"}
              onClick={() =>
                void run(async () => {
                  await sharing.save?.(share, !share.saved);
                })
              }
            >
              <Bookmark className={share.saved ? "fill-current" : undefined} />
            </Button>
          )}
          <SidePanelClose label="Close shared chat" onClick={close} />
        </>
      }
    >
      {!revoked && (
        <div className="flex items-center gap-ds-2 border-b px-ds-gutter py-ds-2 text-xs text-fg-secondary">
          <span className="min-w-0 truncate">Hosted by {host}</span>
          <span className="flex-1 shrink-0 font-medium text-fg-primary">
            {steer ? "Can steer" : "Read only"}
          </span>
          {current && (
            <span role="status" className="flex shrink-0 items-center gap-ds-1">
              {running && <AgentLoadingIcon className="size-ds-icon-xs" />}
              {current.status === "needs_input" ? "Waiting for host" : stateLabel(current.status)}
            </span>
          )}
        </div>
      )}
      <div
        ref={log}
        role="log"
        aria-label="Shared messages"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < 56;
        }}
        className="chat-scroll selectable min-h-0 flex-1 space-y-ds-4 overflow-y-auto pt-ds-group pr-[var(--bot-dock-gutter,var(--ds-layout-gutter))] pb-ds-group pl-ds-gutter"
      >
        {!hasContent && !running && (
          <EmptyState
            compact
            inset="flush"
            role="status"
            title={
              revoked
                ? "This chat is no longer shared."
                : status === "offline"
                  ? "The host’s machine is offline."
                  : status === "loading"
                    ? "Connecting…"
                    : "No messages yet"
            }
          />
        )}
        {current && <SharedTimeline sharing={sharing} share={share} snapshot={current} />}
        {running && !current?.activity?.some((step) => step.status === "running") && (
          <div aria-hidden className="flex items-center gap-ds-2 text-xs text-fg-secondary">
            <AgentLoadingIcon />
            Working…
          </div>
        )}
      </div>
      {error}
      {steer && (
        <SteerComposer
          sharing={sharing}
          share={share}
          messages={turns?.filter((t) => t.role === "user").length ?? 0}
        />
      )}
      {!revoked && owner && (
        <div className="flex items-center gap-ds-2 px-ds-gutter pb-ds-group">
          {sharing.saveArtifact && <SaveArtifact sharing={sharing} share={share} />}
          <Button
            size="sm"
            disabled={busy}
            variant="secondary"
            onClick={() =>
              void run(async () => {
                await sharing.stop(share);
                close();
              })
            }
          >
            Stop sharing
          </Button>
        </div>
      )}
    </SidePanel>
  );
}
