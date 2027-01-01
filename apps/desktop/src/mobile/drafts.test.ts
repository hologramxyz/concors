import { expect, it, vi } from "vitest";
import { hostDraftStorage } from "./drafts";

it("restores the host's drafts by key and sends each change back to it", () => {
  const save = vi.fn();
  const storage = hostDraftStorage(
    () => ({ scope: "account", drafts: { first: "one", second: "two" } }),
    save,
  );
  expect(storage.getItem("first")).toBe("one");
  expect(storage.getItem("second")).toBe("two");
  expect(storage.getItem("third")).toBeNull();
  storage.setItem("first", "one, edited");
  // The host's state still carries what it loaded; this page's own value is the current one.
  expect(storage.getItem("first")).toBe("one, edited");
  expect(storage.getItem("second")).toBe("two");
  storage.removeItem("second");
  storage.removeItem("third");
  expect(storage.getItem("second")).toBeNull();
  expect(save.mock.calls).toEqual([
    ["first", "one, edited"],
    ["second", null],
  ]);
});

it("keeps what was typed before the host's drafts arrived", () => {
  let state: { scope: string; drafts?: Record<string, string> } | null = null;
  const storage = hostDraftStorage(() => state, vi.fn());
  state = { scope: "account" };
  storage.setItem("first", "typed");
  state = { scope: "account", drafts: { first: "saved", second: "two" } };
  expect(storage.getItem("first")).toBe("typed");
  expect(storage.getItem("second")).toBe("two");
});

it("starts from the new account's drafts when the account changes", () => {
  let state = { scope: "one", drafts: { chat: "mine" } as Record<string, string> };
  const storage = hostDraftStorage(() => state, vi.fn());
  expect(storage.getItem("chat")).toBe("mine");
  state = { scope: "two", drafts: {} };
  expect(storage.getItem("chat")).toBeNull();
});

it("forgets the saved copy of a draft too large for the host", () => {
  const save = vi.fn();
  const storage = hostDraftStorage(() => ({ scope: "account", drafts: { chat: "small" } }), save);
  expect(() => storage.setItem("chat", "x".repeat(64 * 1024 + 1))).toThrow();
  expect(storage.getItem("chat")).toBeNull();
  expect(save.mock.calls).toEqual([["chat", null]]);
});
