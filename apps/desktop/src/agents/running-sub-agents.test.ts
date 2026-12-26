import { expect, it } from "vitest";
import { SUB_AGENT_STEPS, type AgentItem } from "@concors/protocol";
import {
  knownSubAgentRows,
  pinnedSubAgents,
  rowsShownPinned,
  runningSubAgents,
  stepCount,
  subAgentLabel,
  withEarlierSteps,
} from "./running-sub-agents";

function row(id: string, overrides: Partial<AgentItem> = {}): AgentItem {
  return {
    id,
    sessionId: "00000000-0000-4000-8000-000000000001",
    position: 1,
    revision: 0,
    turnId: "turn",
    kind: "tool",
    title: "Sub-agents",
    text: `Task ${id}`,
    detail: "",
    status: "running",
    createdAt: "2026-11-03T00:00:00.000Z",
    presentation: {
      type: "sub_agent",
      children: [{ id: `child-${id}`, status: "running", message: null }],
    },
    ...overrides,
  };
}
const working = { status: "working", turnId: "turn", backgroundAgents: 0 } as const;
const idle = { status: "done", turnId: null, backgroundAgents: 0 } as const;
const keys = (rows: AgentItem[], chat: Parameters<typeof runningSubAgents>[1]) =>
  runningSubAgents(rows, chat).map((agent) => agent.key);

it("pins a sub-agent while its turn runs, and not once that turn is over", () => {
  expect(keys([row("a")], working)).toEqual(["child-a"]);
  expect(keys([row("a")], idle)).toEqual([]);
  expect(keys([row("a", { turnId: "earlier" })], working)).toEqual([]);
});

it("pins one sent to the background until it finishes, whatever the turn does", () => {
  const background = (status: AgentItem["status"], turnId = "earlier") =>
    row("a", {
      status,
      turnId,
      presentation: {
        type: "sub_agent",
        background: true,
        children: [
          { id: "child-a", status: status === "running" ? "running" : status, message: null },
        ],
      },
    });
  expect(keys([background("running")], { ...idle, backgroundAgents: 1 })).toEqual(["child-a"]);
  expect(keys([background("running")], { ...working, backgroundAgents: 1 })).toEqual(["child-a"]);
  expect(keys([background("completed")], { ...idle, backgroundAgents: 1 })).toEqual([]);
  // A restart or failed CLI zeroes the count: a row left marked running must not stay pinned.
  expect(keys([background("running")], idle)).toEqual([]);
});

it("does not pin a failed or interrupted call whose child never reported an end", () => {
  expect(keys([row("a", { status: "failed" })], working)).toEqual([]);
  expect(keys([row("a", { status: "interrupted" })], working)).toEqual([]);
});

it("pins a call with no conversation yet by the call itself", () => {
  const [agent] = runningSubAgents(
    [row("a", { presentation: { type: "sub_agent", children: [] } })],
    working,
  );
  expect(agent).toMatchObject({ key: "a", task: "Task a" });
  expect(agent?.childId).toBeUndefined();
});

it("gives each of several children its own pin and steps", () => {
  const step = (childId: string) => ({
    id: childId,
    title: "Read",
    text: childId,
    status: "running" as const,
    childId,
  });
  const agents = runningSubAgents(
    [
      row("a", {
        presentation: {
          type: "sub_agent",
          children: [
            { id: "one", status: "running", message: null },
            { id: "two", status: "completed", message: "Done" },
            { id: "three", status: "pendingInit", message: null },
          ],
          activity: [step("one"), step("two"), step("three")],
        },
      }),
    ],
    working,
  );
  expect(agents.map((agent) => [agent.key, agent.index])).toEqual([
    ["one", 0],
    ["three", 2],
  ]);
  expect(agents[0]?.steps.map((entry) => entry.childId)).toEqual(["one"]);
});

