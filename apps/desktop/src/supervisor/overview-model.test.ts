import { describe, expect, it } from "vitest";
import type {
  AgentInfo,
  AgentPending,
  SupervisorBrief,
  SupervisorDelivery,
} from "@concors/protocol";
import {
  canSeeChat,
  changedFiles,
  chatOwner,
  inStage,
  needsKind,
  needsSentence,
  nextStage,
  savedOverviewView,
  savedSupervisorOpen,
  stageCounts,
  supervisorShown,
  overviewNarrow,
  OVERVIEW_NARROW_WIDTH,
  DONE_LIMIT,
  DONE_SHOWN,
  doneInView,
  earlierFold,
  needsYou,
  overviewRows,
  reviewTitle,
  unseenDone,
  workspaceAgents,
  type OverviewRow,
} from "./overview-model";
import { markFailureSeen } from "@/agents/seen-updates";

let next = 0;
const id = () => `00000000-0000-4000-8000-${String(++next).padStart(12, "0")}`;
const agent = (name: string, patch: Partial<AgentInfo> = {}) =>
  ({
    id: id(),
    projectId: "00000000-0000-4000-8000-0000000000aa",
    name,
    provider: "codex",
    status: "idle",
    pending: [],
    attention: null,
    error: null,
    turnId: null,
    updatedAt: "2026-11-18T10:00:00.000Z",
    ...patch,
  }) as AgentInfo;
const delivered = (target: AgentInfo, text: string, status: SupervisorDelivery["status"]) =>
  ({
    id: id(),
    supervisorId: id(),
    sessionId: target.id,
    projectId: target.projectId,
    text,
    status,
    createdAt: "2026-11-18T09:00:00.000Z",
    updatedAt: "2026-11-18T09:00:00.000Z",
  }) satisfies SupervisorDelivery;
const brief = (target: AgentInfo, reply: string, prompt = ""): [string, SupervisorBrief] => [
  target.id,
  { sessionId: target.id, turnId: target.turnId, prompt, reply },
];
const approval = {
  id: id(),
  turnId: "turn-1",
  kind: "approval",
  title: "Allow command execution?",
  summary: "pnpm test",
  detail: "{}",
  decisions: ["accept", "decline"],
  questions: [],
} satisfies AgentPending;

it("lists each session once, under what it needs, with what it needs said in full", () => {
  const qa = agent("Game QA", {
    status: "needs_input",
    turnId: "turn-1",
    pending: [approval],
    queue: [],
  });
  const hud = agent("HUD polish", {
    status: "working",
    turnId: "turn-2",
    queue: [
      {
        id: id(),
        text: "Check touch targets",
        attachments: [],
        queuedAt: "2026-11-18T10:00:00.000Z",
      },
    ],
  });
  const notes = agent("Release editor", { status: "done", turnId: "turn-3" });
  const idle = agent("Scratch");
  const rows = overviewRows(
    [qa, hud, notes, idle],
    [
      delivered(hud, "Check touch targets", "queued"),
      delivered(hud, "Review the HUD", "working"),
      delivered(notes, "Check the release notes\nThen summarize", "done"),
    ],
    new Set(),
    new Map([
      brief(qa, "On it: reading base.css, then running the tests."),
      brief(hud, "I compared both layouts. The left rail clips at 320 px."),
      brief(notes, "**TL;DR:** Two typos fixed, the date corrected."),
    ]),
  );
  expect(
    rows.map((row) => [row.agent.name, row.group, row.needs, row.update, row.task, row.queued]),
  ).toEqual([
    [
      "Game QA",
      "Needs you",
      { action: "Approve", text: "pnpm test", code: true },
      "On it: reading base.css, then running the tests.",
      "",
      0,
    ],
    [
      "HUD polish",
      "Working",
      null,
      "I compared both layouts. The left rail clips at 320 px.",
      "Review the HUD",
      1,
    ],
    [
      "Release editor",
      "Done",
      null,
      "Two typos fixed, the date corrected.",
      "Check the release notes",
      0,
    ],
  ]);
});

