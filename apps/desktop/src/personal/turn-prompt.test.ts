import { expect, it, vi } from "vitest";
import type { AgentItem, AgentOperation } from "@concors/protocol";
import { findTurnPrompt, loadedTurnPrompt } from "./turn-prompt";

/** A machine holding these rows, answering as the daemon does: pages of 80, newest last. */
function machine(rows: Pick<AgentItem, "kind" | "turnId">[], listed = 200) {
  const all = rows.map((row, position) => ({ ...row, id: `${position}`, position }) as AgentItem);
  const read = vi.fn((before: number) => all.filter((row) => row.position < before).slice(-80));
  const request = async (operation: AgentOperation) => {
    const sent = all.filter((row) => row.kind === "user");
    const conversation = {
      items: operation.kind === "read" ? read(operation.before ?? Infinity) : [],
    };
    const messageIndex = {
      messages: sent.slice(-listed).map(({ id, position }) => ({ id, position, preview: "" })),
      hasMore: sent.length > listed,
    };
    return { outcome: { status: "ok", conversation, messageIndex } };
  };
  const find = (turnId: string) =>
    findTurnPrompt(request as unknown as Parameters<typeof findTurnPrompt>[0], "session", turnId);
  return { find, read };
}
const sent = (turnId: string) => ({ kind: "user" as const, turnId });
const steps = (turnId: string, count: number) =>
  Array.from({ length: count }, () => ({ kind: "tool" as const, turnId }));

it("finds the message that started a long turn without paging through its steps", async () => {
  const { find, read } = machine([
    sent("old"),
    ...steps("old", 5),
    sent("turn"),
    ...steps("turn", 900),
  ]);
  expect((await find("turn"))?.position).toBe(6);
  expect(read).toHaveBeenCalledTimes(1);
});
it("finds the first message of a turn that was sent more while it ran", async () => {
  const { find } = machine([
    sent("old"),
    sent("turn"),
    ...steps("turn", 200),
    sent("turn"),
    ...steps("turn", 200),
  ]);
  expect((await find("turn"))?.position).toBe(1);
});
it("finds the only message of a chat", async () => {
  const { find } = machine([sent("turn"), ...steps("turn", 100)]);
  expect((await find("turn"))?.position).toBe(0);
});
it("never offers another turn's message, or one it cannot tell is the first", async () => {
  expect(await machine([sent("old"), ...steps("turn", 100)]).find("turn")).toBeUndefined();
  const many = Array.from({ length: 3 }, () => [sent("turn"), ...steps("turn", 100)]).flat();
  expect(await machine(many, 2).find("turn")).toBeUndefined();
});
it("uses a loaded message that may not be the first only when the machine cannot be asked", () => {
  const rows = [sent("turn"), ...steps("turn", 3)] as AgentItem[];
  expect(loadedTurnPrompt(rows, "turn", { hasEarlier: true, canAsk: true })).toBeUndefined();
  expect(loadedTurnPrompt(rows, "turn", { hasEarlier: true, canAsk: false })).toBe(rows[0]);
  expect(loadedTurnPrompt(rows, "turn", { hasEarlier: false, canAsk: true })).toBe(rows[0]);
  const after = [sent("old") as AgentItem, ...rows];
  expect(loadedTurnPrompt(after, "turn", { hasEarlier: true, canAsk: true })).toBe(rows[0]);
});
