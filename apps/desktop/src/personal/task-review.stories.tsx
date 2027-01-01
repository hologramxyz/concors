import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, screen, spyOn, waitFor, within } from "storybook/test";
import type { DaemonConnection } from "@concors/daemon-client";
import {
  BOT_JOB_CAPABILITY,
  QUEUED_COMPLETION_CAPABILITY,
  type AgentInfo,
  type SupervisorBrief,
} from "@concors/protocol";
import { FleetContext, type Source } from "@/machines/fleet-context";
import { HostJobsContext } from "@/team/host-jobs";
import { HostSharesContext } from "@/team/sharing";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { api } from "@/auth/api";
import { apiCache } from "@/data/api-resource";
import { storyTeam, view } from "@/team/story-fixtures";
import { TeamContext } from "@/team/state";
import type { TaskOrigin } from "./task-labels";
import { TaskCard } from "./task-card";
import { TaskDialog } from "./task-dialog";
import { reviewKey } from "./task-review";
import { groupForStage, type PersonalTask } from "./work";

const meta: Meta = {
  title: "Personal/Task review",
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <TeamContext.Provider value={storyTeam()}>
        <Story />
      </TeamContext.Provider>
    ),
  ],
};
export default meta;

const updatedAt = "2026-12-20T10:00:00Z";
const now = Date.parse(updatedAt) + 120_000;
const agent: AgentInfo = {
  id: "review",
  name: "Review channel invites",
  provider: "codex",
  projectId: "concors",
  directory: "/concors",
  model: null,
  turnId: "turn",
  threadId: null,
  status: "done",
  error: null,
  revision: 0,
  pending: [],
  attention: { kind: "done", id: "reviewed", createdAt: updatedAt, seen: false },
  startedAt: updatedAt,
  updatedAt,
  turnStartedAt: null,
};

interface Sample {
  task: PersonalTask & { origin?: TaskOrigin };
  brief?: SupervisorBrief;
}
const samples: Sample[] = [
  {
    task: {
      agent: {
        ...agent,
        id: "queue",
        attention: null,
        queuePaused: true,
        queue: [
          {
            id: "follow-up",
            text: "Recheck staging after the deploy",
            queuedAt: updatedAt,
            attachments: [],
          },
        ],
      },
      title: "Staging checks",
      project: "Website",
      stage: "Needs you",
    },
    brief: { sessionId: "queue", turnId: agent.turnId, prompt: "Check staging", reply: "" },
  },
  {
    task: {
      agent: {
        ...agent,
        id: "tests",
        status: "needs_input",
        attention: null,
        pending: [
          {
            id: "approve",
            turnId: "turn",
            kind: "approval",
            title: "Allow command execution?",
            summary: "pnpm test",
            detail: JSON.stringify({ command: "pnpm test" }),
            decisions: ["accept", "decline"],
            questions: [],
            actions: [
              { id: "accept", decision: "accept", label: "Allow once" },
              { id: "decline", decision: "decline", label: "Decline" },
            ],
          },
        ],
      },
      title: "Run the test suite",
      project: "Concors",
      stage: "Needs you",
    },
    brief: {
      sessionId: "tests",
      turnId: agent.turnId,
      prompt: "Check that the tests pass.",
      reply: "",
    },
  },
  {
    task: { agent, title: agent.name, project: "Concors", stage: "Ready for review" },
    brief: {
      sessionId: agent.id,
      turnId: agent.turnId,
      prompt: "Check the channel invitation flow.",
      reply: "An expired invite opens a blank page. The other four invitation tests passed.",
      task: {
        title: "Expired channel invites",
        oneLiner: "Choose what visitors should see when their invite expires.",
        summary: "**Expired links open a blank page.** Four other invitation tests passed.",
      },
      nextSteps: [
        {
          id: "fix",
          label: "Handle expired invites",
          reply: "Show a clear message and let the visitor request a new link.",
        },
        {
          id: "test",
          label: "Add a regression test",
          reply: "Write a failing test for an expired channel invite.",
        },
      ],
      recommendedStepId: "fix",
    },
  },
  {
    task: {
      agent: { ...agent, id: "notes", attention: null },
      title: "Draft release notes",
      project: "Concors",
      stage: "Done",
    },
    brief: {
      sessionId: "notes",
      turnId: agent.turnId,
      prompt: "Summarize the channel updates.",
      reply: "The release notes now cover channel invitations and private bot conversations.",
    },
  },
];