it("says what a failure was until it is seen, then lists it under Done", () => {
  const failed = agent("Build", { status: "failed", error: "Tests failed\nstack" });
  expect(overviewRows([failed], [])[0]).toMatchObject({
    group: "Needs you",
    needs: { action: "Failed", text: "Tests failed" },
  });
  const stopped = agent("Docs", { status: "interrupted" });
  expect(
    overviewRows([stopped], [delivered(stopped, "Write docs", "interrupted")])[0],
  ).toMatchObject({ group: "Done", task: "Write docs" });
});

describe("a paused queue with instructions waiting", () => {
  const waiting = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: id(),
      text: `Step ${i}`,
      attachments: [],
      queuedAt: "2026-11-18T10:00:00.000Z",
    }));
  const paused = (patch: Partial<AgentInfo> = {}) =>
    agent("Game QA", {
      status: "idle",
      turnId: "turn-1",
      queuePaused: true,
      queue: waiting(2),
      ...patch,
    });

  it("needs you, saying how many instructions wait, and counts on the Overview button", () => {
    const qa = paused();
    expect(overviewRows([qa], [delivered(qa, "Run QA", "done")])[0]).toMatchObject({
      group: "Needs you",
      needs: { action: "Queue paused", text: "2 instructions waiting" },
      queued: 2,
    });
    expect(needsYou(qa)).toBe(true);
  });

  it("needs you while the chat still works, rather than sitting under Working", () => {
    const qa = paused({ status: "working" });
    expect(overviewRows([qa], [])[0]?.group).toBe("Needs you");
  });

  it("shows an open request instead, in one row", () => {
    const qa = paused({ status: "needs_input", pending: [approval] });
    const rows = overviewRows([qa], []);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      group: "Needs you",
      needs: { action: "Approve", text: "pnpm test" },
    });
    expect(needsYou(qa)).toBe(true);
  });

  it("names the paused queue once its chat's failure is seen", () => {
    const qa = paused({
      status: "failed",
      error: "Provider exited",
      updatedAt: "2026-11-18T11:00:00.000Z",
    });
    expect(overviewRows([qa], [])[0]?.needs?.action).toBe("Failed");
    markFailureSeen(qa);
    expect(overviewRows([qa], [])[0]).toMatchObject({
      group: "Needs you",
      needs: { action: "Queue paused", text: "2 instructions waiting" },
    });
  });

  it.each([
    ["resumed", { queuePaused: false }, "Working"],
    ["emptied", { queue: [] }, "Done"],
    ["resumed while working", { queuePaused: false, status: "working" as const }, "Working"],
  ])("goes back where it belongs once %s", (_, patch, group) => {
    const qa = paused(patch);
    expect(overviewRows([qa], [delivered(qa, "Run QA", "done")])[0]?.group).toBe(group);
    expect(needsYou(qa)).toBe(false);
  });

  it("leaves the Supervisor itself out of the count", () => {
    expect(needsYou(paused({ supervisor: true } as Partial<AgentInfo>))).toBe(false);
  });
});

it("lists open sessions that replied, with the prompt of a session nobody delegated", () => {
  const open = agent("Docs", { status: "done", turnId: "turn-9" });
  const fresh = agent("Empty", { turnId: null });
  const hidden = agent("Closed", { status: "done", turnId: "turn-3" });
  const working = agent("Builder", { status: "working", turnId: "turn-4" });
  const rows = overviewRows(
    [open, fresh, hidden, working],
    [],
    new Set([open.id, fresh.id, working.id]),
    new Map([
      brief(open, "## Summary\n- Rewrote the **README** intro"),
      brief(working, "", "Port the build to Vite\nwith details"),
    ]),
  );
  expect(rows.map((row) => [row.agent.name, row.group, row.task, row.update])).toEqual([
    ["Docs", "Done", "", "Rewrote the README intro"],
    ["Builder", "Working", "Port the build to Vite", ""],
  ]);
  // A brief of an earlier turn says nothing about the current one.
  const stale = new Map([
    [open.id, { sessionId: open.id, turnId: "turn-8", prompt: "", reply: "Old" }],
  ]);
  expect(overviewRows([open], [], new Set([open.id]), stale)[0]?.update).toBe("");
});

