import { describe, expect, it } from "vitest";
import {
  SUPERVISOR_RESULT_TITLE,
  SUPERVISOR_STATUS_TITLE,
  type AgentItem,
  type SupervisorStatusItem,
} from "@concors/protocol";
import { cardChats, cardWorkspace, latestAnswer } from "./chat-cards";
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

  it("names the workspace before the chat only where two cards share a chat name", () => {
    const shown = [
      entry(1, { chat: "HUD polish", workspace: "Game" }),
      entry(2, { chat: "HUD polish", workspace: "Editor" }),
      entry(3, { chat: "Release", workspace: "Game" }),
    ];
    expect(shown.map((e) => cardWorkspace(e, shown))).toEqual(["Game", "Editor", null]);
    // One chat mentioned twice is still one chat.
    expect(cardWorkspace(shown[0]!, [shown[0]!, { ...shown[0]!, id: "again" }])).toBeNull();
  });

  it("keeps cards on the newest answer only, a status or a result", () => {
    const item = (id: string, kind: string, title = "") => ({ id, kind, title }) as AgentItem;
    expect(
      latestAnswer([
        item("s1", "system", SUPERVISOR_STATUS_TITLE),
        item("r1", "system", SUPERVISOR_RESULT_TITLE),
        item("m", "assistant"),
        item("n", "system", "Agent result"),
      ]),
    ).toBe("r1");
    expect(latestAnswer([item("s1", "system", SUPERVISOR_STATUS_TITLE)])).toBe("s1");
    expect(latestAnswer([item("m", "assistant")])).toBeNull();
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
  it("folds every run of two update rows or more, its latest too, and nothing else", () => {
    type Row = AgentItem & { earlierResults?: Row[]; lone?: true };
    const rows = noticeFolds<Row>([
      notice("a"),
      message("m1"),
      notice("b"),
      notice("c"),
      message("m2"),
    ]);
    // A single update row is its own line, never a fold of one.
    expect(rows.map((row) => [row.id.split(":").at(-1), row.earlierResults?.length ?? 0])).toEqual([
      ["a", 0],
      ["m1", 0],
      ["b", 2],
      ["m2", 0],
    ]);
    // Marked, so it is drawn as the rows in a fold are.
    expect(rows[0]?.lone).toBe(true);
    expect(rows[2]?.lone).toBeUndefined();
    expect(earlierResults(1)).toBe("1 earlier result");
    expect(earlierResults(2)).toBe("2 earlier results");
  });
});