const report = {
  task: {
    agent,
    title: "Campaign review",
    project: "Marketing",
    stage: "Done" as const,
  },
  brief: {
    sessionId: agent.id,
    turnId: agent.turnId,
    prompt: "Review the last day of campaign activity.",
    reply: [
      "**Campaign review for Sunday**",
      "",
      "- Four scheduled reviews covered 32 ads.",
      "- No receipt was found. Delivery remains unverified.",
      "- **Correction needed.** At $60 spent and a $15 target, four sign-ups are required.",
    ].join("\n"),
  },
};

// Keep the real task controls and replace only the transport. A preview must never contact an agent.
function TaskReview({
  list,
  initial,
  source,
}: {
  list: boolean;
  initial?: Sample;
  source?: Source;
}) {
  const [active, setActive] = useState(initial);
  const rows = initial ? [initial] : samples;
  const [receipt, record] = useState("");
  const [connection] = useState(
    () =>
      ({
        state: { status: "ready", daemon: { capabilities: ["agent-attention", "agent-queue"] } },
        onAgent: () => () => undefined,
        subscribe: () => () => undefined,
        subscribeWorkspace: () => () => undefined,
        requestAgent: async (op: { kind: string; text?: string; decision?: string }) => {
          if (op.kind !== "read") {
            record(
              op.text ??
                (op.kind === "seen"
                  ? "Dismissed"
                  : op.decision === "accept"
                    ? "Allowed once"
                    : "Declined"),
            );
            setActive(undefined);
          }
          return { outcome: { status: "ok" } };
        },
      }) as unknown as DaemonConnection,
  );
  const key = active ? reviewKey(active.task) : "";
  const open = () => record("Open chat would take you to the project conversation.");
  return (
    <TerminalConnectionContext.Provider value={connection}>
      <main className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-ds-4 p-ds-6">
        <h1 className="ds-page-title">Task review</h1>
        <p className="text-ui text-fg-secondary">
          Open a sample task. Replies and approvals stay in this preview.
        </p>
        <div
          className={
            list
              ? "@container grid gap-ds-3"
              : "grid items-start gap-ds-4 md:grid-cols-2 xl:grid-cols-4"
          }
        >
          {rows.map((sample, index) => (
            <section key={sample.task.agent.id} className="grid min-w-0 gap-ds-2">
              {(!list || sample.task.stage !== rows[index - 1]?.task.stage) && (
                <h2 className="text-ui font-medium">{groupForStage[sample.task.stage]}</h2>
              )}
              <TaskCard
                task={sample.task}
                brief={sample.brief}
                list={list}
                showMachine={false}
                projectImage={null}
                now={now}
                canEdit
                open={open}
                review={() => {
                  record("");
                  setActive(sample);
                }}
              />
            </section>
          ))}
        </div>
        <output className="text-ui text-fg-secondary">
          {receipt && (
            <>
              <strong>Simulated action</strong> {receipt}
            </>
          )}
        </output>
        {active && (
          <TaskDialog
            active={{ ...active.task, source }}
            keys={[key]}
            open={open}
            onDelivered={() => undefined}
            review={{ key, following: [] }}
            setReview={() => setActive(undefined)}
            briefs={active.brief && new Map([[active.task.agent.id, active.brief]])}
            projectImage={null}
            now={now}
            canEdit
          />
        )}
      </main>
    </TerminalConnectionContext.Provider>
  );
}

