import { describe, expect, it } from "vitest";
import type { LayoutNode, WorkspaceTab } from "@concors/protocol";
import { severalChats } from "./tab-panes";

const pane = (id: string, profile: "chat" | "shell"): LayoutNode => ({
  id,
  kind: "pane",
  profile,
  sessionId: `session-${id}`,
});

/** A tab split once, holding the two panes side by side. */
const split = (first: LayoutNode, second: LayoutNode) =>
  ({
    root: "split",
    nodes: [
      {
        id: "split",
        kind: "split",
        axis: "horizontal",
        ratio: 0.5,
        first: first.id,
        second: second.id,
      },
      first,
      second,
    ],
  }) as unknown as WorkspaceTab;

describe("severalChats", () => {
  it("counts a tab's chats, not its terminals", () => {
    expect(severalChats(split(pane("a", "chat"), pane("b", "chat")))).toBe(true);
    // A chat beside a running terminal is the tab's one chat: its own row already acts on it.
    expect(severalChats(split(pane("a", "chat"), pane("b", "shell")))).toBe(false);
    expect(severalChats(split(pane("a", "shell"), pane("b", "shell")))).toBe(false);
  });

  it("is false for a tab of one chat", () => {
    const only = pane("a", "chat");
    expect(severalChats({ root: "a", nodes: [only] } as unknown as WorkspaceTab)).toBe(false);
  });
});
