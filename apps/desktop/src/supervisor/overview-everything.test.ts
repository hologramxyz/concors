import { afterEach, describe, expect, it } from "vitest";
import type { AgentInfo, AgentPending, WorkspaceSnapshot } from "@concors/protocol";
import {
  actionableCount,
  canActOn,
  currentScope,
  inScope,
  overviewRows,
  placeRows,
  scopeChoices,
  scopeLabel,
  type RowPlace,
} from "./overview-model";
import { feedWord, resetOverviewSources } from "./overview-sources-store";

let next = 0;
const id = () => `00000000-0000-4000-9000-${String(++next).padStart(12, "0")}`;
const AVA = "00000000-0000-4000-8000-0000000000aa";
const SITE = "00000000-0000-4000-8000-0000000000bb";
const approval = {
  id: id(),
  turnId: "turn-1",
  kind: "approval",
  title: "Allow command execution?",
  summary: "npm run build",
  detail: "{}",
  decisions: ["accept", "decline"],
  questions: [],
} satisfies AgentPending;
const question = {
  ...approval,
  id: id(),
  kind: "questions",
  questions: [{ id: "q", header: "", question: "Which headline?", options: [] }],
} as unknown as AgentPending;
const chat = (name: string, patch: Partial<AgentInfo> = {}) =>
  ({
    id: id(),
    projectId: AVA,
    name,
    provider: "codex",
    status: "needs_input",
    pending: [approval],
    attention: null,
    error: null,
    turnId: "turn-1",
    updatedAt: "2026-12-03T10:00:00.000Z",
    ...patch,
  }) as AgentInfo;
const DASHK = { id: "u-dashk", name: "Dashk", owner: true as const };
const teammate = (grants: { p: string; s?: string; r: "watch" | "steer" | "admin" }[]) => ({
  owner: false,
  grants,
  machineOwner: DASHK,
  members: [],
});
const dashks: RowPlace = {
  machineId: "dashk-machine",
  machine: "Dashk's machine",
  mine: false,
  offline: false,
};
const mine: RowPlace = { machineId: "tong-box", machine: "Tong box", mine: true, offline: false };

describe("Everything: where a chat on a shared machine goes", () => {
  const signup = chat("Signup bug");
  const docs = chat("Docs typo");
  const notes = chat("Release notes");
  const headline = chat("Launch post", { pending: [question] });
  const paused = chat("Growthooor", {
    status: "done",
    pending: [],
    queuePaused: true,
    queue: [{ id: id(), text: "Then draft the email" }],
  } as unknown as Partial<AgentInfo>);
  const access = teammate([
    { p: AVA, s: signup.id, r: "admin" },
    { p: AVA, s: docs.id, r: "steer" },
    { p: AVA, s: notes.id, r: "watch" },
    { p: AVA, s: headline.id, r: "watch" },
    { p: AVA, s: paused.id, r: "watch" },
  ]);
  const placed = placeRows(
    overviewRows([signup, docs, notes, headline, paused], []),
    dashks,
    access,
  );
  const of = (name: string) => placed.find((row) => row.agent.name === name);

  it("keeps under Needs you what this person can act on: Admin and Steer answer approvals", () => {
    expect(of("Signup bug")?.group).toBe("Needs you");
    expect(of("Docs typo")?.group).toBe("Needs you");
    expect(of("Signup bug")?.waiting).toBeUndefined();
  });

  it("puts what waits on someone else under Working, saying whom and on what", () => {
    expect(of("Release notes")).toMatchObject({
      group: "Working",
      waiting: "Waiting on Dashk to allow npm run build",
    });
    expect(of("Launch post")).toMatchObject({
      group: "Working",
      waiting: "Waiting on Dashk to answer: Which headline?",
    });
    expect(of("Growthooor")).toMatchObject({
      group: "Working",
      waiting: "Waiting on Dashk to resume the queue",
    });
  });

  it("names every teammate who could answer, as the chat does", () => {
    const [row] = placeRows(overviewRows([notes], []), dashks, {
      ...access,
      members: [{ person: { id: "u-simone", name: "Simone" }, grants: [{ p: AVA, r: "steer" }] }],
    });
    expect(row?.waiting).toBe("Waiting on Dashk or Simone to allow npm run build");
  });

  it("leaves everything with the machine's owner, and a bot's chat with nobody else", () => {
    const owned = placeRows(overviewRows([notes, headline], []), mine, null);
    expect(owned.map((row) => row.group)).toEqual(["Needs you", "Needs you"]);
    const bot = chat("Growth bot", { botId: id() });
    const [row] = placeRows(overviewRows([bot], []), dashks, teammate([{ p: AVA, r: "admin" }]));
    expect(row?.group).toBe("Working");
  });

  it("counts only the cards this person can act on, on machines that answer", () => {
    expect(actionableCount(placed)).toBe(2);
    const offline = placeRows(
      overviewRows([signup, docs, notes], []),
      { ...dashks, offline: true },
      access,
    );
    expect(actionableCount(offline)).toBe(0);
    expect(
      actionableCount([
        ...offline,
        ...placeRows(overviewRows([chat("Changelog")], []), mine, null),
      ]),
    ).toBe(1);
  });

  it("keeps an offline machine's cards in the stage they were last seen in", () => {
    const offline = placeRows(
      overviewRows([signup, notes], []),
      { ...dashks, offline: true },
      access,
    );
    expect(offline.map((row) => [row.agent.name, row.group, row.place.offline])).toEqual([
      ["Signup bug", "Needs you", true],
      ["Release notes", "Working", true],
    ]);
  });
});

