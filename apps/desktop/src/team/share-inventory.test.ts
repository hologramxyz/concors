import { expect, test } from "vitest";
import { WATCH_BOT_START_CAPABILITY, type AgentInfo } from "@concors/protocol";
import type { Source } from "@/machines/fleet-context";
import { shareChoice } from "./share-inventory";

const machine = (capabilities: string[]) =>
  ({
    host: { machineId: "machine" },
    connection: { transport: { state: { status: "ready", daemon: { capabilities } } } },
  }) as unknown as Source;
const updated = machine([WATCH_BOT_START_CAPABILITY]);
const projects = [{ id: "web", name: "Website", repository: undefined }];
const chat = (botStart?: AgentInfo["botStart"]) =>
  ({
    id: "chat",
    name: "Prepare a release checklist",
    projectId: "web",
    provider: "codex",
    status: "done",
    botStart,
  }) as AgentInfo;
const start = { actionId: "request", botId: "scout", teamId: "team", userId: "me" };
const choose = (agent: AgentInfo, team = "team", source = updated) =>
  shareChoice(source, agent, team, "me", projects);

test("a chat a bot started for this person is shared like their own", () => {
  expect(choose(chat())).toMatchObject({ sessionId: "chat" });
  // Started from the bot's own chat, so no channel asked for it.
  const plain = choose(chat(start));
  expect(plain).toMatchObject({ sessionId: "chat", startedBy: "scout" });
  expect(plain).not.toHaveProperty("actionId");
  expect(plain).not.toHaveProperty("roomOnly");
  // Another team is open: still the owner's chat, without that team's request.
  expect(choose(chat({ ...start, roomId: "room" }), "other")).not.toHaveProperty("roomId");
});

test("the channel that asked for a chat keeps its request", () => {
  expect(choose(chat({ ...start, roomId: "room" }))).toMatchObject({
    actionId: "request",
    roomId: "room",
    startedBy: "scout",
  });
});

test("a machine not yet updated shares a bot's chat only with the channel that asked", () => {
  const old = machine([]);
  expect(choose(chat(start), "team", old)).toBeUndefined();
  expect(choose(chat({ ...start, roomId: "room" }), "other", old)).toBeUndefined();
  expect(choose(chat({ ...start, roomId: "room" }), "team", old)).toMatchObject({
    roomId: "room",
    roomOnly: true,
  });
  expect(choose(chat(), "team", old)).toMatchObject({ sessionId: "chat" });
});

test("a chat a bot started for someone else is not this person's to share", () => {
  expect(choose(chat({ ...start, userId: "sam" }))).toBeUndefined();
});
