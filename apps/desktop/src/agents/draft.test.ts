import * as React from "react";
import { draftStorageKey, writeDraft } from "./draft-storage";
import { afterEach, expect, it, vi } from "vitest";
import {
  followSentDraft,
  moveAgentDraft,
  seedAgentDraft,
  useAgentDraft as renderDraft,
  type ComposerAttempt,
} from "./draft";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useCallback: <T>(callback: T) => callback,
  useSyncExternalStore: vi.fn(<T>(_subscribe: unknown, snapshot: () => T) => snapshot()),
}));

function subscribeToDraft(connection: object, id: string) {
  const listener = vi.fn();
  let unsubscribe: (() => void) | undefined;
  vi.mocked(React.useSyncExternalStore).mockImplementationOnce((subscribe, snapshot) => {
    unsubscribe = subscribe(listener);
    return snapshot();
  });
  return { ...renderDraft(connection, id), listener, unsubscribe: unsubscribe! };
}

function mockStorage() {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
}

afterEach(() => vi.unstubAllGlobals());

it("notifies only the edited session's subscribers and stops on unsubscribe", () => {
  const connection = {};
  const first = subscribeToDraft(connection, "first");
  const mirror = subscribeToDraft(connection, "first");
  const other = subscribeToDraft(connection, "other");

  first.setDraft("new draft");
  expect(first.listener).toHaveBeenCalledTimes(1);
  expect(mirror.listener).toHaveBeenCalledTimes(1);
  expect(other.listener).not.toHaveBeenCalled();
  expect(renderDraft(connection, "first").draft).toBe("new draft");
  expect(renderDraft(connection, "other").draft).toBe("");

  first.unsubscribe();
  mirror.setDraft("second edit");
  expect(first.listener).toHaveBeenCalledTimes(1);
  expect(mirror.listener).toHaveBeenCalledTimes(2);
  mirror.unsubscribe();

  const remounted = subscribeToDraft(connection, "first");
  remounted.setDraft("third edit");
  expect(remounted.draft).toBe("second edit");
  expect(remounted.listener).toHaveBeenCalledTimes(1);
  expect(mirror.listener).toHaveBeenCalledTimes(2);
  expect(other.listener).not.toHaveBeenCalled();
});

it("notifies both sessions that change when moving a draft", () => {
  const connection = {};
  const source = subscribeToDraft(connection, "old");
  const target = subscribeToDraft(connection, "replacement");
  const other = subscribeToDraft(connection, "other");
  const queued = { message: "queued", attachments: [] };
  source.setDraft("keep this through a provider switch");
  source.setQueue([queued]);
  source.listener.mockClear();
  target.listener.mockClear();
  other.listener.mockClear();

  moveAgentDraft(connection, undefined, "old", "replacement");

  expect(source.listener).toHaveBeenCalledTimes(1);
  expect(target.listener).toHaveBeenCalledTimes(1);
  expect(other.listener).not.toHaveBeenCalled();
  expect(renderDraft(connection, "old")).toMatchObject({ draft: "", queue: [queued] });
  expect(renderDraft(connection, "replacement")).toMatchObject({
    draft: "keep this through a provider switch",
    queue: [],
  });
});

it("synchronously persists drafts and recovers an in-flight attempt in a fresh store", () => {
  mockStorage();
  const sessionId = crypto.randomUUID();
  const machineId = "machine";
  const current = renderDraft({}, sessionId, machineId);
  current.setDraft("unsent text");
  expect(renderDraft({}, sessionId, machineId).draft).toBe("unsent text");

  const attempt: ComposerAttempt = {
    source: "composer",
    id: crypto.randomUUID(),
    draft: { message: "unsent text", attachments: [] },
    operation: { kind: "send", sessionId, text: "unsent text" },
  };
  current.beginSend(attempt);
  const recovered = renderDraft({}, sessionId, machineId);

  expect(recovered).toMatchObject({ draft: "unsent text", busy: false, uncertain: true });
  expect(recovered.attempt).toEqual(attempt);
  expect(recovered.isSending()).toBe(false);
  expect(renderDraft({}, crypto.randomUUID(), machineId).draft).toBe("");
});

it("recognizes a locked draft from before the composer cleared on send", () => {
  mockStorage();
  const sessionId = crypto.randomUUID();
  const draft = { message: "Pending", attachments: [] };
  writeDraft(localStorage, draftStorageKey("machine", sessionId), {
    version: 1,
    updatedAt: Date.now(),
    draft: { ...draft, queue: [] },
    attempt: {
      id: crypto.randomUUID(),
      draft,
      operation: { kind: "send", sessionId, text: draft.message },
    },
  });
  const scope = {};
  const read = () => renderDraft(scope, sessionId, "machine");
  expect(read()).toMatchObject({ draft: draft.message, showAttempt: true, uncertain: true });
  read().finishSend("rejected");
  expect(read()).toMatchObject({ draft: draft.message, recovered: [], uncertain: false });
});

it("keeps a new draft even when it repeats the pending prompt across a reload and retry", () => {
  mockStorage();
  const sessionId = crypto.randomUUID();
  const connection = {};
  const read = () => renderDraft(connection, sessionId, "machine");
  const message = "Same message";
  const attempt: ComposerAttempt = {
    source: "composer",
    id: crypto.randomUUID(),
    draft: { message, attachments: [] },
    operation: { kind: "send", sessionId, text: message },
  };
  read().setDraft(message);
  const before = read();
  before.beginSend(attempt);
  expect(before.isSending()).toBe(true);
  expect(read()).toMatchObject({ draft: "", busy: true });
  read().setDraft(message);
  const reloaded = {};
  const restored = () => renderDraft(reloaded, sessionId, "machine");
  expect(restored()).toMatchObject({
    draft: message,
    uncertain: true,
    showAttempt: false,
    attempt,
  });
  restored().beginSend(attempt);
  expect(restored().draft).toBe(message);
  restored().finishSend("accepted");
  expect(restored()).toMatchObject({
    draft: message,
    busy: false,
    uncertain: false,
    attempt: null,
  });
});