describe("Everything: commands and secret files need an Admin to approve", () => {
  const command = { ...approval, id: id(), adminOnly: "command" } satisfies AgentPending;
  const secret = {
    ...approval,
    id: id(),
    title: "Allow file changes?",
    adminOnly: "secret",
  } satisfies AgentPending;
  const build = chat("Deploy", { pending: [command] });
  const env = chat("Env setup", { pending: [secret] });
  const plain = chat("Copy edits");
  const members = [
    { person: { id: "u-simone", name: "Simone" }, grants: [{ p: AVA, r: "steer" as const }] },
    { person: { id: "u-ana", name: "Ana" }, grants: [{ p: AVA, r: "admin" as const }] },
  ];

  it("lets Steer act on ordinary steps only, and Admin and the owner on every one", () => {
    expect(canActOn({ agent: plain }, "steer")).toBe(true);
    expect(canActOn({ agent: build }, "steer")).toBe(false);
    expect(canActOn({ agent: env }, "steer")).toBe(false);
    for (const role of ["admin", "owner"] as const)
      for (const agent of [plain, build, env]) expect(canActOn({ agent }, role)).toBe(true);
    expect(canActOn({ agent: build }, "watch")).toBe(false);
  });

  it("keeps a Steer viewer's Needs you to what they can act on, naming who may allow the rest", () => {
    const placed = placeRows(overviewRows([build, env, plain], []), dashks, {
      ...teammate([{ p: AVA, r: "steer" }]),
      members,
    });
    const of = (name: string) => placed.find((row) => row.agent.name === name);
    expect(of("Copy edits")?.group).toBe("Needs you");
    expect(of("Deploy")).toMatchObject({
      group: "Working",
      waiting: "Waiting on Dashk or Ana to allow npm run build",
    });
    expect(of("Env setup")?.group).toBe("Working");
    expect(of("Env setup")?.waiting).toMatch(/^Waiting on Dashk or Ana to allow/);
    expect(actionableCount(placed)).toBe(1);
  });

  it("leaves them all in an Admin's Needs you", () => {
    const placed = placeRows(
      overviewRows([build, env, plain], []),
      dashks,
      teammate([{ p: AVA, r: "admin" }]),
    );
    expect(placed.map((row) => row.group)).toEqual(["Needs you", "Needs you", "Needs you"]);
  });
});

describe("Everything: a machine's last word", () => {
  afterEach(resetOverviewSources);
  const snapshot = { machineId: "dashk-machine", projects: [] } as unknown as WorkspaceSnapshot;
  const live = {
    machineId: "dashk-machine",
    label: "Dashk's machine",
    mine: false,
    connection: null,
    agents: [],
    access: null,
    open: { kind: "own" as const, machine: {} as never },
    sessionIds: new Set<string>(),
  };

  it("shows nothing for a machine never seen this session", () => {
    expect(feedWord("dashk-machine", { ...live, workspace: null }, false)).toBeNull();
  });

  it("keeps what it last said, marked offline, once it stops answering", () => {
    const agents = [chat("Signup bug")];
    expect(feedWord("dashk-machine", { ...live, agents, workspace: snapshot }, true)).toMatchObject(
      {
        offline: false,
      },
    );
    expect(feedWord("dashk-machine", { ...live, workspace: null }, false)).toMatchObject({
      offline: true,
      agents,
      workspace: snapshot,
      connection: null,
    });
  });
});

describe("Everything: the filter", () => {
  const ours = placeRows(overviewRows([chat("Changelog", { projectId: SITE })], []), mine, null);
  const theirs = placeRows(overviewRows([chat("Signup bug")], []), dashks, null);
  const rows = [...ours, ...theirs];
  const order = [
    {
      machineId: "tong-box",
      label: "Tong box (yours)",
      workspaces: [
        { id: SITE, name: "Concors site" },
        { id: "00000000-0000-4000-8000-0000000000cc", name: "Marketing" },
      ],
    },
    {
      machineId: "dashk-machine",
      label: "Dashk's machine",
      workspaces: [{ id: AVA, name: "Ava Studio" }],
    },
  ];

  it("offers Everything, My machine and Shared with me, then each listed workspace by machine", () => {
    const choices = scopeChoices(rows, order);
    expect(choices.everything).toBe(true);
    expect(choices.machines).toEqual([
      {
        machineId: "tong-box",
        label: "Tong box (yours)",
        workspaces: [{ id: SITE, name: "Concors site" }],
      },
      {
        machineId: "dashk-machine",
        label: "Dashk's machine",
        workspaces: [{ id: AVA, name: "Ava Studio" }],
      },
    ]);
    expect(scopeLabel({ kind: "all" }, choices)).toBe("Everything");
    expect(inScope(rows, { kind: "mine" }).map((row) => row.agent.name)).toEqual(["Changelog"]);
    expect(inScope(rows, { kind: "shared" }).map((row) => row.agent.name)).toEqual(["Signup bug"]);
    expect(
      inScope(rows, { kind: "workspace", machineId: "dashk-machine", projectId: AVA }).map(
        (row) => row.agent.name,
      ),
    ).toEqual(["Signup bug"]);
  });

  it("keeps today's menu with one machine, and drops a choice no longer listed", () => {
    const choices = scopeChoices(ours, order);
    expect(choices.everything).toBe(false);
    expect(scopeLabel({ kind: "all" }, choices)).toBe("All workspaces");
    expect(currentScope({ kind: "shared" }, choices)).toEqual({ kind: "all" });
    expect(
      currentScope({ kind: "workspace", machineId: "dashk-machine", projectId: AVA }, choices),
    ).toEqual({ kind: "all" });
  });
});