it("lets Codex's later call speak for a child, keeping the task from the one that started it", () => {
  const spawn = row("spawn", {
    status: "completed",
    position: 1,
    text: "Check coverage",
    presentation: {
      type: "sub_agent",
      children: [{ id: "child", status: "pendingInit", message: null }],
    },
  });
  const wait = (status: string) =>
    row("wait", {
      position: 2,
      text: "wait",
      presentation: { type: "sub_agent", children: [{ id: "child", status, message: null }] },
    });
  expect(runningSubAgents([spawn], working)[0]?.task).toBe("Check coverage");
  const waiting = runningSubAgents([spawn, wait("running")], working);
  expect(waiting.map((agent) => [agent.key, agent.task])).toEqual([["child", "Check coverage"]]);
  expect(waiting[0]?.item.id).toBe("wait");
  expect(keys([spawn, wait("completed")], working)).toEqual([]);
});

it("ignores progress notes about a child, which carry an event name as their status", () => {
  const note = row("note", {
    title: "Sub-agent activity",
    position: 2,
    presentation: {
      type: "sub_agent",
      children: [{ id: "child-a", status: "message", message: "Reading" }],
    },
  });
  expect(keys([row("a"), note], working)).toEqual(["child-a"]);
});

it("merges tracked rows over the window's copies, in the order they started", () => {
  const window = [
    row("late", { position: 90, status: "completed" }),
    row("note", { position: 91, kind: "assistant", presentation: undefined }),
  ];
  const tracked = [row("early", { position: 2 }), row("late", { position: 90 })];
  const rows = knownSubAgentRows(window, tracked);
  expect(rows.map((entry) => [entry.id, entry.status])).toEqual([
    ["early", "running"],
    ["late", "running"],
  ]);
});

it("says when a row's steps have started dropping", () => {
  expect(stepCount([])).toBeNull();
  expect(stepCount([1])).toBe("1 step");
  expect(stepCount([1, 2])).toBe("2 steps");
  expect(stepCount(Array.from({ length: SUB_AGENT_STEPS }))).toBe(`${SUB_AGENT_STEPS}+ steps`);
});

it("names a sub-agent by its kind only when the kind says something", () => {
  // Each CLI's catch-all kind would head nearly every row alike.
  expect(subAgentLabel("general-purpose")).toBe("Sub-agent");
  expect(subAgentLabel("general")).toBe("Sub-agent");
  expect(subAgentLabel("default")).toBe("Sub-agent");
  expect(subAgentLabel(undefined)).toBe("Sub-agent");
  expect(subAgentLabel("  ")).toBe("Sub-agent");
  expect(subAgentLabel("Explore")).toBe("Explore");
  expect(subAgentLabel("code-reviewer")).toBe("code-reviewer");
  expect(subAgentLabel("general-purpose", 1)).toBe("Sub-agent 2");
  expect(subAgentLabel("explorer", 0)).toBe("explorer 1");
});

it("keeps the latest batch's finished sub-agents pinned, quietly, until a newer batch starts", () => {
  const pinned = (rows: AgentItem[], chat: Parameters<typeof pinnedSubAgents>[1]) =>
    pinnedSubAgents(rows, chat).map((agent) => `${agent.key}:${agent.finished ?? "running"}`);
  const done = (id: string, turnId: string, status = "completed") =>
    row(id, {
      turnId,
      status: "completed",
      presentation: {
        type: "sub_agent",
        children: [{ id: `child-${id}`, status, message: null }],
      },
    });
  // While the turn runs, they are pinned as working.
  expect(pinned([row("a"), row("b")], working)).toEqual(["child-a:running", "child-b:running"]);
  // Once it is over they stay, finished; one that failed says so.
  expect(pinned([done("a", "turn"), done("b", "turn", "errored")], idle)).toEqual([
    "child-a:done",
    "child-b:failed",
  ]);
  // A later turn that started sub-agents takes over: the older finished ones go.
  expect(
    pinned([done("a", "turn"), row("c", { turnId: "next" })], { ...working, turnId: "next" }),
  ).toEqual(["child-c:running"]);
  // A later turn without sub-agents leaves them be.
  expect(pinned([done("a", "turn")], { ...working, turnId: "next" })).toEqual(["child-a:done"]);
  // Only the working ones count as running.
  expect(runningSubAgents([done("a", "turn")], idle)).toEqual([]);
});

