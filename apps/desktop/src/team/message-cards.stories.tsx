import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, within } from "storybook/test";
import type { TeamAction } from "@concors/api-client";
import type { AgentAnswered, AgentInfo, AgentPending, AgentRequest } from "@concors/protocol";
import { FleetContext, type Source } from "@/machines/fleet-context";

import { MessageCards } from "./cards";
import { AuthorAvatar, MentionText } from "./parts";
import { TeamContext } from "./state";
import { actions, ids, storyTeam, view } from "./story-fixtures";

const meta: Meta = { title: "Team/Message with bot cards" };
export default meta;
type Story = StoryObj;

const bot = { id: ids.bot, name: view.bots[0]?.name ?? "scout" };

/**
 * A bot's message in a channel, laid out as conversation.tsx draws it (Slack-like: a 36px avatar,
 * the name, a Bot tag and the time, then the text), with what its tools made as one-line cards:
 * a pull request, a preview and a note, then its work on your machine as quiet lines.
 */
function Message({ cards }: { cards: Parameters<typeof MessageCards>[0]["cards"] }) {
  return (
    <TeamContext.Provider value={storyTeam()}>
      <div role="log" aria-label="Messages" className="w-[640px] bg-surface py-ds-3">
        <article className="selectable group/msg relative mt-ds-3 grid grid-cols-[36px_minmax(0,1fr)_auto] items-start gap-x-ds-2 rounded-ds-md px-ds-3 py-ds-1 transition-colors duration-(--ds-motion-duration-fast) hover:bg-fill-hover">
          <div className="col-start-1 flex justify-center pt-0.5">
            <AuthorAvatar
              author={{ kind: "bot", id: bot.id, name: bot.name, appearance: null }}
              size={36}
            />
          </div>
          <div className="min-w-0 flex-1">
            <header className="flex min-w-0 items-baseline gap-ds-2 text-ui leading-[20px]">
              <span className="truncate font-bold">@{bot.name}</span>
              <span className="rounded-ds-sm bg-fill-control px-ds-1 text-xs font-medium text-fg-secondary">
                Bot
              </span>
              <time className="shrink-0 text-xs text-fg-secondary">10:42</time>
            </header>
            <div data-team-text="" className="text-ui leading-[24px] break-words">
              <MentionText
                text={"I opened a pull request for the checklist and moved the task to review."}
                view={view}
              />
            </div>
            <MessageCards
              cards={cards}
              view={view}
              actions={actions}
              machine={ids.you}
              workspace={null}
              connection={null}
              onSettled={() => undefined}
            />
          </div>
        </article>
      </div>
    </TeamContext.Provider>
  );
}

