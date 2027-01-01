import { expect, it } from "vitest";
import { parseSavedDrafts, saveDraft, serializeSavedDrafts } from "./saved-drafts";

it("keeps each chat's draft under its own key and forgets one that is cleared", () => {
  let drafts = saveDraft({}, "machine:first", "one");
  drafts = saveDraft(drafts, "machine:second", "two");
  drafts = saveDraft(drafts, "machine:first", "one, edited");
  expect(drafts).toEqual({ "machine:second": "two", "machine:first": "one, edited" });
  drafts = saveDraft(drafts, "machine:second", null);
  expect(drafts).toEqual({ "machine:first": "one, edited" });
  expect(serializeSavedDrafts(saveDraft(drafts, "machine:first", null), "user")).toBeNull();
});

it("drops the draft written longest ago past the limit", () => {
  let drafts = {};
  for (let index = 0; index < 42; index += 1) drafts = saveDraft(drafts, `chat-${index}`, "text");
  drafts = saveDraft(drafts, "chat-5", "newer");
  expect(Object.keys(drafts)).toHaveLength(40);
  expect(Object.keys(drafts)[0]).toBe("chat-2");
  expect(Object.keys(drafts).at(-1)).toBe("chat-5");
});

it("reads back only the account that saved them, and nothing from damaged storage", () => {
  const raw = serializeSavedDrafts({ "machine:chat": "text" }, "user");
  expect(parseSavedDrafts(raw, "user")).toEqual({ "machine:chat": "text" });
  expect(parseSavedDrafts(raw, "someone-else")).toEqual({});
  expect(parseSavedDrafts("{", "user")).toEqual({});
  expect(
    parseSavedDrafts(JSON.stringify({ account: "user", drafts: { chat: 1 } }), "user"),
  ).toEqual({});
  expect(parseSavedDrafts(null, "user")).toEqual({});
});