it("keeps only the most recent finished sessions, and every one not yet opened", () => {
  const finished = Array.from({ length: DONE_LIMIT + 3 }, (_, index) =>
    agent(`Agent ${index}`, {
      updatedAt: `2026-11-18T10:${String(index).padStart(2, "0")}:00.000Z`,
    }),
  );
  const rows = overviewRows(
    finished,
    finished.map((item) => delivered(item, "Task", "done")),
  );
  expect(rows).toHaveLength(DONE_LIMIT);
  expect(rows[0]?.agent.name).toBe(`Agent ${DONE_LIMIT + 2}`);
  const unread = agent("Unread", {
    status: "done",
    updatedAt: "2026-11-01T10:00:00.000Z",
    attention: { id: "a", kind: "done", seen: false, createdAt: "2026-11-01T10:00:00.000Z" },
  });
  const withUnread = overviewRows(
    [...finished, unread],
    finished.map((item) => delivered(item, "Task", "done")),
  );
  expect(withUnread).toHaveLength(DONE_LIMIT + 1);
  expect(withUnread.at(-1)?.agent.name).toBe("Unread");
});

describe("Done in view", () => {
  // Nine finishes, newest first as overviewRows orders them; two of the older ones never opened.
  const unseen = (at: string) => ({
    status: "done" as const,
    attention: { id: id(), kind: "done" as const, seen: false, createdAt: at },
  });
  const finished = Array.from({ length: 9 }, (_, index) => {
    const at = `2026-11-18T10:${String(index).padStart(2, "0")}:00.000Z`;
    return agent(`Agent ${index}`, { updatedAt: at, ...(index < 2 ? unseen(at) : {}) });
  });
  const rows = overviewRows(
    finished,
    finished.map((item) => delivered(item, "Task", "done")),
  );
  const names = (list: readonly { agent: AgentInfo }[]) => list.map((row) => row.agent.name);

  it("shows the five most recent, in order, and every finish not yet opened", () => {
    expect(rows.every((row) => row.group === "Done")).toBe(true);
    const { shown, hidden } = doneInView(rows, false);
    expect(DONE_SHOWN).toBe(5);
    expect(names(shown)).toEqual([
      "Agent 8",
      "Agent 7",
      "Agent 6",
      "Agent 5",
      "Agent 4",
      "Agent 1",
      "Agent 0",
    ]);
    expect(shown.filter(unseenDone).map((row) => row.agent.name)).toEqual(["Agent 1", "Agent 0"]);
    expect(hidden).toBe(2);
  });

  it("shows every row once expanded, and folds back to the same rows", () => {
    expect(doneInView(rows, true)).toEqual({ shown: rows, hidden: 0 });
    expect(names(doneInView(rows, false).shown)).toHaveLength(7);
  });

  it("hides nothing when there are five or fewer", () => {
    expect(doneInView(rows.slice(0, 5), false)).toEqual({ shown: rows.slice(0, 5), hidden: 0 });
    expect(doneInView([], false)).toEqual({ shown: [], hidden: 0 });
  });
});

it("names a file approval by its verb and the file inside the workspace, a command as code", () => {
  const edit = agent("Footer", {
    status: "needs_input",
    directory: "/work/shop",
    pending: [
      { ...approval, summary: '{"file_path":"/work/shop/src/index.html"}\nEdit\nFolder: /work' },
    ],
  });
  const run = agent("Tests", {
    status: "needs_input",
    directory: "/work/shop",
    pending: [approval],
  });
  expect(overviewRows([edit, run], []).map((row) => row.needs)).toEqual([
    // The tool and its file apart, with no separator: the row writes the path from its folder.
    { action: "Approve", verb: "Edit", text: "/work/shop/src/index.html", path: true },
    { action: "Approve", text: "pnpm test", code: true },
  ]);
  const fetch = agent("Docs", {
    status: "needs_input",
    pending: [{ ...approval, summary: '{"url":"https://example.com"}\nWebFetch' }],
  });
  expect(overviewRows([fetch], [])[0]?.needs).toEqual({
    action: "Approve",
    verb: "WebFetch",
    text: "https://example.com",
  });
});

