import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, spyOn, waitFor, within } from "storybook/test";
import type { TeamTask } from "@concors/api-client";
import { api } from "@/auth/api";
import { FleetContext, type Source } from "@/machines/fleet-context";
import { BotTask, BotTaskSkeleton, type TaskScope } from "./bot-task";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";

const state = storyTeam({ current: ids.design });
const base: TeamTask = {
  id: "task",
  origin: "mention",
  messageId: "message",
  threadId: "message",
  botId: ids.bot,
  hostId: ids.you,
  turnId: "turn",
  name: "Prepare a release checklist",
  status: "working",
  progress: "Reading open pull requests.",
  waiting: null,
  error: null,
  offline: false,
  activity: "reading",
  step: { now: 2, total: 4 },
  provider: "codex",
  createdAt: "2027-01-01T10:00:00Z",
  updatedAt: "2027-01-01T10:00:00Z",
  actions: [ids.actionDone],
  machineId: "mini",
  machineName: "Pier’s Mac mini",
  projectId: "site",
  sessions: ["chat"],
};
const question = "Should the Windows runner failure block the release?";
const transport = {
  state: { status: "ready", daemon: { capabilities: [] } },
  agents: [{ id: "chat", turnId: "turn", status: "working" }],
  // A turn that was interrupted has ended the next time the app asks.
  requestAgent: fn(({ kind }: { kind: string }) => {
    const queuedCompletion = interrupted() ? { status: "interrupted" } : undefined;
    return Promise.resolve({
      outcome: { status: "ok", ...(kind === "queue-completion" && { queuedCompletion }) },
    });
  }),
};
const interrupted = () =>
  transport.requestAgent.mock.calls.some(([{ kind }]) => kind === "interrupt");
const source = (asking: boolean) =>
  ({
    host: { machineId: "mini", label: "Pier’s Mac mini" },
    connection: { state: transport.state, transport },
    agents: [
      {
        id: "chat",
        projectId: "site",
        provider: "codex",
        turnId: "turn",
        status: asking ? "needs_input" : "working",
        pending: asking
          ? [{ id: "ask", kind: "questions", questions: [{ id: "q", question }] }]
          : [],
      },
    ],
    canEdit: true,
  }) as unknown as Source;
const scope: TaskScope = {
  teamId: "team",
  view,
  actions: [],
  machine: "mini",
  workspace: null,
  refresh: fn(),
  reply: fn(),
  botSettings: fn(),
};
const visit = fn();
const lastTurn = (turn: "running" | "ended"): TaskScope["actions"][number] => ({
  id: ids.actionDone,
  turnId: "turn",
  machine: "mini",
  project: "site",
  status: "done",
  completionStatus: turn === "ended" ? "interrupted" : null,
  sessionId: "chat",
  operation: { kind: "follow_up", sessionId: "chat", instruction: "Go on" },
});

function Element({
  task = {},
  viewer = false,
  asking = false,
  inThread = false,
  turn,
}: {
  task?: Partial<TeamTask>;
  viewer?: boolean;
  asking?: boolean;
  inThread?: boolean;
  /** The task's last turn, seen from an app that is not connected to its machine. */
  turn?: "running" | "ended";
}) {
  return (
    <TeamContext value={{ ...state, user: viewer ? ids.sam : ids.you }}>
      <FleetContext
        value={{
          sources: turn ? [] : [source(asking)],
          focused: "mini",
          unavailable: [],
          visit,
          report: fn(),
        }}
      >
        <BotTask
          task={{ ...base, ...task }}
          scope={turn ? { ...scope, actions: [lastTurn(turn)] } : scope}
          inThread={inThread}
        />
      </FleetContext>
    </TeamContext>
  );
}
const Grid = ({ cells }: { cells: [string, ReactNode][] }) => (
  <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-ds-6 bg-surface p-ds-4">
    {cells.map(([name, cell]) => (
      <div key={name} data-cell={name} className="min-w-0">
        <p className="text-xs text-fg-secondary">{name}</p>
        {cell}
      </div>
    ))}
  </div>
);

const meta: Meta = {
  title: "Team/Bot task",
  parameters: { layout: "fullscreen" },
  beforeEach() {
    const update = spyOn(api, "updateTeamTask").mockResolvedValue({
      id: "task",
      running: [{ id: ids.actionDone, sessionId: "chat" }],
    });
    return () => update.mockRestore();
  },
};
export default meta;
type Story = StoryObj;

