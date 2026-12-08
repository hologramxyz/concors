import { describe, expect, it } from "vitest";
import type { AgentItem, SupervisorDelivery } from "@concors/protocol";
import { workRows } from "./session-work";

const BOT = "11111111-1111-4111-8111-111111111111";
const QA = "22222222-2222-4222-8222-222222222222";
const HUD = "33333333-3333-4333-8333-333333333333";

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second)).toISOString();

function item(id: string, kind: AgentItem["kind"], second: number): AgentItem {
  return { id, kind, text: "", createdAt: at(second) } as AgentItem;
}

function delivery(
  id: string,
  sessionId: string,
  second: number,
  status: SupervisorDelivery["status"] = "working",
): SupervisorDelivery {
  return {
    id,
    supervisorId: BOT,
    sessionId,
    projectId: BOT,
    text: `Work ${id}`,
    status,
    createdAt: at(second),
    updatedAt: at(second),
  };
}

const blocks = [
  { kind: "user" as const, item: item("u1", "user", 0) },
  { kind: "group" as const, key: "group:u1", items: [item("a1", "assistant", 2)] },
  { kind: "user" as const, item: item("u2", "user", 10) },
  { kind: "group" as const, key: "group:u2", items: [item("a2", "assistant", 12)] },
];

describe("workRows", () => {
  it("puts each delivery in the group after the person's message before it", () => {
    const rows = workRows(blocks, [delivery("d1", QA, 1), delivery("d2", HUD, 11)], []);
    expect(rows.get("group:u1")?.map((row) => row.delivery.id)).toEqual(["d1"]);
    expect(rows.get("group:u2")?.map((row) => row.delivery.id)).toEqual(["d2"]);
  });

  it("shows a chat sent twice in one group once, as its latest", () => {
    const rows = workRows(blocks, [delivery("d1", HUD, 1), delivery("d2", HUD, 3)], []);
    expect(rows.get("group:u1")?.map((row) => row.delivery.id)).toEqual(["d2"]);
  });

  it("keeps how earlier work ended, and only the latest is live", () => {
    const rows = workRows(blocks, [delivery("d1", QA, 1, "failed"), delivery("d2", QA, 11)], []);
    expect(rows.get("group:u1")?.[0]?.outcome).toEqual({ kind: "failed", text: "" });
    expect(rows.get("group:u2")?.[0]?.outcome).toBeNull();
  });

  it("reads a stopped piece of work as stopped", () => {
    const rows = workRows(
      blocks,
      [delivery("d1", QA, 1, "interrupted"), delivery("d2", QA, 11)],
      [],
    );
    expect(rows.get("group:u1")?.[0]?.outcome?.kind).toBe("stopped");
  });
});
