import { useContext, useEffect, useState } from "react";
import { ArrowUpRight, Link as LinkIcon, MessageSquare } from "lucide-react";
import type { Channel, ChannelFiles } from "@concors/api-client";
import { changedFilesLabel, type SessionChangeFile } from "@concors/protocol";
import { api } from "@/auth/api";
import { FileTypeIcon } from "@/files/file-type-icon";
import { openExternal } from "@/tauri";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import type { OpenDmCard } from "@/direct-messages/open-card";
import { linkLabel, messageTime } from "./model";

/*
 * Files & links: what chats from this channel made, and the links posted in it. The server lists
 * only the chats the reader may open, so nothing leaks through this list; the files of a chat come
 * from the machine it runs on, which is asked only for chats on the machine this window is
 * connected to (a chat elsewhere shows how many files it changed).
 */

type Made =
  | { kind: "file"; card: OpenDmCard; file: Pick<SessionChangeFile, "path" | "added" | "removed"> }
  | { kind: "chat"; card: OpenDmCard };

export function FilesTab({
  channel,
  machineId,
  compact = false,
  onOpenChat,
}: {
  channel: Channel;
  machineId: string | null;
  compact?: boolean;
  onOpenChat: (card: OpenDmCard) => void;
}) {
  const connection = useContext(TerminalConnectionContext);
  const [files, setFiles] = useState<ChannelFiles | null>(null);
  const [made, setMade] = useState<Made[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void api
      .channelFiles(channel.id)
      .then((next) => current && setFiles(next))
      .catch((cause: unknown) => {
        if (current) setError(cause instanceof Error ? cause.message : "Could not load files");
      });
    return () => {
      current = false;
    };
  }, [channel.id, channel.version]);
  useEffect(() => {
    if (!files) return;
    let current = true;
    void Promise.all(
      files.chats.map(async ({ card }): Promise<Made[]> => {
        if (!connection || card.machineId !== machineId) return [{ kind: "chat", card }];
        try {
          const result = await connection.requestChanges(
            { kind: "list", sessionId: card.sessionId },
            crypto.randomUUID(),
          );
          if (result.outcome.status !== "listed" || !result.outcome.changes.files.length)
            return [{ kind: "chat", card }];
          return result.outcome.changes.files.map((file) => ({ kind: "file", card, file }));
        } catch {
          return [{ kind: "chat", card }];
        }
      }),
    ).then((lists) => current && setMade(lists.flat()));
    return () => {
      current = false;
    };
  }, [files, connection, machineId]);
  const row = "flex w-full min-w-0 items-center gap-3 px-3 py-2 text-left hover:bg-muted/70";
  const loading = !files && !error;
  return (
    <div
      className="chat-scroll h-full min-h-0 overflow-y-auto"
      style={{ padding: compact ? "12px" : "16px 20px" }}
    >
      <div className="space-y-6 text-ui">
        {error && (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        )}
        <section aria-label="Made by chats from this channel" className="space-y-2">
          <h2 className="font-medium">Made by chats from this channel</h2>
          {loading || (files && !made) ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : made?.length ? (
            <ul className="divide-y overflow-hidden rounded-lg border">
              {made.map((item) => (
                <li key={item.kind === "file" ? `${item.card.id}:${item.file.path}` : item.card.id}>
                  <button type="button" className={row} onClick={() => onOpenChat(item.card)}>
                    {item.kind === "file" ? (
                      <FileTypeIcon path={item.file.path} className="size-4 shrink-0" />
                    ) : (
                      <MessageSquare
                        className="size-4 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {item.kind === "file"
                          ? (item.file.path.split("/").pop() ?? item.file.path)
                          : item.card.name}
                      </span>
                      <span className="flex min-w-0 gap-x-3 text-xs text-muted-foreground">
                        {item.kind === "file" ? (
                          <>
                            <span className="min-w-0 truncate">{item.file.path}</span>
                            <span className="flex shrink-0 gap-1 tabular-nums">
                              {item.file.added > 0 && (
                                <span className="text-emerald-600">+{item.file.added}</span>
                              )}
                              {item.file.removed > 0 && (
                                <span className="text-red-500">−{item.file.removed}</span>
                              )}
                            </span>
                          </>
                        ) : (
                          <span className="truncate">
                            {item.card.filesChanged
                              ? changedFilesLabel(item.card.filesChanged)
                              : "No files changed yet"}
                          </span>
                        )}
                      </span>
                    </span>
                    {item.kind === "file" && (
                      <span className="flex max-w-[45%] shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                        <MessageSquare className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 truncate">{item.card.name}</span>
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Chats started here show what they made.</p>
          )}
        </section>
        <section aria-label="Posted here" className="space-y-2">
          <h2 className="font-medium">Posted here</h2>
          {loading ? (
            <p className="text-muted-foreground">Loading…</p>
          ) : files?.links.length ? (
            <ul className="divide-y overflow-hidden rounded-lg border">
              {files.links.map((link) => (
                <li key={link.url}>
                  <a
                    href={link.url}
                    className={row}
                    onClick={(event) => {
                      event.preventDefault();
                      void openExternal(link.url);
                    }}
                  >
                    <LinkIcon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{linkLabel(link.url)}</span>
                      <span className="flex min-w-0 gap-x-3 text-xs text-muted-foreground">
                        <span className="shrink-0">
                          {link.author}, {messageTime(link.createdAt)}
                        </span>
                        {link.threadId && <span className="min-w-0 truncate">In a thread</span>}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">Nothing posted yet.</p>
          )}
        </section>
      </div>
    </div>
  );
}