export const WithCards: Story = {
  render: () => (
    <Message
      // Task cards are off while manual boards are (state.ts: manualBoardsEnabled).
      cards={[
        { kind: "pr", id: ids.pr },
        { kind: "artifact", id: ids.artifact },
        { kind: "artifact", id: ids.note },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const cards = canvasElement.querySelectorAll<HTMLElement>("[data-team-card]");
    await expect(cards.length).toBe(3);
    for (const card of cards) {
      const style = getComputedStyle(card);
      await expect(card.getBoundingClientRect().height).toBeGreaterThanOrEqual(28);
      await expect(style.borderTopWidth).toBe("0px");
      await expect(parseFloat(style.borderTopLeftRadius)).toBeGreaterThanOrEqual(14);
    }
  },
};

/** The bot's work on your machine: one Work line each, done in the success colour, with no "·". */
export const WorkLines: Story = {
  render: () => (
    <Message
      cards={[
        { kind: "task", id: ids.task1 },
        { kind: "action", id: ids.actionDone },
        { kind: "action", id: ids.actionAway },
      ]}
    />
  ),
  play: async ({ canvasElement }) => {
    const lines = canvasElement.querySelectorAll<HTMLElement>("[data-team-action]");
    await expect(lines.length).toBe(2);
    // Done in the success text colour.
    await expect(lines[0]?.querySelector('[data-work-state="success"]')?.textContent).toBe("Done");
    // Waiting for approval needs you: a yellow pill with ink text; nothing else on the line is yellow.
    const waiting = lines[1]?.querySelector<HTMLElement>(".bg-attention");
    await expect(waiting?.textContent).toBe("Waiting for approval");
    await expect(lines[1]?.querySelectorAll(".bg-attention").length).toBe(1);
    await expect(canvasElement.textContent).not.toContain("·");
  },
};

// A plain chat the bot started, stuck on a request: no job, no steps, only the line of the start.
// The fake machine answers as the daemon does: once, and it records where the answer came from.
const team = storyTeam();
const started = "00000000-0000-4000-8000-000000000062";
const start = {
  id: started,
  turnId: "00000000-0000-4000-8000-000000000072",
  machine: "mini",
  project: "site",
  status: "done",
  sessionId: "chat",
  createdAt: "2027-01-01T10:00:00.000Z",
  operation: {
    kind: "start_session",
    name: "Release checklist",
    provider: "codex",
    instruction: "Prepare the release checklist",
  },
} as unknown as TeamAction;
const approval = {
  id: "approve",
  turnId: "turn",
  kind: "approval",
  title: "Allow command execution?",
  summary: "pnpm test release",
  detail: JSON.stringify({ command: "pnpm test release", cwd: "/projects/site" }),
  decisions: ["accept", "decline", "cancel"],
  questions: [],
  actions: [
    { id: "accept", decision: "accept", label: "Allow once" },
    { id: "acceptForSession", decision: "accept", label: "Allow for this session" },
    { id: "decline", decision: "decline", label: "Decline" },
    { id: "cancel", decision: "cancel", label: "Cancel turn" },
  ],
} as AgentPending;
const choice = {
  id: "blocker",
  turnId: "turn",
  kind: "questions",
  title: "Question",
  summary: "",
  detail: "",
  decisions: [],
  questions: [
    {
      id: "block",
      header: "",
      question: "Should the Windows runner failure block the release?",
      isSecret: false,
      options: [
        { label: "Block the release", description: "Wait for the runner" },
        { label: "Ship without Windows", description: "Fix the runner after" },
      ],
    },
  ],
} as AgentPending;
const answers = fn();

function StartedChat({
  pending,
  offline = false,
  width = 640,
  job,
}: {
  pending: AgentPending;
  /** The job with steps this chat is a step of. */
  job?: string;
  offline?: boolean;
  width?: number;
}) {
  const [chat, setChat] = useState({
    id: "chat",
    projectId: "site",
    provider: "codex",
    name: "Release checklist",
    turnId: "turn",
    status: "needs_input",
    pending: [pending],
    botStart: {
      actionId: started,
      ...(job && { jobId: job }),
      botId: ids.bot,
      teamId: team.activeTeam?.id,
      userId: team.user,
    },
    startedAt: "2027-01-01T10:00:00.000Z",
    updatedAt: "2027-01-01T10:00:00.000Z",
  } as unknown as AgentInfo);
  const requestAgent = (operation: AgentRequest["operation"]) => {
    if (operation.kind !== "respond") return Promise.reject(new Error("Only answers are sent"));
    answers(operation);
    const label = pending.actions?.find((a) => a.id === operation.actionId)?.label;
    const answer = {
      id: operation.pendingId,
      at: "2027-01-01T10:24:00.000Z",
      ...(operation.decision && { decision: operation.decision }),
      ...(label && { label }),
      ...(operation.surface && { surface: operation.surface }),
    } as AgentAnswered;
    setChat((c) => ({ ...c, status: "working", pending: [], answered: [answer] }));
    return Promise.resolve({ outcome: { status: "ok" } });
  };
  const ready = { status: offline ? "reconnecting" : "ready", daemon: { capabilities: [] } };
  const workspace = { epoch: "here", projects: [{ id: "site", name: "Site" }] };
  const machine = {
    host: { machineId: "mini", label: "Pier’s Mac mini" },
    connection: {
      state: ready,
      workspace,
      transport: {
        state: ready,
        workspace,
        requestAgent,
        requestProject: () => Promise.reject(new Error("No home in a story")),
      },
    },
    agents: [chat],
    canEdit: !offline,
  } as unknown as Source;
  return (
    <TeamContext.Provider value={team}>
      <FleetContext
        value={{ sources: [machine], focused: "mini", unavailable: [], visit: fn(), report: fn() }}
      >
        <div className="max-w-full bg-surface p-ds-3" style={{ width }}>
          <MessageCards
            cards={[{ kind: "action", id: started }]}
            view={view}
            actions={[start]}
            // Read from another window than the machine's own, through the fleet.
            machine="laptop"
            workspace={null}
            connection={null}
            onSettled={() => undefined}
            {...(team.activeTeam && { teamId: team.activeTeam.id })}
          />
        </div>
      </FleetContext>
    </TeamContext.Provider>
  );
}

export const StartedChatApproval: Story = {
  render: () => <StartedChat pending={approval} />,
  play: async ({ canvas, userEvent }) => {
    answers.mockClear();
    await expect(canvas.getByText("Needs you")).toBeVisible();
    const request = within(
      await canvas.findByRole("region", { name: "Allow Codex to run this command?" }),
    );
    await expect(request.getByText("pnpm test release")).toBeVisible();
    // Only the one-time pair: a choice that lasts, and cancelling the turn, stay in the chat.
    await expect(request.queryByRole("button", { name: "Allow for this session" })).toBeNull();
    await userEvent.click(request.getByRole("button", { name: "Allow once" }));
    await expect(await canvas.findByText("You allowed once")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Allow once" })).toBeNull();
    await expect(answers).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "chat",
        pendingId: "approve",
        decision: "accept",
        actionId: "accept",
        surface: "bot",
      }),
    );
  },
};

export const StartedChatQuestion: Story = {
  render: () => <StartedChat pending={choice} />,
  play: async ({ canvas, userEvent }) => {
    answers.mockClear();
    const request = within(
      await canvas.findByRole("region", {
        name: "Should the Windows runner failure block the release?",
      }),
    );
    await userEvent.click(request.getByRole("radio", { name: /Ship without Windows/ }));
    await userEvent.click(request.getByRole("button", { name: "Confirm" }));
    await expect(await canvas.findByText("You answered")).toBeVisible();
    await expect(answers).toHaveBeenCalledWith(
      expect.objectContaining({
        pendingId: "blocker",
        answers: { block: ["Ship without Windows"] },
        surface: "bot",
      }),
    );
  },
};

// As they wait, with nothing pressed: for the pictures, and for the machine that is reconnecting.
export const StartedChatWaiting: Story = {
  render: () => <StartedChat pending={approval} />,
};
export const StartedChatQuestionWaiting: Story = {
  render: () => <StartedChat pending={choice} />,
};
export const StartedChatOffline: Story = {
  render: () => <StartedChat pending={approval} offline />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Offline. Reconnect to answer.")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Allow once" })).toBeDisabled();
  },
};
// A step's chat asks on its job's card. Its start line stays bare, before the job list has the job.
export const StartedChatOfJob: Story = {
  render: () => <StartedChat pending={approval} job="3f6c1f0e-7a55-4a0e-9d5b-2f1f6f3a9c11" />,
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Needs you")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Allow once" })).not.toBeInTheDocument();
  },
};
export const StartedChatOnPhone: Story = {
  render: () => <StartedChat pending={approval} width={358} />,
};
