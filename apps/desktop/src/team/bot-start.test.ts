import { expect, it } from "vitest";
import type { AgentInfo } from "@concors/protocol";
import { botStartFor, connectedBotChatSource, sessionState } from "./bot-start";

const botStart = { actionId: "action", botId: "bot", teamId: "team", userId: "requester" };
const agent = { id: "session", botStart } as AgentInfo;

it("resolves a completed start from its original connection after switching machines", () => {
  const original = { state: { status: "ready" as const } };
  const selected = { state: { status: "ready" as const } };
  const local = { machine: "second", agents: [], connection: selected };
  const owner = {
    host: { machineId: "first" },
    agents: [agent],
    connection: { transport: original },
  };
  const source = connectedBotChatSource("first", local, [owner]);
  expect(
    source?.agents.find((chat) => botStartFor(chat, "requester", "team")?.actionId === "action"),
  ).toBe(agent);
  expect(source?.connection).toBe(original);
  expect(
    connectedBotChatSource("first", local, [{ ...owner, connection: { transport: null } }]),
  ).toBeUndefined();
});

it("never treats a queued session as a successful result", () => {
  expect(sessionState("start_session", "done", null)).toBe("started");
  expect(sessionState("start_session", "done", undefined, "failed")).toBe("failed");
  expect(sessionState("start_session", "done", "failed", "done")).toBe("failed");
  expect(sessionState("start_session", "failed", "done")).toBe("done");
  expect(sessionState("start_session", "done", "interrupted")).toBe("interrupted");
  expect(sessionState("follow_up", "done", null)).toBe("sent");
  expect(sessionState("review_pr", "done", null)).toBe("started");
  expect(sessionState("create_tab", "done", null)).toBe("done");
});