it("titles an approval's review card by the short form of what it asks", () => {
  const roots = ["/work/shop"];
  const title = (patch: Partial<AgentPending>) =>
    reviewTitle(
      overviewRows(
        [agent("Chat", { status: "needs_input", pending: [{ ...approval, ...patch }] })],
        [],
      )[0]!,
      roots,
    );
  // A file by its name alone, a command as it would run: never "Approve:" or a full path.
  expect(title({ summary: '{"file_path":"/work/shop/CHECKLIST.md"}\nWrite' })).toBe(
    "Write CHECKLIST.md",
  );
  expect(title({})).toBe("Run pnpm test");
  expect(title({ summary: "cat /work/shop/README.md" })).toBe("Run cat shop/README.md");
  // The request's own words when it has them, but not a tool's name standing in for them.
  expect(title({ detail: JSON.stringify({ reason: "Verify the release" }) })).toBe(
    "Verify the release",
  );
  // Anything else keeps the row's own title.
  const question = agent("Ask", {
    status: "needs_input",
    pending: [{ ...approval, kind: "questions", questions: [] }],
  });
  expect(reviewTitle(overviewRows([question], [])[0]!, roots)).toBeNull();
});

it("says what the current turn was asked, not an instruction from an earlier one", () => {
  const docs = agent("Docs", { status: "done", turnId: "turn-2" });
  const sent = [delivered(docs, "Write the changelog", "done")];
  expect(overviewRows([docs], sent)[0]?.task).toBe("Write the changelog");
  expect(
    overviewRows(
      [docs],
      sent,
      new Set(),
      new Map([brief(docs, "Done.", "Fix the typo in README")]),
    )[0]?.task,
  ).toBe("Fix the typo in README");
});

it("counts only sessions in the machine's workspaces", () => {
  const mine = agent("Mine");
  const stray = agent("Stray", { projectId: "00000000-0000-4000-8000-0000000000bb" });
  const workspace = {
    projects: [{ id: mine.projectId }],
    closedProjects: [],
  } as unknown as Parameters<typeof workspaceAgents>[1];
  expect(workspaceAgents([mine, stray], workspace)).toEqual([mine]);
  expect(workspaceAgents([mine], null)).toEqual([]);
});

it("folds seen finishes from before the last day under Earlier, never news or work", () => {
  const now = Date.parse("2026-11-20T12:00:00.000Z");
  const today = agent("Today", { turnId: "t1", updatedAt: "2026-11-20T09:00:00.000Z" });
  const old = agent("Old", { turnId: "t2", updatedAt: "2026-11-03T09:00:00.000Z" });
  const unread = agent("Unread", {
    status: "done",
    turnId: "t3",
    updatedAt: "2026-11-03T09:00:00.000Z",
    attention: { id: "a", kind: "done", seen: false, createdAt: "2026-11-03T09:00:00.000Z" },
  });
  const blocked = agent("Blocked", {
    status: "needs_input",
    turnId: "t4",
    pending: [approval],
    updatedAt: "2026-11-03T09:00:00.000Z",
  });
  const rows = overviewRows(
    [today, old, unread, blocked],
    [],
    new Set([today.id, old.id, unread.id, blocked.id]),
    null,
    now,
  );
  expect(rows.map((row) => [row.agent.name, row.group, row.earlier])).toEqual([
    ["Today", "Done", false],
    ["Old", "Done", true],
    ["Unread", "Done", false],
    ["Blocked", "Needs you", false],
  ]);
});

