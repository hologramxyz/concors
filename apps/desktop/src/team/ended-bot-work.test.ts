import { describe, expect, it, vi } from "vitest";
import { clearEndedBotWork, endedBotWork, heldByQueue } from "./ended-bot-work";

const job = {
  id: "job",
  hostId: "maya",
  machineId: "mac",
  status: "stopped" as const,
  actions: ["bot-1", "bot-2"],
  sessions: ["chat"],
};
const queued = (id: string) => ({ id, text: "", attachments: [], queuedAt: "" });
const chat = { id: "chat", status: "idle" as const, queue: [queued("bot-1"), queued("mine")] };

describe("endedBotWork", () => {
  it("takes a stopped bot's instruction out of a paused queue and leaves the host's", () => {
    expect(endedBotWork([job], [chat], [], "maya", "mac")).toEqual({
      remove: [{ kind: "queue-remove", sessionId: "chat", id: "bot-1" }],
      interrupt: [],
      ask: [],
      resume: [],
      forget: [],
    });
  });

  it("keeps the instruction while the bot may still steer", () => {
    for (const status of ["working", "paused", "needs_input", "waiting"] as const)
      expect(endedBotWork([{ ...job, status }], [chat], [], "maya", "mac").remove).toEqual([]);
  });

  it("takes out what a paused bot queued under a note that has since changed", () => {
    const text = (note: string) =>
      ["From @reviewer, at the host’s request. Continuing.", "Work only.", note, "Do not."].join(
        "\n",
      );
    const paused = { ...job, status: "paused" as const, shared: true, goal: "New note" };
    const old = { ...queued("bot-1"), text: text("Old note") };
    expect(endedBotWork([paused], [{ ...chat, queue: [old] }], [], "maya", "mac").remove).toEqual([
      { kind: "queue-remove", sessionId: "chat", id: "bot-1" },
    ]);
    // A note cut short is a new note, not the start of the old one.
    const longer = { ...queued("bot-1"), text: text("New note and more") };
    expect(
      endedBotWork([paused], [{ ...chat, queue: [longer] }], [], "maya", "mac").remove,
    ).toHaveLength(1);
    const typed = { ...queued("bot-1"), text: text("New note\nDone when Version matches") };
    expect(endedBotWork([paused], [{ ...chat, queue: [typed] }], [], "maya", "mac").remove).toEqual(
      [],
    );
    const current = { ...queued("bot-1"), text: text("New note") };
    expect(
      endedBotWork([paused], [{ ...chat, queue: [current] }], [], "maya", "mac").remove,
    ).toEqual([]);
    // A turn it already started finishes, unless it waits on an approval for the old note.
    const running = { id: "chat", status: "working" as const, turnId: "turn", queue: [] };
    const delivered = [{ id: "bot-1", sessionId: "chat" }];
    const changed = { ...paused, progress: "Note changed. Hand back to continue." };
    expect(endedBotWork([changed], [running], delivered, "maya", "mac").interrupt).toEqual([]);
    const asking = { ...running, status: "needs_input" as const };
    expect(endedBotWork([changed], [asking], delivered, "maya", "mac").interrupt).toEqual([
      { id: "bot-1", sessionId: "chat", turnId: "turn", noteChanged: "job" },
    ]);
    // A window that did not hand the turn over asks the chat whose turn it is.
    expect(endedBotWork([changed], [asking], [], "maya", "mac").ask).toEqual([
      { sessionId: "chat", turnId: "turn", goal: "New note", noteChanged: "job" },
    ]);
    expect(endedBotWork([changed], [running], [], "maya", "mac").ask).toEqual([]);
    // A queue the host had already paused is theirs to resume.
    expect(
      endedBotWork([changed], [{ ...asking, queuePaused: true }], delivered, "maya", "mac")
        .interrupt,
    ).toEqual([{ id: "bot-1", sessionId: "chat", turnId: "turn" }]);
    // A plain pause keeps its approval.
    const held = { ...paused, progress: "The host took over." };
    expect(endedBotWork([held], [asking], delivered, "maya", "mac").interrupt).toEqual([]);
  });

  it("resumes on hand back only a queue that a changed note paused", () => {
    const working = { ...job, status: "working" as const, shared: true };
    const stopped = { id: "chat", status: "interrupted" as const, queue: [], queuePaused: true };
    const look = (
      j: Parameters<typeof endedBotWork>[0][number],
      c: typeof stopped,
      ids: string[],
    ) => endedBotWork([j], [c], [], "maya", "mac", new Map(ids.map((id) => [id, "job"])));
    expect(look(working, stopped, ["chat"]).resume).toEqual(["chat"]);
    // Paused by the host, or before the note changed: not this app's to resume.
    expect(look(working, stopped, []).resume).toEqual([]);
    // Not until the bot is handed back.
    const paused = { ...working, status: "paused" as const };
    expect(look(paused, stopped, ["chat"])).toMatchObject({ resume: [], forget: [] });
    // Stopped instead: another bot given the chat later does not resume it.
    expect(look(job, stopped, ["chat"])).toMatchObject({ resume: [], forget: ["chat"] });
    expect(look({ ...working, id: "next" }, stopped, ["chat"]).resume).toEqual([]);
    // The host resumed it meanwhile, so a pause after that is their own.
    expect(look(paused, { ...stopped, queuePaused: false }, ["chat"]).forget).toEqual(["chat"]);
  });

  it("leaves other hosts, machines and chats alone", () => {
    expect(endedBotWork([job], [chat], [], "leo", "mac").remove).toEqual([]);
    expect(endedBotWork([job], [chat], [], "maya", "linux").remove).toEqual([]);
    expect(endedBotWork([job], [{ ...chat, id: "other" }], [], "maya", "mac").remove).toEqual([]);
  });

  it("interrupts the turn the bot started, such as one waiting on an approval", () => {
    const running = { id: "chat", status: "needs_input" as const, turnId: "turn", queue: [] };
    const delivered = [{ id: "bot-2", sessionId: "chat" }];
    expect(endedBotWork([job], [running], delivered, "maya", "mac").interrupt).toEqual([
      { id: "bot-2", sessionId: "chat", turnId: "turn" },
    ]);
    // One still running, before it has asked for anything, is stopped the same way.
    for (const status of ["starting", "working"] as const)
      expect(
        endedBotWork([job], [{ ...running, status }], delivered, "maya", "mac").interrupt,
      ).toEqual([{ id: "bot-2", sessionId: "chat", turnId: "turn" }]);
    // The host's own turn, with the bot's instruction still queued behind it, keeps running.
    expect(
      endedBotWork([job], [{ ...running, queue: [queued("bot-2")] }], delivered, "maya", "mac")
        .interrupt,
    ).toEqual([]);
    expect(endedBotWork([job], [running], [], "maya", "mac").interrupt).toEqual([]);
    expect(
      endedBotWork([job], [{ ...running, status: "done" as const }], delivered, "maya", "mac")
        .interrupt,
    ).toEqual([]);
  });
});

