import { it, expect, vi } from "vitest";
import { draftStore, isUnread, writeChannelNotif } from "./state";
vi.mock("@/auth/api", () => ({ api: {} }));
vi.mock("@/data/api-resource", () => ({}));
it("limits unread dots to the chosen activity per account even without storage", () => {
  const room = {
    id: "design",
    name: "Design",
    kind: "channel",
    visibility: "private",
    people: [],
    bots: [],
    topic: "",
    description: "",
    lastAt: "2026-01-04T00:00:00Z",
    lastMentionAt: "2026-01-02T00:00:00Z",
  } as const;
  const channel = { ...room, people: [], bots: [] };
  const seen = { design: "2026-01-03T00:00:00Z" };
  writeChannelNotif(channel.id, "muted", "alex");
  expect(isUnread(channel, seen, "alex")).toBe(false);
  expect(isUnread(channel, seen, "other")).toBe(true);
  writeChannelNotif(channel.id, "mentions", "alex");
  expect(isUnread(channel, seen, "alex")).toBe(false);
  expect(isUnread({ ...channel, lastMentionAt: channel.lastAt }, seen, "alex")).toBe(true);
  writeChannelNotif(channel.id, "all", "alex");
  expect(isUnread(channel, seen, "alex")).toBe(true);
});

it("keeps the task and the question a draft was started under", () => {
  const drafts = draftStore(null);
  const under = { task: "older", question: "first" };
  drafts.write("a", "No, ship", under);
  drafts.write("a", "No, ship it", { task: "newer", question: "second" });
  expect(drafts.read("a")).toEqual({ text: "No, ship it", under });
  drafts.write("a", "");
  drafts.write("a", "Skip Linux", { task: "older" });
  drafts.write("a", "Skip Linux too", under);
  expect(drafts.read("a")?.under).toEqual({ task: "older" });
});
