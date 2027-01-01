import { type ReactNode } from "react";
import type { ChatShare, TeamMessage, TeamView } from "@concors/api-client";
import { FileText, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TaskMarkdown } from "@/personal/task-markdown";
import { cn } from "@/lib/utils";
import { openExternal } from "@/tauri";
import { useOlderResults } from "./room-paging";
import { isLive } from "./share-choices";
import { ShareCard } from "./share-controls";
import { MessageAuthor } from "./parts";
import { authorOf } from "./state";
import type { Sharing } from "./share-types";

interface Props {
  sharing: Sharing | null;
  roomId: string;
  messages: TeamMessage[];
  view: TeamView;
  jump: (message: TeamMessage) => void;
  earlier: ReactNode;
  loadEarlier?: (() => void) | undefined;
  children: ReactNode;
  tab: string;
  change: (tab: string) => void;
  header: ReactNode;
  /** The header is laid over the conversation instead of taking a row of its own. */
  overlaid?: boolean;
  className: string;
}

function discoveryGroups(shares: ChatShare[]) {
  const groups = new Map<string, ChatShare[]>();
  for (const share of shares
    .filter((s) => !s.revoked)
    .sort(
      (a, b) =>
        Number(b.saved) - Number(a.saved) ||
        Number(isLive(b.status)) - Number(isLive(a.status)) ||
        b.createdAt.localeCompare(a.createdAt),
    )) {
    const id = share.actionId ? (share.threadId ?? share.actionId) : share.id;
    const list = groups.get(id) ?? [];
    list.push(share);
    groups.set(id, list);
  }
  return [...groups];
}

export function ChannelDiscovery({
  sharing,
  roomId,
  messages,
  view,
  jump,
  earlier,
  loadEarlier,
  children,
  tab,
  change,
  header,
  overlaid,
  className,
}: Props) {
  const paging = useOlderResults(loadEarlier);
  if (!sharing?.discovery)
    return (
      <div className={className}>
        {header}
        {children}
      </div>
    );
  const shares = sharing.shares.filter((s) => s.roomId === roomId);
  const groups = discoveryGroups(shares);
  const visible = messages.filter((m) => !m.deletedAt);
  const pins = visible.filter((m) => m.pinnedAt).reverse();
  const artifacts = sharing.artifacts.filter(
    (a) => a.roomId === roomId && shares.some((s) => !s.revoked && s.id === a.shareId),
  );
  const legacy = visible.flatMap((m) =>
    m.cards.flatMap((c) => {
      if (c.kind !== "artifact") return [];
      const item = view.artifacts.find((a) => a.id === c.id);
      return item
        ? [
            {
              ...item,
              shareId: null,
              creatorId: m.userId,
              createdAt: m.createdAt,
              audience: "channel",
              author: authorOf(view, m)?.name,
            },
          ]
        : [];
    }),
  );
  const items = [...new Map([...legacy, ...artifacts].map((a) => [a.id, a])).values()].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt),
  );
  const person = (id: string | null) =>
    view.members.find((m) => m.id === id)?.name ?? "Former member";
  const panel = "min-h-0 flex-1 overflow-y-auto px-ds-gutter py-ds-group";
  const content = "mx-auto grid max-w-ds-reading grid-cols-1 gap-ds-3";
  return (
    <Tabs key={roomId} value={tab} onValueChange={change} className={className + " gap-0"}>
      {header}
      <TabsList
        aria-label="Channel"
        // A header laid over the conversation would sit on the tabs, so they start below it.
        className={cn("shrink-0 overflow-x-auto px-ds-gutter", overlaid && "mt-ds-header")}
      >
        {["Messages", "Chats", "Artifacts", "Pins"].map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {tab === "Chats" ? "Shared chats" : tab}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent
        value="Messages"
        className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
      >
        {children}
      </TabsContent>
      <TabsContent value="Chats" className={panel}>
        <div className={content}>
          {!groups.length && <EmptyState compact title="No shared chats yet" />}
          {groups.map(([id, chats]) => {
            const request = visible.find((m) => m.id === id);
            return (
              <div key={id} className="grid justify-items-start gap-ds-2">
                {chats[0]?.actionId &&
                  (request ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="max-w-full"
                      onClick={() => jump(request)}
                    >
                      <span className="truncate">{request.text || "Bot request"}</span>
                    </Button>
                  ) : (
                    <span className="text-xs text-fg-secondary">Bot request</span>
                  ))}
                {chats.map((share) => (
                  <ShareCard
                    key={share.id}
                    share={share}
                    host={person(share.hostId)}
                    onOpen={() => sharing.select(share.id)}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </TabsContent>
      <TabsContent value="Artifacts" className={panel} {...paging}>
        <div className={content}>
          {!items.length && <EmptyState compact title="No artifacts yet" />}
          {items.map((item) => {
            const source = shares.find((s) => s.id === item.shareId);
            const url = item.url;
            return (
              <details key={item.id} className="rounded-ds-md bg-fill-control p-ds-3 text-ui">
                <summary className="cursor-pointer">
                  <FileText className="mr-ds-2 inline size-ds-icon-sm" />
                  {item.title}
                  <span className="ml-ds-2 text-xs text-fg-secondary">
                    {"author" in item ? item.author : person(item.creatorId)}
                    {source && " · " + source.title}
                    {item.audience === "private" && (
                      <>
                        {" "}
                        · <Lock className="inline size-ds-icon-xs" /> Only you
                      </>
                    )}
                  </span>
                </summary>
                <div className="mt-ds-3 grid justify-items-start gap-ds-2">
                  {item.body && <TaskMarkdown>{item.body}</TaskMarkdown>}
                  {url && url.startsWith("https://") && (
                    <Button
                      size="sm"
                      variant="link"
                      title={url}
                      onClick={() => void openExternal(url)}
                    >
                      Open link
                    </Button>
                  )}
                  {source && (
                    <Button size="sm" variant="secondary" onClick={() => sharing.select(source.id)}>
                      Open source chat
                    </Button>
                  )}
                </div>
              </details>
            );
          })}
          {earlier}
        </div>
      </TabsContent>
      <TabsContent value="Pins" className={panel} {...paging}>
        <div className={content}>
          {!pins.length && <EmptyState compact title="No pinned messages" />}
          {pins.map((m) => (
            <button
              key={m.id}
              type="button"
              className="rounded-ds-md p-ds-2 text-left text-ui outline-none hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus"
              onClick={() => jump(m)}
            >
              <span className="mb-ds-1 flex items-baseline gap-ds-2 text-xs text-fg-secondary">
                <MessageAuthor author={authorOf(view, m)} />
              </span>
              <span className="line-clamp-3 wrap-anywhere">{m.text || "Pinned message"}</span>
            </button>
          ))}
          {earlier}
        </div>
      </TabsContent>
    </Tabs>
  );
}
