import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, screen, spyOn, waitFor, within } from "storybook/test";
import type { BotJob } from "@concors/api-client";
import { BOT_JOB_CAPABILITY, QUEUED_COMPLETION_CAPABILITY } from "@concors/protocol";
import { api } from "@/auth/api";
import { FleetContext, type Source } from "@/machines/fleet-context";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";
import { ThreadJobs } from "./thread-jobs";

const state = storyTeam({ current: ids.design });
if (!state.activeTeam) throw new Error("Missing team fixture");
const scope = { teamId: state.activeTeam.id, roomId: ids.design, threadId: "release" };
const job: BotJob = {
  ...scope,
  id: "build",
  botId: ids.bot,
  hostId: ids.you,
  goal: "Prepare a release checklist",
  doneWhen: "The changelog and version are verified.",
  status: "working",
  progress: "Checking the changelog.",
  autoContinue: false,
  maxSteps: 1,
  steps: 1,
  createdAt: "2026-12-20T15:45:00Z",
  updatedAt: "2026-12-20T15:45:00Z",
  actions: [ids.actionDone],
  machineId: "local",
  projectId: "site",
  sessions: ["check"],
};

// Only the provider list is implemented on this fake machine. No command or model can run.
const requestProvider = fn(() =>
  Promise.resolve({
    outcome: {
      status: "ok",
      providers: [
        { id: "codex", enabled: true, installed: true },
        { id: "claude", enabled: true, installed: true },
      ],
    },
  }),
);
const ready = {
  status: "ready",
  daemon: { capabilities: [BOT_JOB_CAPABILITY, QUEUED_COMPLETION_CAPABILITY] },
};
const workspace = { epoch: "here", projects: [{ id: "site", name: "Website" }] };
const source = {
  host: { machineId: "local", label: "This computer" },
  connection: { state: ready, workspace, transport: { state: ready, workspace, requestProvider } },
  agents: [
    {
      id: "check",
      name: "Release checks",
      projectId: "site",
      pending: [],
      botStart: { teamId: scope.teamId, userId: ids.you, actionId: ids.actionDone, botId: ids.bot },
    },
  ],
  canEdit: true,
} as unknown as Source;

const meta: Meta = {
  title: "Team/Thread jobs",
  beforeEach() {
    let current = job;
    const list = spyOn(api, "botJobs").mockImplementation(async () => ({
      jobs: [current, { ...job, id: "other", threadId: "other", goal: "Other thread" }],
    }));
    const create = spyOn(api, "startBotJob").mockResolvedValue({ id: "draft" });
    const update = spyOn(api, "updateBotJob").mockImplementation(async (_team, id, change) => {
      if (change.kind === "pause") current = { ...current, status: "paused" };
      if (change.kind === "resume") current = { ...current, status: "working" };
      if (change.kind === "edit")
        current =
          "goal" in change
            ? { ...current, goal: change.goal }
            : { ...current, doneWhen: change.doneWhen };
      return { id };
    });
    return () => {
      list.mockRestore();
      create.mockRestore();
      update.mockRestore();
    };
  },
};
export default meta;

function Example({ viewer = false, followUps = true }: { viewer?: boolean; followUps?: boolean }) {
  const home = state.home.data;
  if (!home) throw new Error("Missing team home fixture");
  return (
    <TeamContext
      value={{
        ...state,
        user: viewer ? ids.sam : ids.you,
        home: { ...state.home, data: { ...home, botJobs: true, botJobContinuation: followUps } },
        data: {
          ...state.data,
          data: {
            ...view,
            rooms: view.rooms.map((r) => (r.id === scope.roomId ? { ...r, bots: [ids.bot] } : r)),
          },
        },
      }}
    >
      <FleetContext
        value={{ sources: [source], focused: "local", unavailable: [], visit: fn(), report: fn() }}
      >
        <div className="w-[368px] max-w-[90vw] bg-surface p-ds-3">
          <ThreadJobs {...scope} />
        </div>
      </FleetContext>
    </TeamContext>
  );
}

export const OptIntoFollowUps: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Ask a bot" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Ask a bot" }));
    const start = dialog.getByRole("button", { name: "Start request" });
    await expect(start).toBeDisabled();
    const steps = dialog.getByRole("combobox", { name: "Automatic follow-ups" });
    await expect(steps).toHaveTextContent("Off");
    await expect(requestProvider).toHaveBeenCalledWith({ kind: "list" }, expect.any(String));
    await userEvent.type(dialog.getByRole("textbox", { name: "Goal" }), "Verify release notes");
    await userEvent.type(dialog.getByRole("textbox", { name: "Done when" }), "Version matches");
    await userEvent.click(steps);
    await userEvent.click(await screen.findByRole("option", { name: "Up to 2" }));
    await expect(dialog.getByText(/Follow-ups stop after/)).toBeVisible();
    await expect(api.startBotJob).not.toHaveBeenCalled();
    await waitFor(() => expect(getComputedStyle(start).pointerEvents).not.toBe("none"));
    await userEvent.click(start);
    await waitFor(() =>
      expect(api.startBotJob).toHaveBeenCalledWith(
        scope.teamId,
        expect.objectContaining({
          roomId: scope.roomId,
          threadId: scope.threadId,
          botId: ids.bot,
          machineId: "local",
          projectId: "site",
          provider: "codex",
          goal: "Verify release notes",
          doneWhen: "Version matches",
          autoContinue: true,
          maxSteps: 3,
        }),
      ),
    );
    await expect(api.startBotJob).toHaveBeenCalledOnce();
  },
};

export const RequestWithoutAutomation: StoryObj = {
  render: () => <Example followUps={false} />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Ask a bot" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Ask a bot" }));
    await expect(dialog.queryByRole("combobox", { name: "Automatic follow-ups" })).toBeNull();
    await userEvent.type(dialog.getByRole("textbox", { name: "Goal" }), "Review build");
    await userEvent.type(dialog.getByRole("textbox", { name: "Done when" }), "Report is ready");
    await userEvent.click(dialog.getByRole("button", { name: "Start request" }));
    await waitFor(() =>
      expect(api.startBotJob).toHaveBeenCalledWith(
        scope.teamId,
        expect.objectContaining({ autoContinue: false, maxSteps: 1 }),
      ),
    );
  },
};

export const Host: StoryObj = {
  render: () => <Example />,
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "Pause" }));
    await expect(api.updateBotJob).toHaveBeenCalledWith(scope.teamId, job.id, { kind: "pause" });
    await expect(await canvas.findByText("Paused")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Hand back" }));
    await expect(api.updateBotJob).toHaveBeenCalledWith(scope.teamId, job.id, { kind: "resume" });
    await expect(await canvas.findByText("Working")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Edit" }));
    const condition = canvas.getByRole("textbox", { name: "Done when" });
    await userEvent.clear(condition);
    await userEvent.type(condition, "All checks pass");
    await userEvent.click(canvas.getByRole("button", { name: "Save" }));
    await expect(await canvas.findByText(/All checks pass/)).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Open Release checks" })).toBeVisible();
  },
};

export const Viewer: StoryObj = {
  render: () => <Example viewer />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText(job.goal)).toBeVisible();
    await expect(canvas.queryByText("Other thread")).toBeNull();
    await expect(
      canvas.queryByRole("button", {
        name: /^(Pause|Hand back|Stop|Edit|Done|Open Release checks)$/,
      }),
    ).toBeNull();
    await expect(api.updateBotJob).not.toHaveBeenCalled();
  },
};
