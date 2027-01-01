import { createContext, useCallback, useSyncExternalStore, type SetStateAction } from "react";
import {
  draftStorage,
  draftStorageKey,
  readDraft,
  savedAttachments,
  writeDraft,
  type DraftStorage,
  type SavedDraft,
} from "./draft-storage";
import type { AgentOperation } from "@concors/protocol";
import type { DraftAttachment } from "./attachment-uploads";
/**
 * Where drafts are kept across a reload: localStorage, unless a host supplies its own. The phone's
 * renderer runs in a frame without localStorage, so its host keeps them (see mobile/drafts.ts).
 */
let hostStorage: DraftStorage | null = null;
export function setDraftStorage(next: DraftStorage | null) {
  hostStorage = next;
}
const draftStorage = () => hostStorage ?? localStorage;
/** Mobile keeps a per-machine draft scope while its native socket pauses/reconnects. */
export const AgentDraftScopeContext = createContext<object | null>(null);
export interface InputDraft {
  message: string;
  attachments: DraftAttachment[];
}
const saveable = (draft: InputDraft) => ({
  message: draft.message,
  attachments: savedAttachments(draft.attachments),
});
export interface ComposerAttempt {
  id: string;
  draft: InputDraft;
  /** A local queue entry stays in place until the receipt, including across a reload. */
  source: "composer" | number;
  operation: Extract<AgentOperation, { kind: "send" | "queue-add" | "steer" }>;
}
interface Draft extends InputDraft {
  queue: InputDraft[];
  uncertain: boolean;
  attempt: ComposerAttempt | null;
  recovered: InputDraft[];
}
const empty: Draft = {
  message: "",
  attachments: [],
  queue: [],
  recovered: [],
  uncertain: false,
  attempt: null,
};
interface DraftStore {
  values: Map<string, Draft>;
  listeners: Map<string, Set<() => void>>;
  restored: Set<string>;
}
const stores = new WeakMap<object, DraftStore>();
/** Every draft scope in this window, so a seeded draft reaches the one a composer reads. */
const scopes = new Set<WeakRef<DraftStore>>();
const disconnected = {};
function storeFor(connection: object | null): DraftStore {
  const key = connection ?? disconnected;
  let cached = stores.get(key);
  if (!cached) {
    cached = { values: new Map(), listeners: new Map(), restored: new Set() };
    stores.set(key, cached);
    scopes.add(new WeakRef(cached));
  }
  return cached;
}
function notify(store: DraftStore, id: string) {
  const listeners = store.listeners.get(id);
  if (listeners) for (const listener of listeners) listener();
}
const isEmpty = (draft: Draft) =>
  !draft.message &&
  !draft.attachments.length &&
  !draft.queue.length &&
  !draft.recovered.length &&
  !draft.attempt;
/** Keeps a draft in memory and in storage; an empty one is forgotten in both. */
function save(store: DraftStore, id: string, storageKey: string | null, draft: Draft) {
  if (isEmpty(draft)) store.values.delete(id);
  else store.values.set(id, draft);
  if (storageKey)
    try {
      const attempt = draft.attempt;
      writeDraft(draftStorage(), storageKey, {
        version: 1,
        updatedAt: Date.now(),
        draft: {
          ...saveable(draft),
          queue: draft.queue.map(saveable),
          ...(draft.recovered.length ? { recovered: draft.recovered.map(saveable) } : {}),
        },
        attempt: attempt ? { ...attempt, draft: saveable(attempt.draft) } : null,
      });
    } catch {
      /* Storage may be unavailable in a native webview. */
    }
}
interface Sent {
  message: string;
  files: string;
}
const files = (attachments: unknown) =>
  Array.isArray(attachments) ? attachments.map((a) => String(a?.id)).join("\n") : "";
const input = (value: { message?: unknown; attachments?: unknown } | undefined): Sent | null =>
  typeof value?.message === "string" && value.message
    ? { message: value.message, files: files(value.attachments) }
    : null;
/** The draft a save shows as sent or queued from the reply box, if that is what the save did. A send counts
 * once the machine took it: a refused one goes back into the sender's box, so nothing was sent twice. */