it("keeps a working sub-agent's row out of the timeline, and returns it when it ends", () => {
  const held = (rows: AgentItem[], chat: Parameters<typeof runningSubAgents>[1]) =>
    rowsShownPinned(rows, runningSubAgents(rows, chat));
  // The rows left out of the timeline altogether.
  const shown = (rows: AgentItem[], chat: Parameters<typeof runningSubAgents>[1]) =>
    [...held(rows, chat)].flatMap(([id, ended]) => (ended.length ? [] : [id]));
  expect(shown([row("a"), row("b")], working)).toEqual(["a", "b"]);
  expect(shown([row("a", { status: "completed" }), row("b")], idle)).toEqual([]);
  // One of a call's two still works: the row shows the one that ended, and not the other again.
  const pair = row("a", {
    presentation: {
      type: "sub_agent",
      children: [
        { id: "one", status: "completed", message: "Done" },
        { id: "two", status: "running", message: null },
      ],
    },
  });
  expect([...held([pair], working)]).toEqual([["a", ["one"]]]);
  // The same when the first one failed.
  const failedFirst = row("a", {
    presentation: {
      type: "sub_agent",
      children: [
        { id: "one", status: "failed", message: "No access" },
        { id: "two", status: "running", message: null },
      ],
    },
  });
  expect([...held([failedFirst], working)]).toEqual([["a", ["one"]]]);
  // Once both have ended the row is whole again.
  expect([...held([pair], idle)]).toEqual([]);
  // Codex's spawn and its later wait name the same child: neither is a second row.
  const spawn = row("spawn", { status: "completed" });
  const wait = row("wait", {
    presentation: {
      type: "sub_agent",
      children: [{ id: "child-spawn", status: "running", message: null }],
    },
  });
  expect(shown([spawn, wait], working)).toEqual(["spawn", "wait"]);
  // A wait on two, then on the one still working: the first wait would show that one again.
  const both = row("both", {
    presentation: {
      type: "sub_agent",
      children: [
        { id: "one", status: "completed", message: "Done" },
        { id: "two", status: "running", message: null },
      ],
    },
  });
  const last = row("last", {
    presentation: {
      type: "sub_agent",
      children: [{ id: "two", status: "running", message: null }],
    },
  });
  expect([...held([both, last], working)]).toEqual([
    ["both", ["one"]],
    ["last", []],
  ]);
  // The ended one shows in its latest call only, not in the spawn before it as well.
  expect([...held([{ ...both, id: "spawn" }, both], working)]).toEqual([
    ["spawn", []],
    ["both", ["one"]],
  ]);
  // Codex spawns each on its own, then waits on both: the one that ended shows in the later call.
  const own = row("own", {
    status: "completed",
    presentation: {
      type: "sub_agent",
      children: [{ id: "one", status: "completed", message: "Done" }],
    },
  });
  expect([...held([own, both], working)]).toEqual([
    ["own", []],
    ["both", ["one"]],
  ]);
  // A spawn that never heard its sub-agent ended leaves the report to the wait.
  const stale = row("stale", {
    status: "completed",
    presentation: {
      type: "sub_agent",
      children: [{ id: "one", status: "running", message: null }],
    },
  });
  expect([...held([stale, both], working)]).toEqual([
    ["stale", []],
    ["both", ["one"]],
  ]);
  // An earlier turn's wait keeps its reports in the timeline when a later turn reuses its child.
  expect(shown([{ ...both, turnId: "earlier" }, last], working)).toEqual(["last"]);
  // Other rows, and sub-agents of an earlier turn, stay where they are.
  expect(shown([row("old", { turnId: "earlier" }), row("b")], working)).toEqual(["b"]);
});