export const Board: StoryObj = {
  render: () => <TaskReview list={false} />,
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getByText("Choose what visitors should see when their invite expires."),
    ).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /Expired channel invites/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await expect(dialog.getByText("Expired links open a blank page.").tagName).toBe("STRONG");
    await expect(
      await dialog.findByRole("button", { name: "Handle expired invites" }),
    ).toBeEnabled();
    await expect(canvas.getByRole("status", { hidden: true })).toBeEmptyDOMElement();
    await userEvent.click(dialog.getByRole("button", { name: "Add a regression test" }));
    await waitFor(() =>
      expect(canvas.getByRole("status")).toHaveTextContent(
        "Write a failing test for an expired channel invite.",
      ),
    );
    await userEvent.click(canvas.getByRole("button", { name: /Draft release notes/ }));
    const followUp = within(await screen.findByRole("dialog"));
    await expect(followUp.queryByRole("radiogroup")).toBeNull();
    await userEvent.click(followUp.getByRole("button", { name: "Close task" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};
export const List: StoryObj = {
  render: () => <TaskReview list />,
  play: async ({ canvas, userEvent }) => {
    await expect(
      canvas.getByText("Decide whether to send “Recheck staging after the deploy”"),
    ).toBeVisible();
    await expect(canvas.getByText("Website")).toBeVisible();
    await expect(canvas.getByText("Decide whether to run “pnpm test”")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: /Staging checks/ }));
    const paused = within(await screen.findByRole("dialog"));
    await userEvent.click(paused.getByRole("button", { name: "Review queue" }));
    await waitFor(() => expect(paused.getByText("Recheck staging after the deploy")).toBeVisible());
    await userEvent.click(paused.getByRole("button", { name: "Hide queue" }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: /Run the test suite/ }));
    const dialog = within(await screen.findByRole("dialog"));
    await expect(dialog.getByRole("button", { name: "Allow once" })).toBeEnabled();
    await expect(dialog.getByRole("button", { name: "Decline" })).toBeEnabled();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  },
};

export const Report: StoryObj = {
  render: () => <TaskReview list initial={report} />,
  play: async ({ canvas, userEvent }) => {
    const dialog = within(await screen.findByRole("dialog"));
    await expect(dialog.queryByRole("listitem")).toBeNull();
    await expect(dialog.getByText(/Delivery remains unverified/)).toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Show details" }));
    await expect(dialog.getByText("Campaign review for Sunday").tagName).toBe("STRONG");
    await expect(dialog.getAllByRole("listitem")).toHaveLength(3);
    await expect(dialog.getByText("Correction needed.").tagName).toBe("STRONG");
    const draft = dialog.getByLabelText<HTMLTextAreaElement>("Message this session");
    await expect(dialog.queryByRole("group", { name: "Next steps" })).toBeNull();
    await expect(
      dialog.queryByRole("button", { name: /Verify delivery|Check the correction/ }),
    ).toBeNull();
    await expect(draft).toHaveValue("");
    await expect(canvas.getByRole("status", { hidden: true })).toBeEmptyDOMElement();
  },
};

export const InterruptedWithoutBrief: StoryObj = {
  render: () => (
    <TaskReview
      list
      initial={{
        task: {
          agent: {
            ...agent,
            provider: "antigravity",
            engine: "acp",
            status: "interrupted",
            attention: null,
            turnId: null,
          },
          title: agent.name,
          project: "Concors",
          stage: "Needs you",
        },
      }}
    />
  ),
  play: async ({ canvas, userEvent }) => {
    const dialog = within(await screen.findByRole("dialog"));
    await waitFor(() =>
      expect(dialog.getByRole("heading", { name: "Tell the agent where to resume" })).toBeVisible(),
    );
    await expect(dialog.getByText(/Work stopped\./)).toBeVisible();
    await expect(dialog.queryByText("Last update")).toBeNull();
    await expect(dialog.getByText(agent.name)).toBeVisible();
    const draft = dialog.getByLabelText<HTMLTextAreaElement>("Message this session");
    await expect(dialog.queryByRole("button", { name: /Check progress|Plan restart/ })).toBeNull();
    await expect(draft).toHaveValue("");
    await userEvent.type(draft, "Resume from the last passing test.");
    await expect(canvas.getByRole("status", { hidden: true })).toBeEmptyDOMElement();
    const message = draft.value;
    await userEvent.click(dialog.getByRole("button", { name: "Send to session" }));
    await waitFor(() => expect(canvas.getByRole("status")).toHaveTextContent(message));
  },
};