const sentDraft = (oldValue: string | null, raw: string | null): Sent | null => {
  try {
    const before = oldValue ? JSON.parse(oldValue) : null;
    const saved = raw ? JSON.parse(raw) : null;
    const attempt = before?.attempt;
    if (attempt && !saved?.attempt) {
      const sent = (attempt.source ?? "composer") === "composer" ? input(attempt.draft) : null;
      const refused =
        saved?.draft?.message === sent?.message ||
        (saved?.draft?.recovered?.length ?? 0) > (before.draft?.recovered?.length ?? 0);
      return refused ? null : sent;
    }
    if (!saved || saved.draft?.message) return null;
    const typed = input(before?.draft);
    const queued = input(saved.draft?.queue?.at?.(-1));
    return typed && queued?.message === typed.message && queued.files === typed.files
      ? typed
      : null;
  } catch {
    return null;
  }
};
/** Another window of this person sent or queued a draft. A window still showing that same text and files
 * drops it, so it is not left to send twice. Typing there never reaches this window: each keeps its own box. */
export function followSentDraft(key: string | null, oldValue: string | null, raw: string | null) {
  if (!key?.startsWith("concors:agent-draft:")) return;
  const id = key.slice(key.lastIndexOf(":") + 1);
  const sent = sentDraft(oldValue, raw);
  if (!sent) return;
  for (const ref of scopes) {
    const store = ref.deref();
    const mine = store?.values.get(id);
    if (!store) scopes.delete(ref);
    else if (
      mine &&
      !mine.attempt &&
      mine.message === sent.message &&
      files(mine.attachments) === sent.files
    ) {
      const next = { ...mine, message: "", attachments: [] };
      if (isEmpty(next)) store.values.delete(id);
      else store.values.set(id, next);
      notify(store, id);
    }
  }
}
if (typeof window !== "undefined")
  window.addEventListener("storage", (event) => {
    if (event.storageArea === localStorage)
      followSentDraft(event.key, event.oldValue, event.newValue);
  });
/** Fill a newly created chat once, without queueing a turn or replacing anything typed
 * before its start receipt arrived. The composer treats the reference as editable text. */
export function seedAgentDraft(connection: object, machineId: string, id: string, message: string) {
  if (!message || message.length > 16000) return false;
  const store = storeFor(connection);
  if (store.values.has(id)) return false;
  const key = draftStorageKey(machineId, id);
  try {
    if (readDraft(draftStorage(), key)) return false;
  } catch {
    // Same in-memory fallback as useAgentDraft.
  }
  save(store, id, key, { ...empty, message });
  notify(store, id);
  // The phone's composer keeps its drafts under the machine, not the connection, and may have
  // shown the new chat, finding nothing saved yet, before this draft was written.
  for (const ref of scopes) {
    const other = ref.deref();
    if (!other) scopes.delete(ref);
    else if (other !== store && !other.values.has(id)) {
      other.values.set(id, { ...empty, message });
      notify(other, id);
    }
  }
  return true;
}

/**
 * Carries the unsent message and attachments to the agent that replaces this one, as switching
 * to another provider's model does: the pane then shows the new agent, whose draft would be empty,
 * so the prompt seemed to vanish. The queue and any request in flight belong to the old
 * conversation and stay with it. A draft the new agent already has is left alone.
 */
export function moveAgentDraft(
  connection: object | null,
  machineId: string | undefined,
  from: string,
  to: string,
) {
  const store = storeFor(connection);
  const key = (id: string) => (machineId ? draftStorageKey(machineId, id) : null);
  const source = store.values.get(from);
  const target = store.values.get(to) ?? empty;
  if (!source || (!source.message && !source.attachments.length)) return;
  if (target.message || target.attachments.length) return;
  save(store, to, key(to), {
    ...target,
    message: source.message,
    attachments: source.attachments,
  });
  save(store, from, key(from), { ...source, message: "", attachments: [] });
  notify(store, to);
  notify(store, from);
}
function useDraftSubscription(store: DraftStore, id: string) {
  return useCallback(
    (listener: () => void) => {
      let listeners = store.listeners.get(id);
      if (!listeners) {
        listeners = new Set();
        store.listeners.set(id, listeners);
      }
      listeners.add(listener);
      return () => {
        if (listeners.delete(listener) && !listeners.size) store.listeners.delete(id);
      };
    },
    [store, id],
  );
}

function inFlight(value: Draft | undefined) {
  return value && !value.uncertain ? value.attempt : null;
}

/** The timeline subscribes only to the outgoing prompt, never to keystrokes in the next draft. */
export function usePendingPrompt(connection: object | null, id: string) {
  const store = storeFor(connection);
  return useSyncExternalStore(
    useDraftSubscription(store, id),
    () => {
      const attempt = inFlight(store.values.get(id));
      return attempt?.operation.kind === "queue-add" ? null : attempt;
    },
    () => null,
  );
}

function hasContent(input: InputDraft) {
  return !!input.message || input.attachments.length > 0;
}