it("shows each ended sub-agent's report once across the calls of its turn", () => {
  const call = (id: string, children: [string, string, string | null][]) =>
    row(id, {
      status: "completed",
      presentation: {
        type: "sub_agent",
        children: children.map(([child, status, message]) => ({ id: child, status, message })),
      },
    });
  const done = (id: string): [string, string, string] => [id, "completed", `${id} approved`];
  const held = (rows: AgentItem[]) => [...rowsShownPinned(rows, runningSubAgents(rows, idle))];
  // Spawn then wait, both told how it ended: the wait keeps the reports, for one child or two.
  expect(held([call("spawn", [done("one")]), call("wait", [done("one")])])).toEqual([
    ["spawn", []],
  ]);
  expect(
    held([call("spawn", [done("one"), done("two")]), call("wait", [done("one"), done("two")])]),
  ).toEqual([["spawn", []]]);
  // A spawn that still says "running" after the turn does not show beside the wait that heard.
  expect(
    held([
      call("spawn", [
        ["one", "running", null],
        ["two", "running", null],
      ]),
      call("wait", [done("one"), done("two")]),
    ]),
  ).toEqual([["spawn", []]]);
  // Overlapping waits: the second child's report is in the later wait only.
  expect(held([call("first", [done("one"), done("two")]), call("second", [done("two")])])).toEqual([
    ["first", ["one"]],
  ]);
  // A later call that knows less leaves the report where it is.
  expect(held([call("spawn", [done("one")]), call("wait", [["one", "completed", null]])])).toEqual([
    ["wait", []],
  ]);
  // Calls of different turns each keep their own.
  expect(
    held([{ ...call("then", [done("one")]), turnId: "earlier" }, call("now", [done("one")])]),
  ).toEqual([]);
});

it("lists the steps a sub-agent took under an earlier call on the later calls about it", () => {
  const step = (id: string, childId?: string) => ({
    id,
    title: "Read",
    text: id,
    status: "completed" as const,
    ...(childId ? { childId } : {}),
  });
  const call = (id: string, children: string[], activity: ReturnType<typeof step>[]) =>
    row(id, {
      presentation: {
        type: "sub_agent",
        children: children.map((child) => ({ id: child, status: "running", message: null })),
        activity,
      },
    });
  const steps = (rows: AgentItem[]) =>
    withEarlierSteps(rows).map((item) =>
      (item.presentation?.activity ?? []).map(({ id, childId }) => [id, childId]),
    );
  // Spawn then wait: the wait lists the spawn's steps first, each under the sub-agent that took it.
  expect(
    steps([
      call("spawn", ["one", "two"], [step("a", "one"), step("b", "two")]),
      call("wait", ["one", "two"], [step("c", "one")]),
    ])[1],
  ).toEqual([
    ["a", "one"],
    ["b", "two"],
    ["c", "one"],
  ]);
  // A spawn of one sub-agent need not name it; a wait on only some takes only theirs.
  expect(
    steps([
      call("first", ["one"], [step("a")]),
      call("second", ["two"], [step("b")]),
      call("wait", ["one", "three"], [step("c", "three")]),
    ])[2],
  ).toEqual([
    ["a", "one"],
    ["c", "three"],
  ]);
  // A step both calls report shows once, as the later call has it; a third call gets all of them.
  expect(
    steps([
      call("spawn", ["one"], [step("a", "one")]),
      call("wait", ["one"], [step("a", "one"), step("b", "one")]),
      call("again", ["one"], []),
    ]).map((list) => list.map(([id]) => id)),
  ).toEqual([["a"], ["a", "b"], ["a", "b"]]);
  // Another turn's steps are not this one's, and rows with nothing to add are left as they are.
  const rows = [
    { ...call("then", ["one"], [step("a", "one")]), turnId: "earlier" },
    call("now", ["one"], [step("b", "one")]),
    row("plain"),
  ];
  expect(withEarlierSteps(rows)).toEqual(rows);
  expect(withEarlierSteps(rows)[1]).toBe(rows[1]);
  // Steps keep the order they were taken in, whichever sub-agent took them.
  expect(
    steps([
      call("spawn", ["one", "two"], [step("a", "two"), step("b", "one")]),
      call("wait", ["one", "two"], []),
    ])[1],
  ).toEqual([
    ["a", "two"],
    ["b", "one"],
  ]);
  // No more than a row may hold, the newest kept.
  const many = Array.from({ length: SUB_AGENT_STEPS }, (_, index) => step(`s${index}`, "one"));
  expect(
    steps([call("spawn", ["one"], [step("a", "one")]), call("wait", ["one"], many)])[1],
  ).toHaveLength(SUB_AGENT_STEPS);
});