export const LongReview: StoryObj = {
  render: () => (
    <TaskReview
      list
      initial={{
        task: {
          agent: { ...agent, provider: "claude" },
          title: "Webhook event",
          project: "Cook",
          origin: { label: "agent-box", local: false, project: "Cook" },
          stage: "Done",
        },
        brief: {
          sessionId: agent.id,
          turnId: agent.turnId,
          prompt: "Review incoming requests.",
          reply: [
            "Two requests came through the same automated channel. I couldn’t verify who sent them, so I haven’t written or sent anything.",
            "",
            "**Decisions**",
            "- **1. Should I draft the two new scripts?**",
            "  - The request calls for short videos aimed at first-time builders.",
            "  - The examples use different introductions.",
            "    - The first begins with a question.",
            "    - The second starts with an invitation.",
            "  - The destination has not been verified.",
            "  - A draft can be reviewed here before deciding whether to share it.",
            "- **2. Should I also draft the three scripts requested earlier?**",
            "  - These were requested before the new examples arrived.",
            "  - The same sender name appears on both messages.",
            "  - No identity check was supplied.",
            "  - The earlier request does not specify a deadline.",
          ].join("\n"),
        },
      }}
    />
  ),
  play: async ({ userEvent }) => {
    const element = await screen.findByRole("dialog");
    const dialog = within(element);
    await waitFor(() => expect(dialog.getByRole("button", { name: "Open chat" })).toBeVisible());
    await expect(dialog.queryByText("Ready for review")).toBeNull();
    await expect(dialog.getByText("agent-box")).toBeVisible();
    await expect(dialog.getByText("Claude Code")).toBeVisible();
    await expect(dialog.getByText(/Should I also draft/)).toBeVisible();
    await expect(dialog.queryByRole("listitem")).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Show details" }));
    await expect(dialog.getAllByRole("listitem").length).toBeGreaterThan(10);
    await expect(element.offsetHeight).toBeLessThanOrEqual(Math.min(640, window.innerHeight * 0.8));
    await expect(dialog.queryByRole("button", { name: "Dismiss" })).toBeNull();
    await userEvent.click(dialog.getByRole("button", { name: "Show less" }));
    await expect(dialog.queryByRole("listitem")).toBeNull();
  },
};

// A machine that can run bot jobs, holding the task's chat. Nothing on it runs.
const ready = {
  status: "ready",
  daemon: { capabilities: [BOT_JOB_CAPABILITY, QUEUED_COMPLETION_CAPABILITY] },
};
const workspace = { epoch: "here", projects: [{ id: agent.projectId, name: "Concors" }] };
const machine = {
  host: { machineId: "local", label: "This computer" },
  connection: { state: ready, workspace, transport: { state: ready, workspace } },
  agents: [agent],
  canEdit: true,
} as unknown as Source;
const team = storyTeam();
const scout = view.bots[0];
if (!scout) throw new Error("Missing bot fixture");
const bots = [
  scout,
  { ...scout, id: "00000000-0000-4000-8000-0000000000f1", name: "reviewer" },
  // A connected bot runs in its own app, so it cannot be given a chat on this machine.
  {
    ...scout,
    id: "00000000-0000-4000-8000-0000000000f2",
    name: "Devin",
    externalProvider: "devin",
  },
] as typeof view.bots;

export const OwnerMenu: StoryObj = {
  render: () => (
    <TeamContext.Provider
      value={{ ...team, data: { ...team.data, data: { ...view, bots } } } as typeof team}
    >
      <FleetContext
        value={{
          sources: [machine],
          focused: "local",
          unavailable: [],
          visit: () => undefined,
          report: () => undefined,
        }}
      >
        <HostSharesContext value={{ shares: [], stop: () => Promise.resolve() }}>
          <HostJobsContext value={{ requestedAt: now, data: [], refresh: () => Promise.resolve() }}>
            <TaskReview list initial={report} source={machine} />
          </HostJobsContext>
        </HostSharesContext>
      </FleetContext>
    </TeamContext.Provider>
  ),
  play: async ({ userEvent }) => {
    const dialog = within(await screen.findByRole("dialog"));
    await userEvent.click(await dialog.findByRole("button", { name: "Owner Codex" }));
    const menu = within(await screen.findByRole("menu"));
    await waitFor(() => expect(menu.getByText("Assign to bot")).toBeVisible());
    await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "scout",
      "reviewer",
    ]);
    await userEvent.click(menu.getByRole("menuitem", { name: "reviewer" }));
    const form = within(await screen.findByRole("dialog", { name: "Assign to bot" }));
    await expect(form.getByRole("combobox", { name: "Assign to" })).toHaveTextContent("reviewer");
    await expect(form.getByRole("textbox", { name: "Goal" })).toHaveValue("Campaign review");
    await userEvent.click(form.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(dialog.getByRole("button", { name: "Owner Codex" })).toHaveFocus());
  },
};