/** Never splice two prompts together or send a failed message as an automatic follow-up. */
function recover(prior: Draft, input: InputDraft): Draft {
  return hasContent(prior)
    ? { ...prior, recovered: [...prior.recovered, input] }
    : { ...prior, ...input };
}

function restore({ draft, attempt }: SavedDraft): Draft {
  const value: Draft = { ...empty, ...draft, recovered: draft.recovered ?? [] };
  if (!attempt) return value;
  const { operation } = attempt;
  if (operation.kind !== "send" && operation.kind !== "queue-add" && operation.kind !== "steer")
    return value;

  let source = attempt.source;
  if (source === undefined) {
    // Older clients left a copy in the locked field or queue. Only match by content for
    // those clients, since a fresh draft can intentionally repeat the pending message.
    const matches = (input: InputDraft) =>
      input.message === attempt.draft.message &&
      JSON.stringify(input.attachments) === JSON.stringify(attempt.draft.attachments);
    if (matches(draft)) {
      value.message = "";
      value.attachments = [];
      source = "composer";
    } else {
      const index = draft.queue.findIndex(matches);
      source = index < 0 ? "composer" : index;
    }
  }
  return { ...value, uncertain: true, attempt: { ...attempt, operation, source } };
}

/** Drafts are scoped to a machine/session; storage restores uncertain request IDs without resending. */
export function useAgentDraft(connection: object | null, id: string, machineId?: string) {
  const store = storeFor(connection);
  const storageKey = machineId ? draftStorageKey(machineId, id) : null;
  if (storageKey && !store.restored.has(storageKey)) {
    store.restored.add(storageKey);
    try {
      const saved = readDraft(draftStorage(), storageKey);
      if (saved && !store.values.has(id)) store.values.set(id, restore(saved));
    } catch {
      /* Native webviews without storage retain the in-memory draft scope. */
    }
  }
  const value = useSyncExternalStore(
    useDraftSubscription(store, id),
    useCallback(() => store.values.get(id) ?? empty, [store, id]),
    () => empty,
  );
  const update = (change: (prior: Draft) => Draft) => {
    save(store, id, storageKey, change(store.values.get(id) ?? empty));
    notify(store, id);
  };
  const { attempt, uncertain } = value;
  // Show a timed-out prompt locked for retry unless another draft already occupies the field.
  const showAttempt = uncertain && attempt?.source === "composer" && !hasContent(value);
  const field = showAttempt ? attempt.draft : value;
  return {
    draft: field.message,
    attachments: field.attachments,
    queue: value.queue,
    recovered: value.recovered,
    uncertain,
    showAttempt,
    busy: !!inFlight(value),
    attempt,
    // A second submit can arrive before React renders the busy state.
    isSending: () => !!inFlight(store.values.get(id)),
    beginSend: (next: ComposerAttempt) =>
      update((prior) => ({
        ...prior,
        // Retrying a receipt or draining an older machine's queue never consumes the new draft.
        ...(!prior.attempt && next.source === "composer" ? { message: "", attachments: [] } : {}),
        attempt: next,
        uncertain: false,
      })),
    finishSend: (outcome: "accepted" | "uncertain" | "rejected") =>
      update((prior) => {
        const pending = prior.attempt;
        if (!pending) return prior;
        if (outcome === "uncertain") return { ...prior, uncertain: true };
        const next = { ...prior, attempt: null, uncertain: false };
        if (outcome === "rejected")
          return pending.source === "composer" ? recover(next, pending.draft) : next;
        return typeof pending.source === "number"
          ? { ...next, queue: prior.queue.filter((_, i) => i !== pending.source) }
          : next;
      }),
    restoreDraft: (index: number) =>
      update((prior) => {
        const input = prior.recovered[index];
        if (!input) return prior;
        const recovered = prior.recovered.filter((_, i) => i !== index);
        if (hasContent(prior))
          recovered.push({ message: prior.message, attachments: prior.attachments });
        return { ...prior, ...input, recovered };
      }),
    setDraft: (next: SetStateAction<string>) =>
      update((prior) => ({
        ...prior,
        message: typeof next === "function" ? next(prior.message) : next,
      })),
    setAttachments: (next: SetStateAction<DraftAttachment[]>) =>
      update((prior) => ({
        ...prior,
        attachments: typeof next === "function" ? next(prior.attachments) : next,
      })),
    setQueue: (next: SetStateAction<InputDraft[]>) =>
      update((prior) => ({
        ...prior,
        queue: typeof next === "function" ? next(prior.queue) : next,
      })),
  };
}