it("keeps a rejected message with its own files apart from a newer edit", () => {
  const scope = {};
  const sessionId = crypto.randomUUID();
  const read = () => renderDraft(scope, sessionId);
  const file = { name: "notes.txt", mime: "text/plain", data: btoa("hello") };
  const draft = { message: "First", attachments: [file] };
  read().beginSend({
    id: crypto.randomUUID(),
    source: "composer",
    draft,
    operation: { kind: "send", sessionId, text: draft.message, attachments: [file] },
  });
  read().setDraft("Second");
  read().finishSend("rejected");
  expect(read()).toMatchObject({ draft: "Second", attachments: [], recovered: [draft], queue: [] });
  read().restoreDraft(0);
  expect(read()).toMatchObject({
    draft: "First",
    attachments: [file],
    recovered: [{ message: "Second", attachments: [] }],
  });
  read().setDraft("");
  read().setAttachments([]);
  read().restoreDraft(0);
  expect(read()).toMatchObject({ draft: "Second", recovered: [] });
});

it("draining a local queue never takes the draft from the field", () => {
  const scope = {};
  const sessionId = crypto.randomUUID();
  const read = () => renderDraft(scope, sessionId);
  const draft = { message: "Queued", attachments: [] };
  read().setQueue([draft]);
  read().setDraft("Still editing");
  read().beginSend({
    id: crypto.randomUUID(),
    source: 0,
    draft,
    operation: { kind: "send", sessionId, text: draft.message },
  });
  expect(read().draft).toBe("Still editing");
  read().finishSend("accepted");
  expect(read()).toMatchObject({ draft: "Still editing", queue: [] });
});

it("shows a seeded draft in a composer that opened the chat under another scope first", () => {
  mockStorage();
  // The phone keeps drafts under the machine, and showed the new chat before its draft was saved.
  const connection = {},
    phone = {};
  expect(renderDraft(phone, "forked", "machine").draft).toBe("");
  const typed = renderDraft(phone, "typed", "machine");
  typed.setDraft("mine");
  expect(seedAgentDraft(connection, "machine", "forked", "Shared chat reference")).toBe(true);
  expect(renderDraft(phone, "forked", "machine").draft).toBe("Shared chat reference");
  expect(renderDraft(phone, "typed", "machine").draft).toBe("mine");
});

it("clears a draft another window sent, and never follows what it types", () => {
  mockStorage();
  const connection = {};
  const text = "Shared chat reference";
  const key = (id: string) => draftStorageKey("machine", id);
  const saved = (message: string, more: object = {}) =>
    JSON.stringify({
      version: 1,
      updatedAt: Date.now(),
      draft: { message, attachments: [], queue: [] },
      attempt: null,
      ...more,
    });
  const sending = saved("", {
    attempt: { id: "a", draft: { message: text, attachments: [] }, source: "composer" },
  });
  const queued = saved("", { draft: { message: "", attachments: [], queue: [{ message: text }] } });
  for (const id of ["sent", "refused", "set aside", "swapped", "queued", "typed", "edited"])
    writeDraft(localStorage, key(id), {
      version: 1,
      updatedAt: Date.now(),
      draft: { message: text, attachments: [], queue: [] },
      attempt: null,
    });
  for (const id of ["sent", "refused", "set aside", "swapped", "queued", "typed"])
    expect(renderDraft(connection, id, "machine").draft).toBe(text);
  renderDraft(connection, "edited", "machine").setDraft(`${text}, and mine`);

  // The other window types, clears its box, or lets the saved draft expire: this box stays.
  followSentDraft(key("typed"), saved(text), saved("Typed in the other window"));
  followSentDraft(key("typed"), saved("Typed in the other window"), saved(""));
  followSentDraft(key("typed"), saved(text), null);
  expect(renderDraft(connection, "typed", "machine").draft).toBe(text);

  // Taking the draft to send it clears nothing yet; the machine accepting it does.
  for (const id of ["sent", "refused", "set aside", "swapped"])
    followSentDraft(key(id), saved(text), sending);
  expect(renderDraft(connection, "sent", "machine").draft).toBe(text);
  followSentDraft(key("sent"), sending, null);
  expect(renderDraft(connection, "sent", "machine").draft).toBe("");
  // A refused send goes back into the sender's box, or beside what it typed meanwhile: nothing was sent.
  followSentDraft(key("refused"), sending, saved(text));
  expect(renderDraft(connection, "refused", "machine").draft).toBe(text);
  const aside = { message: text, attachments: [] };
  followSentDraft(
    key("set aside"),
    sending,
    saved("Newer", { draft: { message: "Newer", attachments: [], queue: [], recovered: [aside] } }),
  );
  expect(renderDraft(connection, "set aside", "machine").draft).toBe(text);
  // The same text with another file is not the draft that was sent.
  renderDraft(connection, "swapped", "machine").setAttachments([
    { id: "mine", name: "mine.txt", mime: "text/plain", size: 1 } as never,
  ]);
  followSentDraft(key("swapped"), sending, null);
  expect(renderDraft(connection, "swapped", "machine").draft).toBe(text);
  followSentDraft(key("queued"), saved(text), queued);
  expect(renderDraft(connection, "queued", "machine").draft).toBe("");
  // It sent the text this window has since added to.
  followSentDraft(key("edited"), sending, null);
  expect(renderDraft(connection, "edited", "machine").draft).toBe(`${text}, and mine`);
});
