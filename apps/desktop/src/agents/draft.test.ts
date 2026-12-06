import * as React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { moveAgentDraft, useAgentDraft as renderDraft, type ComposerAttempt } from "./draft";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof React>()),
  useCallback: <T>(callback: T) => callback,
  useMemo: <T>(factory: () => T) => factory(),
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
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  const sessionId = crypto.randomUUID();
  const machineId = "machine";
  const current = renderDraft({}, sessionId, machineId);
  current.setDraft("unsent text");
  expect(renderDraft({}, sessionId, machineId).draft).toBe("unsent text");

  const attempt: ComposerAttempt = {
    id: crypto.randomUUID(),
    draft: { message: "unsent text", attachments: [] },
    operation: { kind: "send", sessionId, text: "unsent text" },
  };
  current.attempt.current = attempt;
  current.sending.current = true;
  current.setBusy(true);
  const recovered = renderDraft({}, sessionId, machineId);

  expect(recovered).toMatchObject({ draft: "unsent text", busy: false, uncertain: true });
  expect(recovered.attempt.current).toEqual(attempt);
  expect(recovered.sending.current).toBe(false);
  expect(renderDraft({}, crypto.randomUUID(), machineId).draft).toBe("");
});
