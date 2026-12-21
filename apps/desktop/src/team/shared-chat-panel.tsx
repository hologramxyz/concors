import { EmptyState } from "@/components/ui/empty-state";
import { useLayoutEffect, useRef, useState } from "react";
import { Bookmark, Eye, FileText } from "lucide-react";
import type { ChatShare } from "@concors/api-client";
import { Button } from "@/components/ui/button";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { PaneHeaderIcon } from "@/components/ui/pane-header";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectOption } from "@/components/ui/select";
import { SidePanel, SidePanelClose } from "@/components/ui/side-panel";
import { Textarea } from "@/components/ui/textarea";
import { TaskMarkdown } from "@/personal/task-markdown";
import { ShareDestination } from "./share-destination";
import { pickerClass } from "./share-controls";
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
  const turns = !revoked && status === "ready" ? snapshot?.turns : null;
  const owner = share.hostId === sharing.user;
  useLayoutEffect(() => {
    if (follow.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [turns]);
  const close = () => sharing.select(null);
  return (
    <SidePanel
      label="Shared chat"
      data-shared-chat-panel=""
      className="w-full max-w-md shrink-0 bg-surface max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-20 max-lg:shadow-(--ds-shadow-floating) max-sm:max-w-none lg:w-1/2"
      header={
        <>
          <PaneHeaderIcon aria-hidden="true">
            <Eye />
          </PaneHeaderIcon>
          <h2 className="min-w-0 flex-1 truncate text-ui">
            {revoked ? "Shared chat" : share.title}
          </h2>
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
        <p className="px-ds-gutter py-ds-2 text-xs text-fg-secondary">
          Hosted by {host} · Read only
        </p>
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
        className="chat-scroll selectable min-h-0 flex-1 space-y-ds-4 overflow-y-auto px-ds-gutter py-ds-group"
      >
        {!turns?.length && (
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
        {turns?.map((turn, i) =>
          turn.role === "user" ? (
            <p
              key={i}
              className="ml-auto w-fit max-w-[88%] rounded-ds-lg bg-fill-control px-ds-3 py-ds-2 text-ui wrap-anywhere whitespace-pre-wrap"
            >
              {turn.text}
            </p>
          ) : (
            <TaskMarkdown key={i}>{turn.text}</TaskMarkdown>
          ),
        )}
      </div>
      {error}
      {!revoked && (
        <div className="flex items-center justify-end gap-ds-2 pr-[var(--bot-dock-gutter,var(--ds-space-4))] pb-ds-group pl-ds-gutter">
          {owner && sharing.saveArtifact && <SaveArtifact sharing={sharing} share={share} />}
          {owner && (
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
          )}
          {sharing.fork && turns && (
            <ShareDestination sharing={sharing} source={{ kind: "fork", share, turns }} />
          )}
        </div>
      )}
    </SidePanel>
  );
}