// The person's own Tasks, with a Devin and a Grok Bot connected and no machine able to run a job.
const personalSpace = { id: "00000000-0000-4000-8000-0000000000a0", name: "Personal" };
const room = view.rooms[0];
if (!room) throw new Error("Missing room fixture");
const connectedBot = (n: number, name: string, mark: "devin" | "grok-bot") => ({
  bot: {
    ...scout,
    id: "00000000-0000-4000-8000-0000000000c" + n,
    name,
    owner: team.user,
    canDm: true,
    externalProvider: mark,
    appearance: { mark },
  },
  room: {
    ...room,
    id: "00000000-0000-4000-8000-0000000000d" + n,
    kind: "dm",
    bots: ["00000000-0000-4000-8000-0000000000c" + n],
  },
});
const connected = [
  connectedBot(1, "Devin", "devin"),
  connectedBot(2, "Grok Bot", "grok-bot"),
  connectedBot(3, "Old Grok", "grok-bot"),
  connectedBot(4, "Quiet Grok", "grok-bot"),
];
const personalView = {
  ...view,
  bots: connected.map((c) => c.bot),
  rooms: connected.map((c) => c.room),
} as typeof view;

export const SendToConnectedBot: StoryObj = {
  render: () => (
    <TeamContext.Provider
      value={
        {
          ...team,
          activeTeam: undefined,
          solo: { ...personalSpace, owner: team.user },
          soloData: { ...team.soloData, data: personalView },
        } as unknown as typeof team
      }
    >
      <TaskReview list initial={report} source={machine} />
    </TeamContext.Provider>
  ),
  play: async ({ userEvent }) => {
    const ready = {
      state: "ready",
      sessionUrl: null,
      detail: null,
      replyState: "verified",
    } as const;
    const lost = { ...ready, state: "disconnected" } as const;
    const quiet = { ...ready, replyState: "off" } as const;
    const read = spyOn(api, "teamRoom").mockImplementation((_, id) =>
      Promise.resolve({
        external:
          id === connected[2]?.room.id ? lost : id === connected[3]?.room.id ? quiet : ready,
        messages: [],
      } as never),
    );
    const sent = spyOn(api, "sendTeamMessage").mockResolvedValue({ id: "sent" });
    const kept = spyOn(api, "grokTasks").mockResolvedValue({ tasks: [] });
    // The chats may have been read before the stand-in above was in place.
    apiCache().invalidate(
      "connected-chats:" + personalSpace.id + ":" + connected.map((c) => c.room.id).join(","),
    );
    try {
      const dialog = within(await screen.findByRole("dialog"));
      const owner = () => dialog.findByRole("button", { name: "Owner Codex" });
      await userEvent.click(await owner());
      const menu = within(await screen.findByRole("menu"));
      await waitFor(() => expect(menu.getByText("Send to")).toBeVisible());
      // No machine here can run a bot job, so only the connected bots are offered.
      await expect(menu.queryByText("Assign to bot")).toBeNull();
      // One Grok Bot has lost its connection and one has no replies set up, so its work would
      // never show in Tasks: neither is offered.
      await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
        "Devin",
        "Grok Bot",
      ]);
      await userEvent.click(menu.getByRole("menuitem", { name: "Grok Bot" }));
      const form = within(await screen.findByRole("dialog", { name: "Send to Grok Bot" }));
      const goal = form.getByRole("textbox", { name: "Goal" });
      await expect(goal).toHaveValue("Campaign review");
      await waitFor(() => expect(form.getByText(/Only this text goes to Grok Bot/)).toBeVisible());
      await userEvent.click(form.getByRole("button", { name: "Cancel" }));
      await waitFor(async () => expect(await owner()).toHaveFocus());
      await expect(sent).not.toHaveBeenCalled();

      await userEvent.click(await owner());
      await userEvent.click(await screen.findByRole("menuitem", { name: "Devin" }));
      const devin = within(await screen.findByRole("dialog", { name: "Send to Devin" }));
      const send = devin.getByRole("button", { name: "Send to Devin" });
      await waitFor(() => expect(send).toBeEnabled());
      // Devin's service refuses the message: the server says so in the chat, as the bot. The form
      // stays open with the reason and the text, and the next send is a new message.
      read.mockImplementation(() => {
        const id = sent.mock.calls.at(-1)?.[2].id;
        const messages = [
          { id, botId: null, text: "Campaign review" },
          { id: "refusal", botId: connected[0]?.bot.id, text: "Devin returned 404." },
        ];
        return Promise.resolve({ external: ready, messages } as never);
      });
      await userEvent.click(send);
      await waitFor(() => expect(devin.getByText("Devin returned 404.")).toBeVisible());
      await expect(devin.getByRole("textbox", { name: "Goal" })).toHaveValue("Campaign review");
      const refused = sent.mock.calls.at(-1)?.[2].id;
      read.mockResolvedValue({ external: ready, messages: [] } as never);
      await userEvent.click(send);
      await waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
      await expect(sent.mock.calls.at(-1)?.[2].id).not.toBe(refused);
      await waitFor(() =>
        expect(sent).toHaveBeenCalledWith(
          personalSpace.id,
          connected[0]?.room.id,
          expect.objectContaining({ text: "Campaign review", binding: null, external: "devin" }),
        ),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Send to Devin" })).toBeNull(),
      );

      // A Grok Bot answers in the same chat, so its answer after the message is not a refusal:
      // the server still holds the request, and the form closes.
      const grok = connected[1]?.bot.id ?? "";
      kept.mockImplementation(() =>
        Promise.resolve({
          tasks: [{ id: sent.mock.calls.at(-1)?.[2].id + ":" + grok }],
        } as never),
      );
      read.mockImplementation(() => {
        const id = sent.mock.calls.at(-1)?.[2].id;
        const messages = [
          { id, botId: null, text: "Campaign review" },
          { id: "answer", botId: grok, text: "Here is the review." },
        ];
        return Promise.resolve({ external: ready, messages } as never);
      });
      await userEvent.click(await owner());
      await userEvent.click(await screen.findByRole("menuitem", { name: "Grok Bot" }));
      const again = within(await screen.findByRole("dialog", { name: "Send to Grok Bot" }));
      const sendGrok = again.getByRole("button", { name: "Send to Grok Bot" });
      await waitFor(() => expect(sendGrok).toBeEnabled());
      await userEvent.click(sendGrok);
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Send to Grok Bot" })).toBeNull(),
      );
      await expect(sent).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ external: "grok-bot" }),
      );

      // The service does not answer in time: the server holds the request but cannot confirm
      // delivery, so the form stays open and says so instead of closing.
      await userEvent.click(await owner());
      await userEvent.click(await screen.findByRole("menuitem", { name: "Grok Bot" }));
      const slow = within(await screen.findByRole("dialog", { name: "Send to Grok Bot" }));
      const sendSlow = slow.getByRole("button", { name: "Send to Grok Bot" });
      await waitFor(() => expect(sendSlow).toBeEnabled());
      const calls = sent.mock.calls.length;
      read.mockImplementation(() => {
        const id = sent.mock.calls.length > calls ? sent.mock.calls.at(-1)?.[2].id : "none";
        const messages = [
          { id, botId: null, text: "Campaign review" },
          { id: "receipt", botId: grok, text: "Delivery is unconfirmed." },
        ];
        const external = id === "none" ? ready : { ...ready, state: "uncertain" };
        return Promise.resolve({ external, messages } as never);
      });
      await userEvent.click(sendSlow);
      await waitFor(() => expect(slow.getByText("Delivery is unconfirmed.")).toBeVisible());
      await expect(slow.getByRole("textbox", { name: "Goal" })).toHaveValue("Campaign review");
      await waitFor(() => expect(sendSlow).toBeDisabled());
    } finally {
      kept.mockRestore();
      read.mockRestore();
      sent.mockRestore();
    }
  },
};
