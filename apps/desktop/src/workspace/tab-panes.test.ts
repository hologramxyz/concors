import { describe, expect, it } from "vitest";
import type { WorkspaceTab } from "@concors/protocol";
import { chatNeedsOwnActions, type PaneNode } from "./tab-panes";

const pane = (id: string, profile: "chat" | "shell"): PaneNode => ({
  id,
  kind: "pane",
  profile,
  sessionId: `session-${id}`,
});

/** A tab split once: the main pane is the first stored, whichever side it shows on. */
const split = (main: PaneNode, other: PaneNode) =>
  ({
    root: "split",
    nodes: [
      main,
      {
        id: "split",
        kind: "split",
        axis: "horizontal",
        ratio: 0.5,
        first: other.id,
        second: main.id,
      },
      other,
    ],
  }) as unknown as WorkspaceTab;

describe("chatNeedsOwnActions", () => {
  const chat = pane("a", "chat");
  const second = pane("b", "chat");
  const terminal = pane("t", "shell");

  it("leaves a tab's one chat to the tab's row, alone or beside a terminal", () => {
    expect(chatNeedsOwnActions({ root: "a", nodes: [chat] } as unknown as WorkspaceTab, chat)).toBe(
      false,
    );
    expect(chatNeedsOwnActions(split(chat, terminal), chat)).toBe(false);
  });

  it("gives each chat of a tab of several its own, the main one too", () => {
    const tab = split(chat, second);
    expect(chatNeedsOwnActions(tab, chat)).toBe(true);
    expect(chatNeedsOwnActions(tab, second)).toBe(true);
  });

  it("gives a chat its own beside a chat pane that has not started, which the row counts too", () => {
    const unstarted: PaneNode = { id: "n", kind: "pane", profile: "chat", sessionId: null };
    const tab = split(chat, unstarted);
    expect(chatNeedsOwnActions(tab, chat)).toBe(true);
    expect(chatNeedsOwnActions(tab, unstarted)).toBe(false);
  });

  it("gives a lone chat its own when a terminal is the main pane, whose row has no chat", () => {
    expect(chatNeedsOwnActions(split(terminal, chat), chat)).toBe(true);
  });

  it("never takes a terminal for a chat", () => {
    expect(chatNeedsOwnActions(split(chat, terminal), terminal)).toBe(false);
    expect(chatNeedsOwnActions(split(terminal, chat), terminal)).toBe(false);
  });
});
