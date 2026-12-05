import { describe, expect, it } from "vitest";
import type { AgentItem, SupervisorStatusItem } from "@concors/protocol";
import { cardChats } from "./chat-cards";
import { earlierResults, noticeFolds } from "./finished-notice";

const entry = (n: number, patch: Partial<SupervisorStatusItem> = {}): SupervisorStatusItem => ({
  id: `item-${n}`,
  group: "need-you",
  kind: "approval",
  sessionId: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  chat: `Chat ${n}`,
  workspace: "",
  text: "wants to run a check.",
  ...patch,
});

describe("an answer's chat cards", () => {
  it("shows one card per chat mentioned, five at most, then how many more", () => {
    const items = [1, 2, 2, 3, 4, 5, 6, 7].map((n) => entry(n));
    const { shown, more } = cardChats(items);
    expect(shown.map((e) => e.chat)).toEqual(["Chat 1", "Chat 2", "Chat 3", "Chat 4", "Chat 5"]);
    expect(more).toBe(2);
    expect(cardChats(items.slice(0, 3))).toMatchObject({ more: 0 });
  });
});

describe("the Supervisor's earlier results", () => {
  const notice = (id: string, chat = "00000000-0000-4000-8000-000000000001") =>
    ({
      id: `supervisor-watch:00000000-0000-4000-8000-0000000000ff:${chat}:${id}`,
      kind: "system",
      title: "Agent result",
    }) as AgentItem;
  const message = (id: string) => ({ id, kind: "assistant", title: "" }) as AgentItem;
  it("folds every run of update rows, its latest too, and nothing else", () => {
    type Row = AgentItem & { earlierResults?: Row[] };
    const rows = noticeFolds<Row>([
      notice("a"),
      message("m1"),
      notice("b"),
      notice("c"),
      message("m2"),
    ]);
    expect(rows.map((row) => [row.id.split(":").at(-1), row.earlierResults?.length ?? 0])).toEqual([
      ["a", 1],
      ["m1", 0],
      ["b", 2],
      ["m2", 0],
    ]);
    expect(earlierResults(1)).toBe("1 earlier result");
    expect(earlierResults(2)).toBe("2 earlier results");
  });
});
