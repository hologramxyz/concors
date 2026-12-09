import { useContext, useEffect, useSyncExternalStore } from "react";
import type { AgentEvent, AgentItem } from "@concors/protocol";
import type { DaemonConnection } from "@concors/daemon-client";
import { stepKind } from "@/agents/step-groups";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { fileName } from "./plain-status";

/*
 * What a working chat is doing right now, in the words its own live line uses ("Running",
 * "Editing", "Reading", "Thinking"), for Overview's rows and cards. Never the command, a search
 * pattern or a tool's name: a command is "a command", a search "the project", any other tool "a
 * tool". A file is named by its file name alone, and only a real file the step names: a read or
 * an edit without one says what it does without naming anything.
 */

/** The file a step names, when it names one plainly (no glob or pattern). */
function stepFile(item: AgentItem): string | undefined {
  const presentation = item.presentation as
    { files?: readonly { path?: string }[]; path?: string } | undefined;
  // Several files are counted, not named one of them.
  if ((presentation?.files?.length ?? 0) > 1) return `${presentation?.files?.length} files`;
  const path = presentation?.files?.[0]?.path ?? presentation?.path;
  return path && !/[*?{}[\]]/.test(path) ? fileName(path) : undefined;
}

/** A running step as Overview says it, or nothing for a step it has no words for. */
export function liveWords(item: AgentItem): string | undefined {
  const kind = stepKind(item);
  if (!kind) return undefined;
  const file = stepFile(item);
  switch (kind) {
    case "command":
      return "Running a command";
    case "read":
      return file ? `Reading ${file}` : "Reading files";
    case "create":
      return file ? `Creating ${file}` : "Creating a file";
    case "edit":
      return file ? `Editing ${file}` : "Editing files";
    case "search":
      return "Searching the project";
    case "web":
      return "Searching the web";
    case "thinking":
      return "Thinking";
    case "tool":
      return "Using a tool";
  }
}

/**
 * Each working chat's latest words, kept per connection. A step's words stay until the next step
 * starts or the chat stops working, as the chat's own live line holds its last step between steps,
 * so a row does not blink back to "Working on it".
 */
class LiveWordsStore {
  private readonly words = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private users = 0;
  private stop: (() => void) | null = null;

  private readonly connection: DaemonConnection;

  constructor(connection: DaemonConnection) {
    this.connection = connection;
  }

  /** Follows the daemon's steps while any Overview is shown. */
  use(): () => void {
    if (this.users++ === 0) this.stop = this.connection.onAgent((event) => this.receive(event));
    return () => {
      if (--this.users > 0) return;
      this.stop?.();
      this.stop = null;
      this.words.clear();
    };
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  get = (sessionId: string) => this.words.get(sessionId);

  private set(sessionId: string, words: string | undefined) {
    if (this.words.get(sessionId) === words) return;
    if (words) this.words.set(sessionId, words);
    else this.words.delete(sessionId);
    for (const listener of this.listeners) listener();
  }

  private receive(event: AgentEvent) {
    if (event.type === "agent.state") {
      if (event.agent.status !== "working") this.set(event.agent.id, undefined);
    } else if (event.type === "agent.list") {
      // A reconnect or a removal: only chats still working keep their words.
      const working = new Set(event.agents.filter((a) => a.status === "working").map((a) => a.id));
      for (const id of [...this.words.keys()]) if (!working.has(id)) this.set(id, undefined);
    } else if (event.type === "agent.item") {
      const { item } = event;
      if (item.status !== "running") return;
      const said = liveWords(item);
      if (said) this.set(item.sessionId, said);
    }
  }
}

const stores = new WeakMap<DaemonConnection, LiveWordsStore>();
const storeOf = (connection: DaemonConnection) => {
  let store = stores.get(connection);
  if (!store) stores.set(connection, (store = new LiveWordsStore(connection)));
  return store;
};
const nothing = () => () => undefined;

/** Overview follows the steps while it is shown; rows and cards read them with `useLiveWords`. */
export function useFollowLiveWords() {
  const connection = useContext(TerminalConnectionContext);
  useEffect(() => (connection ? storeOf(connection).use() : undefined), [connection]);
}

/** One chat's live words: only that chat's row re-renders when they change. */
export function useLiveWords(sessionId: string): string | undefined {
  const connection = useContext(TerminalConnectionContext);
  const store = connection ? storeOf(connection) : null;
  return useSyncExternalStore(
    store?.subscribe ?? nothing,
    () => store?.get(sessionId),
    () => undefined,
  );
}