describe("Earlier fold", () => {
  const now = Date.parse("2026-11-20T12:00:00.000Z");
  const finish = (name: string, updatedAt: string) => agent(name, { turnId: name, updatedAt });
  const rows = (agents: AgentInfo[]) =>
    overviewRows(agents, [], new Set(agents.map((item) => item.id)), null, now);
  const names = (list: readonly OverviewRow[]) => list.map((row) => row.agent.name);
  // Seven seen finishes, all from past days.
  const old = Array.from({ length: 7 }, (_, index) =>
    finish(`Old ${index}`, `2026-11-1${index}T09:00:00.000Z`),
  );

  it("lists past days' finishes directly when none is from today", () => {
    const done = rows(old);
    expect(done.every((row) => row.group === "Done" && row.earlier)).toBe(true);
    const { listed, earlier } = earlierFold(done);
    expect(earlier).toEqual([]);
    expect(names(listed)).toEqual(["Old 6", "Old 5", "Old 4", "Old 3", "Old 2", "Old 1", "Old 0"]);
    // The five most recent, the rest behind "Show all".
    expect(doneInView(listed, false)).toMatchObject({ hidden: 2 });
    expect(names(doneInView(listed, false).shown)).toEqual(names(listed.slice(0, 5)));
  });

  it("keeps them under Earlier beside a finish from today", () => {
    const today = finish("Today", "2026-11-20T09:00:00.000Z");
    const { listed, earlier } = earlierFold(rows([today, ...old]));
    expect(names(listed)).toEqual(["Today"]);
    expect(earlier).toHaveLength(7);
  });

  it("lists nothing when the group is empty", () => {
    expect(earlierFold([])).toEqual({ listed: [], earlier: [] });
  });
});

describe("closed chats", () => {
  it("leaves out closed finishes and work in progress unless they need you or Supervisor sent them work", () => {
    // Each finish is one nobody has opened, which would otherwise keep its dot.
    const fresh = () => ({
      status: "done" as const,
      attention: {
        id: id(),
        kind: "done" as const,
        seen: false,
        createdAt: "2026-11-18T10:00:00.000Z",
      },
    });
    const finished = agent("Closed finish", { ...fresh(), turnId: "turn-1" });
    const working = agent("Closed and working", { status: "working", turnId: "turn-2" });
    const blocked = agent("Closed approval", {
      status: "needs_input",
      turnId: "turn-3",
      pending: [approval],
    });
    const sent = agent("Closed but sent work", { ...fresh(), turnId: "turn-4" });
    const open = agent("Open finish", { ...fresh(), turnId: "turn-5" });
    const all = [finished, working, blocked, sent, open];
    const closed = new Set([finished.id, working.id, blocked.id, sent.id]);
    const rows = overviewRows(
      all,
      [delivered(sent, "Fix the build", "done")],
      new Set([open.id]),
      null,
      Date.now(),
      closed,
    );
    const groups = Object.fromEntries(rows.map((row) => [row.agent.name, row.group]));
    expect(groups).toEqual({
      "Closed approval": "Needs you",
      "Closed but sent work": "Done",
      "Open finish": "Done",
    });
    // What the Overview button counts and dots is what the groups list.
    expect(rows.filter((row) => row.group === "Needs you")).toHaveLength(1);
    expect(rows.filter(unseenDone).map((row) => row.agent.name)).toEqual([
      "Closed but sent work",
      "Open finish",
    ]);
    // Open, the same finish is back.
    expect(overviewRows(all, [], new Set(), null, Date.now(), new Set())).toHaveLength(all.length);
  });

  it("counts Done's latest five among what is left once closed chats are out", () => {
    const finishes = Array.from({ length: 8 }, (_, index) =>
      agent(`Agent ${index}`, {
        turnId: `turn-${index}`,
        updatedAt: new Date(Date.UTC(2026, 10, 18, 10, index)).toISOString(),
      }),
    );
    const closed = new Set(finishes.slice(5).map((row) => row.id));
    const rows = overviewRows(
      finishes,
      [],
      new Set(finishes.map((row) => row.id)),
      null,
      Date.parse("2026-11-18T11:00:00.000Z"),
      closed,
    );
    expect(doneInView(rows, false)).toMatchObject({ hidden: 0 });
    expect(rows.map((row) => row.agent.name)).toEqual([
      "Agent 4",
      "Agent 3",
      "Agent 2",
      "Agent 1",
      "Agent 0",
    ]);
  });
});

