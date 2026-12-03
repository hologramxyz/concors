import { describe, expect, it } from "vitest";
import type { DmMessage, Machine, SharedMachine } from "@concors/api-client";
import {
  cardKey,
  latestCard,
  memberChatCard,
  panelCovers,
  openWatchPanel,
  panelFor,
  panelKey,
  toggleChatPanel,
  type DmChatPanel,
} from "./chat-panel-state";
import { cardPlace, type OpenDmCard } from "./open-card";

const card = (sessionId: string, machineId = "box", name = sessionId): OpenDmCard => ({
  id: `card-${sessionId}-${Math.random()}`,
  access: "open",
  machineId,
  projectId: "site",
  sessionId,
  name,
  status: "working",
  filesChanged: 0,
  updatedAt: "2026-12-02T00:00:00.000Z",
});

describe("the chat panel beside a conversation", () => {
  it("opens a card's chat, swaps to another, and closes on the same chat again", () => {
    const opened = toggleChatPanel(null, "crew", card("pricing"));
    expect(opened?.card.sessionId).toBe("pricing");
    const swapped = toggleChatPanel(opened, "crew", card("signup"));
    expect(swapped?.card.sessionId).toBe("signup");
    // Another card of the same chat (posted twice) is the same chat: it closes.
    expect(toggleChatPanel(swapped, "crew", card("signup"))).toBeNull();
  });

  it("keys a chat by its machine as well as its session", () => {
    expect(cardKey(card("pricing", "a"))).not.toBe(cardKey(card("pricing", "b")));
    const opened = toggleChatPanel(null, "crew", card("pricing", "a"));
    expect(toggleChatPanel(opened, "crew", card("pricing", "b"))?.card.machineId).toBe("b");
  });

  it("belongs to the conversation it was opened from", () => {
    const opened: DmChatPanel = { conversationId: "crew", card: card("pricing") };
    expect(panelFor(opened, "crew")).toBe(opened);
    expect(panelFor(opened, "simone")).toBeNull();
    expect(panelFor(opened, null)).toBeNull();
    expect(panelFor(null, "crew")).toBeNull();
    // A card in another conversation opens there rather than closing this one.
    expect(toggleChatPanel(opened, "simone", card("pricing"))?.conversationId).toBe("simone");
  });

  it("opens a watch link in the same place, over a card's chat, and a card again over it", () => {
    const watching = openWatchPanel("crew", "wl_e2e0123456789abcd");
    expect(panelFor(watching, "crew")).toBe(watching);
    expect(panelFor(watching, "simone")).toBeNull();
    expect(panelKey(watching)).toBe("watch:wl_e2e0123456789abcd");
    // A link is not a chat card: its key never matches a card's, so a card opens over it.
    const opened = toggleChatPanel(watching, "crew", card("pricing"));
    expect(opened?.card.sessionId).toBe("pricing");
    expect(opened && panelKey(opened)).toBe(cardKey(card("pricing")));
  });

  it("names the chat by its newest card", () => {
    const clicked = card("pricing", "box", "Pricing page");
    const messages = [
      { cards: [clicked] },
      { cards: [{ id: "x", access: "private" as const }] },
      { cards: [card("pricing", "box", "Pricing page fix")] },
      { cards: [card("signup", "box", "Signup bug")] },
    ] satisfies Pick<DmMessage, "cards">[];
    expect(latestCard(clicked, messages).name).toBe("Pricing page fix");
    expect(latestCard(clicked, []).name).toBe("Pricing page");
  });

  it("sits beside the conversation when there is room, over it when there is not", () => {
    expect(panelCovers(0)).toBe(false); // not measured yet
    expect(panelCovers(700)).toBe(true);
    expect(panelCovers(760)).toBe(true);
    expect(panelCovers(761)).toBe(false);
    expect(panelCovers(1100)).toBe(false);
  });
});

describe("where a card's chat is", () => {
  const shared = {
    machine: { id: "simone-box" },
    owner: { userId: "u-simone", name: "Simone" },
    grants: [],
  } as unknown as SharedMachine;
  const mine = { id: "my-other-box", name: "Spare" } as Machine;

  it("is here when it runs on the machine this window is connected to", () => {
    expect(cardPlace(card("a", "box"), "box", undefined, undefined)).toEqual({ kind: "here" });
  });

  it("is on a teammate's machine shared with this person", () => {
    expect(cardPlace(card("a", "simone-box"), "box", [shared], undefined)).toEqual({
      kind: "shared",
      entry: shared,
    });
  });

  it("is on another of this person's machines", () => {
    expect(cardPlace(card("a", "my-other-box"), "box", [shared], [mine])).toEqual({
      kind: "own",
      machine: mine,
    });
  });

  it("waits for both lists before saying it cannot be reached", () => {
    expect(cardPlace(card("a", "gone"), "box", undefined, [mine]).kind).toBe("loading");
    expect(cardPlace(card("a", "gone"), "box", [shared], undefined).kind).toBe("loading");
    expect(cardPlace(card("a", "gone"), "box", [shared], [mine]).kind).toBe("unreachable");
  });
});

describe("a chat opened from a teammate's panel", () => {
  it("opens beside the conversation as a card would, named and staged the same way", () => {
    const opened = memberChatCard(
      {
        id: "s-1",
        projectId: "site",
        name: "claude",
        paneName: "Pricing page",
        tabName: undefined,
        status: "idle",
        pending: [],
        backgroundAgents: 0,
        changes: { files: 3, insertions: 10, deletions: 2 },
        updatedAt: "2026-12-02T00:00:00.000Z",
      } as unknown as Parameters<typeof memberChatCard>[0],
      "dashk-box",
    );
    expect(opened).toMatchObject({
      access: "open",
      machineId: "dashk-box",
      sessionId: "s-1",
      name: "Pricing page",
      status: "done",
      filesChanged: 3,
    });
    // Opening it twice is one chat, the same one a card of it would open.
    expect(cardKey(opened)).toBe(cardKey(card("s-1", "dashk-box")));
  });
});