export const States: Story = {
  render: () => (
    <Grid
      cells={[
        ["Starting", <Element key="a" task={{ progress: "Starting.", step: null }} />],
        ["Working", <Element key="b" />],
        ["Needs you", <Element key="c" asking />],
        ["Waiting", <Element key="d" task={{ status: "waiting", waiting: "machine" }} />],
        [
          "Paused",
          <Element
            key="e"
            task={{ status: "paused", progress: "Paused by Pier at step 2 of 4." }}
          />,
        ],
        [
          "Done",
          <Element
            key="f"
            task={{
              status: "done",
              progress: "Finished.",
              detail: "Checklist is ready: 9 items, 2 still failing on main.",
            }}
          />,
        ],
        [
          "Stuck",
          <Element
            key="g"
            task={{
              status: "stuck",
              error: "failed",
              progress: "Two attempts failed. Review the chat.",
            }}
          />,
        ],
        [
          "Stopping",
          <Element
            key="l"
            turn="running"
            task={{ status: "stopped", progress: "Stopped by Pier." }}
          />,
        ],
        [
          "Stopped",
          <Element
            key="h"
            turn="ended"
            task={{ status: "stopped", progress: "Stopped by Pier." }}
          />,
        ],
        [
          "Long name",
          <Element
            key="i"
            task={{
              name: "Prepare the release checklist for desktop 0.21 and daemon 0.21 including Windows",
            }}
          />,
        ],
        ["Someone else’s", <Element key="j" viewer />],
        ["Loading", <BotTaskSkeleton key="k" />],
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const cell = (name: string) => {
      const found = canvasElement.querySelector<HTMLElement>(`[data-cell="${name}"]`);
      if (!found) throw new Error("Missing " + name);
      return within(found);
    };
    await expect(cell("Needs you").getByText(question)).toBeVisible();
    await expect(cell("Needs you").getByRole("button", { name: "Reply" })).toBeVisible();
    await expect(cell("Someone else’s").queryByRole("button")).toBeNull();
    // Stopped from a phone elsewhere: the turn it was on runs to its end, and the card says so.
    await expect(cell("Stopping").getByRole("status")).toHaveTextContent("Stopping");
    await expect(cell("Stopping").queryByText(/Stopped/)).toBeNull();
    await expect(cell("Stopped").getByText("Stopped by Pier")).toBeVisible();
    // Nothing in the channel but the next step and Open.
    await expect(cell("Working").getAllByRole("button")).toHaveLength(1);
    const right = (name: string) =>
      cell(name)
        .getByRole("button", { name: /^Open / })
        .getBoundingClientRect();
    const box = (name: string) => cell(name).getByRole("group").getBoundingClientRect();
    await expect(box("Long name").right - right("Long name").right).toBe(
      box("Working").right - right("Working").right,
    );
  },
};

export const Errors: Story = {
  render: () => (
    <Grid
      cells={(
        [
          [
            "Rate limit",
            {
              error: "rate_limited",
              progress: "The provider is rate limiting requests. Retry later.",
            },
          ],
          [
            "Model unavailable",
            {
              error: "model_unavailable",
              progress: "This model is unavailable. Choose another model in bot settings.",
              sessions: [],
            },
          ],
          [
            "Out of credits",
            { error: "credits", progress: "Check your bot credits before continuing." },
          ],
          ["Expired login", { error: "signed_out", progress: "" }],
          ["Machine offline", { status: "working", offline: true, sessions: [] }],
          [
            "Unknown failure",
            {
              error: "failed",
              progress: "Stopped at step 3 of 4: a command exited with code 1.",
            },
          ],
        ] as [string, Partial<TeamTask>][]
      ).map(([name, task]) => [name, <Element key={name} task={{ status: "stuck", ...task }} />])}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText(/Codex is signed out on Pier’s Mac mini/)).toBeVisible();
    await expect(canvas.getByText(/Pier’s Mac mini is offline/)).toBeVisible();
    const [again] = canvas.getAllByRole("button", { name: "Try again" });
    if (!again) throw new Error("Missing Try again");
    await userEvent.click(again);
    await waitFor(() =>
      expect(api.updateTeamTask).toHaveBeenCalledWith("team", "task", {
        kind: "retry",
        binding: null,
      }),
    );
  },
};

export const InThread: Story = {
  render: () => (
    <div className="w-[358px] max-w-full bg-surface p-ds-3">
      <Element inThread task={{ doneWhen: "Every item has an owner" }} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Pause" }));
    await waitFor(() =>
      expect(transport.requestAgent).toHaveBeenCalledWith(
        { kind: "interrupt", sessionId: "chat", turnId: "turn" },
        expect.any(String),
      ),
    );
    const edit = canvas.getByRole("button", { name: "Edit" });
    await waitFor(() => expect(edit).toBeEnabled());
    await userEvent.click(edit);
    await expect(canvas.getByRole("textbox", { name: "Done when" })).toHaveValue(
      "Every item has an owner",
    );
    await userEvent.click(canvas.getByRole("button", { name: "Cancel" }));
    await userEvent.click(canvas.getByRole("button", { name: /^Open / }));
    await expect(visit).toHaveBeenCalledWith(expect.anything(), { kind: "agent", id: "chat" });
  },
};
