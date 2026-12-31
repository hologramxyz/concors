import type { TeamAction, TeamView } from "@concors/api-client";
import type { useTeamState } from "./state";

/**
 * Made-up team data for the Team stories (task-card, message-cards, channel-row): no request leaves
 * the story, and nothing here is a real person.
 */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const ids = {
  you: uuid(1),
  sam: uuid(2),
  ana: uuid(3),
  bot: uuid(10),
  design: uuid(20),
  general: uuid(21),
  releases: uuid(22),
  leads: uuid(23),
  dm: uuid(24),
  task1: uuid(30),
  task2: uuid(31),
  task3: uuid(32),
  task4: uuid(33),
  pr: uuid(40),
  artifact: uuid(50),
  note: uuid(51),
  actionDone: uuid(60),
  actionAway: uuid(61),
};

const today = new Date();
const iso = (days: number) => {
  const d = new Date(today);
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

export const view: TeamView = {
  members: [
    { id: ids.you, name: "Riley Park", image: null },
    { id: ids.sam, name: "Sam Okafor", image: null },
    { id: ids.ana, name: "Ana Lima", image: null },
  ],
  rooms: [
    {
      id: ids.design,
      name: "design",
      kind: "channel",
      topic: "",
      description: "",
      visibility: "public",
      people: [ids.you, ids.sam],
      bots: [],
      lastAt: "2026-12-12T10:00:00.000Z",
    },
    {
      id: ids.general,
      name: "general",
      kind: "channel",
      topic: "",
      description: "",
      visibility: "public",
      people: [ids.you, ids.sam, ids.ana],
      bots: [],
      lastAt: "2026-12-12T11:00:00.000Z",
    },
    {
      id: ids.releases,
      name: "releases",
      kind: "channel",
      topic: "",
      description: "",
      visibility: "public",
      people: [ids.you],
      bots: [],
      lastAt: null,
    },
    {
      id: ids.leads,
      name: "leads",
      kind: "channel",
      topic: "",
      description: "",
      visibility: "private",
      people: [ids.you, ids.ana],
      bots: [],
      lastAt: null,
    },
    {
      id: ids.dm,
      name: "Sam Okafor",
      kind: "dm",
      topic: "",
      description: "",
      visibility: "private",
      people: [ids.you, ids.sam],
      bots: [],
      lastAt: null,
    },
  ],
  bots: [
    {
      id: ids.bot,
      name: "scout",
      owner: ids.you,
      model: "openai/gpt-5",
      appearance: null,
      sharedWith: [],
      canDm: true,
      role: "Keeps the board current",
      instructions: "",
    },
  ],
  tasks: [
    {
      id: ids.task1,
      number: 12,
      title: "Ship the new onboarding checklist",
      botId: null,
      userId: ids.you,
      description: null,
      assigneeId: ids.sam,
      stage: "working",
      priority: "urgent",
      labels: ["Onboarding", "Web"],
      dueDate: iso(0),
      estimate: 3,
      commentCount: 4,
    },
    {
      id: ids.task2,
      number: 13,
      title: "Review the billing page copy",
      botId: ids.bot,
      userId: null,
      description: null,
      assigneeId: ids.ana,
      stage: "review",
      priority: "medium",
      labels: ["Billing"],
      dueDate: null,
    },
    {
      id: ids.task3,
      number: 9,
      title: "Move release notes into the app",
      botId: null,
      userId: ids.you,
      description: null,
      assigneeId: ids.you,
      stage: "done",
      priority: "low",
    },
    {
      id: ids.task4,
      number: 15,
      title:
        "A long task title that wraps over more than one line, so the card shows how it clamps",
      botId: null,
      userId: ids.sam,
      description: null,
      assigneeId: null,
      stage: "todo",
      priority: "none",
    },
  ],
  pulls: [
    {
      id: ids.pr,
      repository: "concors/app",
      number: 412,
      title: "Onboarding checklist",
      mergedAt: null,
    },
  ],
  artifacts: [
    {
      id: ids.artifact,
      title: "Checklist preview",
      url: "https://example.com/preview",
      body: null,
    },
    { id: ids.note, title: "Release notes draft", url: null, body: "Draft" },
  ],
} as unknown as TeamView;

export const actions: TeamAction[] = [
  {
    id: ids.actionDone,
    turnId: uuid(70),
    machine: uuid(80),
    project: uuid(90),
    status: "done",
    completionStatus: "done",
    operation: { kind: "review_pr", repository: "concors/app", number: 412, provider: "claude" },
  },
  {
    id: ids.actionAway,
    turnId: uuid(71),
    machine: uuid(81),
    project: uuid(90),
    status: "pending",
    operation: { kind: "inspect_pr", repository: "concors/app", number: 412 },
  },
];

const noop = () => undefined;

/**
 * The team state the sidebar and cards read, with nothing behind it: going somewhere does nothing,
 * and `current` is the conversation shown as open.
 */
export function storyTeam({
  current,
  starred = [],
  seen = {},
  personal = false,
}: {
  current?: string;
  starred?: string[];
  seen?: Record<string, string>;
  /** Personal is the workspace selected, though the account has a team. */
  personal?: boolean;
} = {}) {
  const team = { id: uuid(100), name: "Northwind", owner: ids.you };
  return {
    user: ids.you,
    home: {
      data: { teams: [team], invitations: [], models: ["fixture"] },
      refresh: () => Promise.resolve(),
    },
    data: { data: view, refresh: () => Promise.resolve() },
    // No personal space: the stories show a team.
    personal: { available: false, channels: [] },
    solo: undefined,
    soloData: {
      data: undefined,
      resource: { getSnapshot: () => ({ data: undefined }) },
      refresh: () => Promise.resolve(),
    },
    goSolo: noop,
    team,
    activeTeam: personal ? undefined : team,
    place: current ? { section: "room", room: current } : { section: "tasks" },
    go: noop,
    switchTeam: noop,
    switchWorkspace: noop,
    seen,
    starred,
    toggleStar: noop,
    markSeen: noop,
    drafts: {
      read: () => undefined,
      hasDraft: (_team: string, room: string) => room === ids.releases,
      subscribe: () => noop,
      write: noop,
    },
    floats: { owner: ids.you, pages: new Map() },
    openSettings: noop,
    openUsage: noop,
    openMachines: noop,
  } as unknown as ReturnType<typeof useTeamState>;
}