describe("clearEndedBotWork", () => {
  const work = {
    remove: [{ kind: "queue-remove" as const, sessionId: "chat", id: "bot-1" }],
    interrupt: [{ id: "bot-2", sessionId: "chat", turnId: "turn" }],
    ask: [],
    resume: [],
    forget: [],
  };
  it("removes, then interrupts a turn the machine says is unfinished", async () => {
    const request = vi.fn(async (_operation: unknown) => ({ status: "ok" }));
    await clearEndedBotWork(work, request);
    expect(request.mock.calls.map(([op]) => op)).toEqual([
      work.remove[0],
      { kind: "queue-completion", sessionId: "chat", id: "bot-2" },
      { kind: "interrupt", sessionId: "chat", turnId: "turn" },
    ]);
  });
  it("remembers the queue a changed note paused and resumes it once", async () => {
    const request = vi.fn(async (_operation: unknown) => ({ status: "ok" }));
    const noteChanged = new Map<string, string>();
    const interrupt = [{ ...work.interrupt[0]!, noteChanged: "job" }];
    await clearEndedBotWork({ ...work, remove: [], interrupt }, request, noteChanged);
    expect([...noteChanged]).toEqual([["chat", "job"]]);
    request.mockClear();
    await clearEndedBotWork(
      { remove: [], interrupt: [], ask: [], resume: ["chat"], forget: [] },
      request,
      noteChanged,
    );
    expect(request.mock.calls.map(([op]) => op)).toEqual([
      { kind: "queue-pause", sessionId: "chat", paused: false },
    ]);
    expect(noteChanged.size).toBe(0);
  });
  it("ends an approval another window handed over only when it is the bot's old note", async () => {
    const instruction = (note: string) =>
      "From @reviewer, at the host’s request.\nWork only.\n" + note + "\nDo not merge.";
    const ask = [{ sessionId: "chat", turnId: "turn", goal: "New note", noteChanged: "job" }];
    const none = { remove: [], interrupt: [], ask, resume: [], forget: [] };
    const run = async (text: string, turnId = "turn") => {
      const request = vi.fn(async (_operation: unknown) => ({
        status: "ok",
        conversation: { items: [{ kind: "user", turnId, text }] },
      }));
      const noteChanged = new Map<string, string>();
      await clearEndedBotWork(none, request, noteChanged);
      return [request.mock.calls.map(([op]) => (op as { kind: string }).kind), noteChanged.size];
    };
    expect(await run(instruction("Old note"))).toEqual([["read", "interrupt"], 1]);
    expect(await run(instruction("Old note"), "pending:1")).toEqual([["read", "interrupt"], 1]);
    expect(await run(instruction("New note"))).toEqual([["read"], 0]);
    expect(await run("The host's own message")).toEqual([["read"], 0]);
  });
  it("leaves the running turn when the bot's has already finished", async () => {
    const request = vi.fn(async () => ({ status: "ok", queuedCompletion: { status: "done" } }));
    await clearEndedBotWork({ ...work, remove: [] }, request);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

it("says a bot is held while its instruction waits in a paused queue", () => {
  const working = { ...job, status: "working" as const };
  expect(heldByQueue(working, { ...chat, queuePaused: true })).toBe(true);
  expect(heldByQueue(working, chat)).toBe(false);
  expect(heldByQueue(working, { queue: [queued("mine")], queuePaused: true })).toBe(false);
});