describe("Ready for review", () => {
  const changed = (files: number) => ({ changes: { files } }) as Partial<AgentInfo>;
  it("holds a finished session that left files changed, apart from Done", () => {
    const pricing = agent("Pricing page fix", { status: "done", turnId: "t1", ...changed(4) });
    const notes = agent("Release notes", { status: "done", turnId: "t2" });
    const rows = overviewRows([pricing, notes], [], new Set([pricing.id, notes.id]));
    expect(rows.map((row) => [row.agent.name, row.group])).toEqual([
      ["Pricing page fix", "Ready for review"],
      ["Release notes", "Done"],
    ]);
  });

  it("keeps a working or waiting session where it is, whatever it has changed", () => {
    const working = agent("Signup bug", { status: "working", turnId: "t1", ...changed(2) });
    const asking = agent("QA", { status: "needs_input", pending: [approval], ...changed(1) });
    const rows = overviewRows([working, asking], [], new Set([working.id, asking.id]));
    expect(rows.map((row) => row.group).sort()).toEqual(["Needs you", "Working"]);
  });

  it("is empty on a daemon that does not report changes, or with nothing changed", () => {
    const old = agent("Old daemon", { status: "done", turnId: "t1" });
    const clean = agent("Committed", { status: "done", turnId: "t2", ...changed(0) });
    expect(changedFiles(old)).toBe(0);
    expect(changedFiles(clean)).toBe(0);
    expect(
      changedFiles(agent("Odd", { changes: { files: "3" } } as unknown as Partial<AgentInfo>)),
    ).toBe(0);
    const rows = overviewRows([old, clean], [], new Set([old.id, clean.id]));
    expect(rows.every((row) => row.group === "Done")).toBe(true);
  });

  it("never folds under Earlier, however old", () => {
    const stale = agent("Stale edits", {
      status: "idle",
      turnId: "t1",
      updatedAt: "2026-11-01T10:00:00.000Z",
      ...changed(3),
    });
    const [row] = overviewRows([stale], [], new Set([stale.id]), null, Date.parse("2026-11-18"));
    expect(row).toMatchObject({ group: "Ready for review", earlier: false });
  });
});

it("shows provider wording when it is present and never substitutes the generic title", () => {
  const qa = agent("Game QA", {
    status: "needs_input",
    provider: "claude",
    pending: [
      {
        ...approval,
        detail: JSON.stringify({
          command: JSON.stringify({ command: "pnpm test", description: "Run the test suite" }),
        }),
      },
    ],
  });
  const codex = agent("Codex QA", {
    status: "needs_input",
    pending: [{ ...approval, detail: JSON.stringify({ reason: "Verify the release" }) }],
  });
  const open = agent("OpenCode QA", {
    status: "needs_input",
    provider: "opencode",
    pending: [
      { ...approval, summary: '["pnpm test"]\nbash', detail: JSON.stringify({ reason: "bash" }) },
    ],
  });
  expect(overviewRows([qa, codex, open], []).map((row) => row.needs)).toEqual([
    { action: "Approve", text: "pnpm test", code: true, description: "Run the test suite" },
    { action: "Approve", text: "pnpm test", code: true, description: "Verify the release" },
    { action: "Approve", text: "pnpm test", code: true },
  ]);
  const blank = agent("Blank", { status: "needs_input", pending: [{ ...approval, summary: "" }] });
  expect(overviewRows([blank], [])[0]?.needs).toBeNull();
});

