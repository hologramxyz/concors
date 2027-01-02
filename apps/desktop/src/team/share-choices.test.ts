import { expect, test } from "vitest";
import type { ChatShare } from "@concors/api-client";
import { sharedWithMe, shareRecipients, steerText } from "./share-choices";

const share = (over: Partial<ChatShare>): ChatShare => ({
  id: "share",
  teamId: "team",
  roomId: "room",
  messageId: "message",
  hostId: "host",
  title: "Fix the test",
  projectName: "Website",
  threadId: null,
  actionId: null,
  repository: null,
  provider: "claude",
  createdAt: "2026-12-20T15:45:00Z",
  status: "working",
  saved: false,
  revoked: false,
  ...over,
});

test("Projects lists only chats given to this person by name", () => {
  const mine = share({ id: "mine", access: "steer", to: { kind: "person", id: "me" } });
  expect(
    sharedWithMe(
      [
        mine,
        share({ id: "channel", to: { kind: "channel", id: "room" } }),
        share({ id: "older-server" }),
        share({ id: "theirs", to: { kind: "person", id: "someone" } }),
        share({ id: "stopped", revoked: true, to: { kind: "person", id: "me" } }),
        share({ id: "own", hostId: "me", to: { kind: "person", id: "me" } }),
      ],
      "me",
    ),
  ).toEqual([mine]);
});

test("a steering message tells the coding agent who sent it", () => {
  expect(steerText("Sam", "Keep the old handler")).toBe("Sam (shared chat): Keep the old handler");
  expect(steerText(undefined, "Stop")).toBe("A teammate (shared chat): Stop");
});

test("a private bot is offered with its Personal space, beside the team's people and bots", () => {
  const bot = (id: string, over = {}) =>
    ({ id, name: id, canDm: true, appearance: null, externalProvider: null, ...over }) as never;
  const view = {
    members: [
      { id: "me", name: "Maya", image: null },
      { id: "leo", name: "Leo", image: null },
    ] as never,
    bots: [
      bot("reviewer"),
      bot("devin", { externalProvider: "devin" }),
      bot("hidden", { canDm: false }),
    ],
  };
  const personal = { id: "personal", bots: [bot("scout"), bot("reviewer")] };
  expect(shareRecipients(view, personal, "me")).toEqual([
    { kind: "person", id: "leo", name: "Leo", image: null },
    { kind: "bot", id: "reviewer", name: "reviewer", appearance: null },
    { kind: "bot", id: "devin", name: "devin", appearance: null, unavailable: "Not available yet" },
    { kind: "bot", id: "scout", name: "scout", appearance: null, team: "personal" },
  ]);
  expect(shareRecipients(view, undefined, "me").some((r) => r.team)).toBe(false);
});