describe("Overview page cards", () => {
  const question = {
    ...approval,
    id: id(),
    kind: "questions",
    title: "Question",
    summary: "",
    questions: [
      {
        id: "q1",
        header: "Headline",
        question: "Which headline should the launch post use?",
        options: [],
      },
    ],
  } as unknown as AgentPending;
  const rowOf = (target: AgentInfo) => overviewRows([target], [])[0]!;

  it("groups every session under the stage a person acts on", () => {
    const asking = agent("Changelog page", { status: "needs_input", pending: [approval] });
    const working = agent("QA Engineer", { status: "working", turnId: "t1" });
    const review = agent("Pricing page fix", {
      status: "done",
      turnId: "t2",
      changes: { files: 4, added: 1, removed: 1, updatedAt: "2026-11-18T10:00:00.000Z" },
    });
    const done = agent("Hiring notes", { status: "idle", turnId: "t3" });
    const rows = overviewRows(
      [asking, working, review, done],
      [],
      new Set([asking.id, working.id, review.id, done.id]),
    );
    expect(Object.fromEntries(rows.map((row) => [row.agent.name, row.group]))).toEqual({
      "Changelog page": "Needs you",
      "QA Engineer": "Working",
      "Pricing page fix": "Ready for review",
      "Hiring notes": "Done",
    });
    expect(stageCounts(rows)).toEqual([
      { group: "Needs you", count: 1 },
      { group: "Working", count: 1 },
      { group: "Ready for review", count: 1 },
      { group: "Done", count: 1 },
    ]);
  });

  it("says in plain words what a Needs you card wants, preferring the written explanation", () => {
    const run = rowOf(agent("Changelog page", { status: "needs_input", pending: [approval] }));
    expect(needsKind(run)).toBe("approval");
    expect(needsSentence(run, "Changelog page")).toBe("Changelog page wants to run a command.");
    expect(
      needsSentence(
        run,
        "Changelog page",
        "  It wants to build the site.\n It only writes dist/. ",
      ),
    ).toBe("It wants to build the site. It only writes dist/.");
    const described = rowOf(
      agent("Game QA", {
        status: "needs_input",
        pending: [{ ...approval, detail: JSON.stringify({ reason: "Verify the release" }) }],
      }),
    );
    expect(needsSentence(described, "Game QA")).toBe("Verify the release");
    const edit = rowOf(
      agent("Docs", {
        status: "needs_input",
        pending: [
          { ...approval, summary: '{"file_path":"/repo/docs/guide.md"}\nEdit\nFolder: /repo' },
        ],
      }),
    );
    expect(needsSentence(edit, "Docs")).toBe("Docs wants to edit guide.md.");
    const asks = rowOf(agent("Launch post", { status: "needs_input", pending: [question] }));
    expect(needsKind(asks)).toBe("question");
    expect(needsSentence(asks, "Launch post")).toBe("Which headline should the launch post use?");
    const queued = (text: string) => ({
      id: id(),
      text,
      attachments: [],
      queuedAt: "2026-11-18T10:00:00.000Z",
    });
    const paused = rowOf(
      agent("Growthooor", {
        status: "idle",
        queuePaused: true,
        queue: [queued("Then draft the signup email")],
      }),
    );
    expect(needsKind(paused)).toBe("paused");
    expect(needsSentence(paused, "Growthooor")).toBe(
      "Growthooor has one message waiting because its queue is paused.",
    );
    const two = rowOf(
      agent("Growthooor", { status: "idle", queuePaused: true, queue: [queued("a"), queued("b")] }),
    );
    expect(needsSentence(two, "Growthooor")).toBe(
      "Growthooor has 2 messages waiting because its queue is paused.",
    );
    const failed = rowOf(
      agent("Build", { status: "failed", error: "Command not found: pnpm\nmore" }),
    );
    expect(needsKind(failed)).toBe("failed");
    expect(needsSentence(failed, "Build")).toBe(
      "Build stopped with an error: Command not found: pnpm",
    );
    // Only Needs you says what it needs.
    expect(needsSentence({ ...run, group: "Done" }, "Changelog page")).toBeNull();
  });

  it("starts on the list, remembers the board, and folds Supervisor on the board until opened", () => {
    expect(savedOverviewView(null)).toBe("list");
    expect(savedOverviewView("board")).toBe("board");
    expect(savedOverviewView("kanban")).toBe("list");
    expect(savedSupervisorOpen(null)).toBe(true);
    expect(savedSupervisorOpen("folded")).toBe(false);
    expect(supervisorShown("list", true, null)).toBe(true);
    expect(supervisorShown("list", false, true)).toBe(false);
    expect(supervisorShown("board", true, null)).toBe(false);
    expect(supervisorShown("board", false, true)).toBe(true);
  });

  it("folds Supervisor on a narrow page until it is opened there, whatever the layout", () => {
    expect(overviewNarrow(OVERVIEW_NARROW_WIDTH - 1)).toBe(true);
    expect(overviewNarrow(OVERVIEW_NARROW_WIDTH)).toBe(false);
    // Not laid out yet: no width to go by.
    expect(overviewNarrow(0)).toBe(false);
    expect(supervisorShown("list", true, null, null)).toBe(false);
    expect(supervisorShown("board", false, true, null)).toBe(false);
    expect(supervisorShown("list", false, null, true)).toBe(true);
    expect(supervisorShown("list", true, null, false)).toBe(false);
  });

  it("narrows a phone's list to the chip tapped, and shows all when it is tapped again", () => {
    const asking = agent("Changelog page", { status: "needs_input", pending: [approval] });
    const working = agent("QA Engineer", { status: "working", turnId: "t1" });
    const rows = overviewRows([asking, working], [], new Set([asking.id, working.id]));
    const picked = nextStage(null, "Needs you");
    expect(picked).toBe("Needs you");
    expect(inStage(rows, picked).map((row) => row.agent.name)).toEqual(["Changelog page"]);
    expect(nextStage(picked, "Working")).toBe("Working");
    const again = nextStage(picked, "Needs you");
    expect(again).toBeNull();
    expect(inStage(rows, again)).toHaveLength(2);
  });

  it("says whose chat a card is: its bot, else who started it", () => {
    const botId = id();
    expect(chatOwner({ botId })).toEqual({ kind: "bot", botId });
    expect(chatOwner({ createdBy: { id: "u-simone", name: "Simone" } })).toEqual({
      kind: "person",
      person: { id: "u-simone", name: "Simone" },
    });
    expect(chatOwner({})).toEqual({ kind: "person", person: null });
  });

  it("shows a teammate only the chats shared with them", () => {
    const projectId = "00000000-0000-4000-8000-0000000000aa";
    const other = "00000000-0000-4000-8000-0000000000bb";
    const shared = agent("Pricing page fix", { projectId });
    const elsewhere = agent("Salary notes", { projectId: other });
    const single = agent("Launch post", { projectId: other });
    const bot = agent("Growthooor", { projectId, botId: id() });
    const mine = agent("Simone's draft", {
      projectId,
      onlyMe: true,
      createdBy: { id: "u-simone", name: "Simone" },
    });
    const tongs = agent("Tong's notes", {
      projectId,
      onlyMe: true,
      createdBy: { id: "u-tong", name: "Tong", owner: true },
    });
    const simone = {
      owner: false,
      you: { id: "u-simone", name: "Simone" },
      grants: [
        { p: projectId, r: "watch" as const },
        { p: other, s: single.id, r: "steer" as const },
      ],
    };
    const visible = [shared, elsewhere, single, bot, mine, tongs].filter((chat) =>
      canSeeChat(simone, chat),
    );
    expect(visible.map((chat) => chat.name)).toEqual([
      "Pricing page fix",
      "Launch post",
      "Simone's draft",
    ]);
    // The owner sees all but a teammate's Only me; a machine that predates sharing, everything.
    const tong = { owner: true, you: { id: "u-tong", name: "Tong", owner: true }, grants: [] };
    expect(
      [shared, elsewhere, bot, mine, tongs].filter((chat) => canSeeChat(tong, chat)).length,
    ).toBe(4);
    expect(canSeeChat(null, mine)).toBe(true);
  });
});
