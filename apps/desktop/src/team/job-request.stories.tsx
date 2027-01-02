import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, waitFor, within } from "storybook/test";
import type { BotJob } from "@concors/api-client";
import type {
  AgentAnswered,
  AgentInfo,
  AgentPending,
  AgentRequest,
  AnswerSurface,
} from "@concors/protocol";
import { FleetContext, type Source } from "@/machines/fleet-context";
import { TeamContext } from "./state";
import { ids, storyTeam, view } from "./story-fixtures";
import { JobProgress } from "./thread-jobs";

// Every state of a request on a bot's task card (the "Every state of the request" board). The fake
// machine keeps one chat per request and answers as the daemon does: once, by the request's ID.
const state = storyTeam({ current: ids.dm });
if (!state.activeTeam) throw new Error("Missing team fixture");
const at = "2027-01-01T10:20:00.000Z";
const job: BotJob = {
  id: "tidy",
  teamId: state.activeTeam.id,
  roomId: ids.dm,
  threadId: "ask",
  botId: ids.bot,
  hostId: ids.you,
  goal: "Tidy the checkout copy",
  doneWhen: "The checkout tests pass.",
  status: "working",
  progress: "Running the checkout tests.",
  autoContinue: true,
  maxSteps: 3,
  steps: 2,
  createdAt: at,
  updatedAt: at,
  actions: [ids.actionDone],
  machineId: "local",
  projectId: "storefront",
  sessions: ["copy", "cart"],
};
const LONG =
  "pnpm --filter @storefront/checkout exec playwright test e2e/checkout/address.spec.ts e2e/checkout/payment.spec.ts e2e/checkout/review.spec.ts --project=chromium --project=webkit --reporter=line --retries=2 --workers=4";
const approval = (command = "pnpm test checkout", id = "approve"): AgentPending => ({
  id,
  turnId: "turn",
  kind: "approval",
  title: "Allow command execution?",
  summary: command,
  detail: JSON.stringify({ command, cwd: "/projects/storefront" }),
  decisions: ["accept", "decline", "cancel"],
  questions: [],
  actions: [
    { id: "accept", decision: "accept", label: "Allow once" },
    { id: "acceptForSession", decision: "accept", label: "Allow for this session" },
    { id: "decline", decision: "decline", label: "Decline" },
    { id: "cancel", decision: "cancel", label: "Cancel turn" },
  ],
});
const question: AgentPending = {
  id: "wording",
  turnId: "turn",
  kind: "questions",
  title: "Question",
  summary: "",
  detail: "",
  decisions: [],
  questions: [
    {
      id: "pay",
      header: "",
      question: "Which wording should the pay button use?",
      isSecret: false,
      options: [
        { label: "Pay now", description: "Matches the cart page" },
        { label: "Place order", description: "Matches the confirmation email" },
      ],
    },
  ],
};
const plan: AgentPending = {
  ...approval(),
  id: "plan",
  title: "Review plan",
  approvalKind: "plan",
  plan: "1. Rename the button\n2. Run the tests",
};
const chat = (pending: AgentPending[], more: Partial<AgentInfo> = {}): AgentInfo => ({
  id: "copy",
  projectId: "storefront",
  provider: "codex",
  name: "Checkout copy",
  directory: "/projects/storefront",
  model: null,
  turnId: "turn",
  threadId: null,
  status: pending.length ? "needs_input" : "working",
  error: null,
  revision: 0,
  pending,
  attention: pending.length
    ? { kind: "needs_input", id: "needs", createdAt: at, seen: false }
    : null,
  startedAt: at,
  updatedAt: at,
  turnStartedAt: at,
  ...more,
});
const answered = (more: Partial<AgentAnswered>): AgentAnswered => ({
  id: "approve",
  at: "2027-01-01T10:24:00.000Z",
  decision: "accept",
  label: "Allow once",
  ...more,
});

type Reply = "ok" | "fail" | "hang" | "late";
interface Props {
  chats: AgentInfo[];
  status?: BotJob["status"];
  reply?: Reply;
  viewer?: boolean;
  offline?: boolean;
  /** The machine is connected again and has not sent its projects yet. */
  unready?: boolean;
  repliedAt?: string;
  width?: number;
  /** A button outside the card that stops the task, as stopping it from the coding chat would. */
  stoppable?: boolean;
}
const visit = fn();
const sent = fn();

function Card({
  chats: initial,
  status = "working",
  reply = "ok",
  viewer = false,
  offline = false,
  unready = false,
  repliedAt,
  width = 560,
  stoppable = false,
}: Props) {
  const [chats, setChats] = useState(initial);
  const [stopped, stop] = useState(false);
  const settle = (id: string, answer: AgentAnswered) =>
    setChats((all) =>
      all.map((c) =>
        c.pending.some((p) => p.id === id)
          ? {
              ...c,
              status: "working",
              pending: c.pending.filter((p) => p.id !== id),
              answered: [...(c.answered ?? []), answer],
            }
          : c,
      ),
    );
  const requestAgent = async (operation: AgentRequest["operation"]) => {
    if (operation.kind !== "respond") throw new Error("Only answers are sent from this card");
    sent(operation);
    if (reply === "hang") return new Promise<never>(() => undefined);
    if (reply === "fail")
      return {
        outcome: { status: "error", message: "Remove a queued follow-up before answering" },
      };
    const pending = chats.flatMap((c) => c.pending).find((p) => p.id === operation.pendingId);
    const action = pending?.actions?.find((a) => a.id === operation.actionId);
    if (reply === "late") {
      // Someone answered in Tasks first: the daemon refuses this answer, then reports theirs.
      settle(operation.pendingId, answered({ id: operation.pendingId, surface: "tasks" }));
      return {
        outcome: {
          status: "error",
          message: "This request was already answered or is no longer active",
        },
      };
    }
    settle(operation.pendingId, {
      id: operation.pendingId,
      at: "2027-01-01T10:24:00.000Z",
      ...(operation.decision ? { decision: operation.decision } : {}),
      ...(action ? { label: action.label } : {}),
      ...(operation.surface ? { surface: operation.surface as AnswerSurface } : {}),
    });
    return { outcome: { status: "ok" } };
  };
  const ready = { status: offline ? "connecting" : "ready", daemon: { capabilities: [] } };
  const workspace = { epoch: "here", projects: [{ id: "storefront", name: "Storefront" }] };
  const source = {
    host: { machineId: "local", label: "This computer" },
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
    agents: stopped ? chats.map((c) => ({ ...c, pending: [], status: "interrupted" })) : chats,
    // As in the app: nothing on a machine can be changed while its connection is down.
    canEdit: !unready && !offline,
  } as unknown as Source;
  const home = state.home.data;
  if (!home) throw new Error("Missing team home fixture");
  return (
    <TeamContext
      value={{
        ...state,
        user: viewer ? ids.sam : ids.you,
        home: { ...state.home, data: { ...home, botJobs: true, sessionJobs: true } },
      }}
    >
      <FleetContext
        value={{ sources: [source], focused: "local", unavailable: [], visit, report: fn() }}
      >
        <div style={{ width }} className="max-w-[94vw] bg-surface p-ds-3">
          <JobProgress
            job={{ ...job, status: stopped ? "stopped" : status }}
            bot={view.bots.find((b) => b.id === ids.bot)}
            refresh={fn()}
            repliedAt={repliedAt}
          />
          {stoppable && (
            <button type="button" onClick={() => stop(true)}>
              Stop the chat
            </button>
          )}
        </div>
      </FleetContext>
    </TeamContext>
  );
}

const meta: Meta<typeof Card> = {
  title: "Team/Answer in the bot's chat",
  component: Card,
  beforeEach() {
    visit.mockClear();
    sent.mockClear();
  },
};
export default meta;
type Story = StoryObj<typeof Card>;

const card = (canvas: ReturnType<typeof within>) =>
  canvas.findByRole("region", { name: "Allow Codex to run this command?" });

export const Approval: Story = {
  args: { chats: [chat([approval()])] },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    await expect(canvas.getByText("Needs you")).toBeVisible();
    await expect(request.getByText("pnpm test checkout")).toBeVisible();
    await expect(request.getByText("Codex in Storefront")).toBeVisible();
    // Only the one-time pair: a choice that lasts, and cancelling the turn, stay in the chat.
    await expect(request.queryByRole("button", { name: "Allow for this session" })).toBeNull();
    await expect(request.queryByRole("button", { name: "Cancel turn" })).toBeNull();
    // Nothing takes focus, so Enter in the composer can never approve.
    await expect(document.activeElement).toBe(document.body);
    await userEvent.click(request.getByRole("button", { name: "Allow once" }));
    await expect(await canvas.findByText("You allowed once")).toBeVisible();
    await expect(canvas.getByText("Working")).toBeVisible();
    await expect(canvas.getByText("Running the checkout tests.")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Allow once" })).toBeNull();
    await expect(sent).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: "copy",
        pendingId: "approve",
        decision: "accept",
        actionId: "accept",
        surface: "bot",
      }),
    );
  },
};

export const Declined: Story = {
  args: { chats: [chat([approval()])] },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    await userEvent.click(request.getByRole("button", { name: "Decline" }));
    await expect(await canvas.findByText("You declined")).toBeVisible();
    await expect(sent).toHaveBeenCalledWith(
      expect.objectContaining({ decision: "decline", actionId: "decline" }),
    );
  },
};

export const Question: Story = {
  args: { chats: [chat([question])] },
  play: async ({ canvas, userEvent }) => {
    const request = within(
      await canvas.findByRole("region", { name: "Which wording should the pay button use?" }),
    );
    const confirm = request.getByRole("button", { name: "Confirm" });
    await expect(confirm).toBeDisabled();
    await userEvent.click(request.getByRole("radio", { name: /Place order/ }));
    await userEvent.click(confirm);
    await expect(await canvas.findByText("You answered")).toBeVisible();
    await expect(sent).toHaveBeenCalledWith(
      expect.objectContaining({ pendingId: "wording", answers: { pay: ["Place order"] } }),
    );
  },
};

export const Sending: Story = {
  args: { chats: [chat([approval()])], reply: "hang" },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    await userEvent.click(request.getByRole("button", { name: "Allow once" }));
    const sending = await request.findByRole("button", { name: "Sending" });
    await expect(sending).toBeDisabled();
    await expect(request.getByRole("button", { name: "Decline" })).toBeDisabled();
    await expect(sent).toHaveBeenCalledOnce();
  },
};

export const CouldNotSend: Story = {
  args: { chats: [chat([approval()])], reply: "fail" },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    await userEvent.click(request.getByRole("button", { name: "Allow once" }));
    await expect(await request.findByRole("alert")).toHaveTextContent(
      "Not sent. Remove a queued follow-up before answering. Try again.",
    );
    // Nothing was approved: the request is still open, and can be answered again.
    await expect(canvas.getByText("Needs you")).toBeVisible();
    await waitFor(() => expect(request.getByRole("button", { name: "Allow once" })).toBeEnabled());
  },
};

export const AnsweredSomewhereElse: Story = {
  args: { chats: [chat([], { answered: [answered({ surface: "tasks" })] })] },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Allowed once")).toBeVisible();
    await expect(canvas.getByText(/in Tasks/)).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Allow once" })).toBeNull();
  },
};

export const TooLate: Story = {
  args: { chats: [chat([approval()])], reply: "late" },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    await userEvent.click(request.getByRole("button", { name: "Decline" }));
    await expect(await canvas.findByText("Already allowed once")).toBeVisible();
    await expect(canvas.getByText("Your answer was not sent.")).toBeVisible();
  },
};

export const MessageIsNotAnAnswer: Story = {
  args: { chats: [chat([approval()])], repliedAt: "2027-01-01T10:23:00.000Z" },
  play: async ({ canvas }) => {
    const request = within(await card(canvas));
    await expect(request.getByText("Still waiting. Choose an answer below.")).toBeVisible();
    await expect(request.getByRole("button", { name: "Allow once" })).toBeEnabled();
    await expect(sent).not.toHaveBeenCalled();
  },
};

export const OnlyInTheChat: Story = {
  args: { chats: [chat([plan])] },
  play: async ({ canvas, userEvent }) => {
    const request = within(
      await canvas.findByRole("region", { name: "Codex has a plan to review" }),
    );
    await expect(request.queryByRole("button", { name: /Allow|Approve|Decline/ })).toBeNull();
    await userEvent.click(request.getByRole("button", { name: "Open chat" }));
    await expect(visit).toHaveBeenCalledWith(expect.anything(), { kind: "agent", id: "copy" });
  },
};

export const ReadButNotAnswer: Story = {
  args: { chats: [chat([approval()])], status: "needs_input", viewer: true },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Waiting for Riley Park")).toBeVisible();
    await expect(canvas.getByText("Only Riley Park can answer")).toBeVisible();
    // The request is private to its host: a reader sees neither the command nor an answer.
    await expect(canvas.queryByText("pnpm test checkout")).toBeNull();
    await expect(canvas.queryByRole("button")).toBeNull();
  },
};

export const LongCommand: Story = {
  args: { chats: [chat([approval(LONG)])] },
  play: async ({ canvas, userEvent }) => {
    const request = within(await card(canvas));
    const more = await request.findByRole("button", { name: "Show full command" });
    await expect(request.getByRole("button", { name: "Allow once" })).toBeVisible();
    await userEvent.click(more);
    await expect(request.getByRole("button", { name: "Show less" })).toBeVisible();
    await expect(request.getByRole("button", { name: "Allow once" })).toBeVisible();
  },
};

export const TwoChatsWaiting: Story = {
  args: {
    chats: [
      chat([approval()]),
      chat([approval("pnpm test cart", "cart-approve")], { id: "cart", name: "Cart totals" }),
    ],
  },
  play: async ({ canvas, userEvent }) => {
    const first = within(await card(canvas));
    await expect(first.getByText("Checkout copy")).toBeVisible();
    await expect(canvas.getByText("pnpm test cart")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Review" }));
    const second = within(await card(canvas));
    await expect(second.getByText("Cart totals")).toBeVisible();
    // The answer goes only to the request whose card it was pressed on.
    await userEvent.click(second.getByRole("button", { name: "Allow once" }));
    await waitFor(() =>
      expect(sent).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: "cart", pendingId: "cart-approve" }),
      ),
    );
    await expect(
      within(await card(canvas)).getByRole("button", { name: "Allow once" }),
    ).toBeEnabled();
  },
};

export const ChatWasStopped: Story = {
  args: { chats: [chat([approval()])], stoppable: true },
  play: async ({ canvas, userEvent }) => {
    await card(canvas);
    await userEvent.click(canvas.getByRole("button", { name: "Stop the chat" }));
    await expect(
      await canvas.findByText("Checkout copy was stopped before this was answered"),
    ).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Allow once" })).toBeNull();
    await expect(canvas.getByRole("button", { name: "Open chat" })).toBeVisible();
  },
};

export const Loading: Story = {
  args: { chats: [chat([], { status: "needs_input" })] },
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("Loading the request")).toBeInTheDocument();
    await expect(canvas.getByText("Needs you")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Open chat" })).toBeVisible();
  },
};

export const Offline: Story = {
  args: { chats: [chat([approval()])], offline: true },
  play: async ({ canvas }) => {
    const request = within(await card(canvas));
    await expect(request.getByText("Offline. Reconnect to answer.")).toBeVisible();
    await expect(request.queryByText(/not answer for it/)).toBeNull();
    await expect(request.getByRole("button", { name: "Allow once" })).toBeDisabled();
    await expect(request.getByRole("button", { name: "Decline" })).toBeDisabled();
  },
};

// The machine answers again before it has sent its projects: still away, not a chat to only read.
export const Reconnected: Story = {
  args: { chats: [chat([approval()])], unready: true },
  play: async (context) => {
    await Offline.play?.(context);
  },
};

export const Phone: Story = {
  args: { chats: [chat([approval()])], width: 358 },
  play: async ({ canvas }) => {
    const request = within(await card(canvas));
    // Two full-width answers; Open chat is the arrow at the card's top right.
    const allow = request.getByRole("button", { name: "Allow once" });
    const decline = request.getByRole("button", { name: "Decline" });
    await expect(Math.abs(allow.offsetWidth - decline.offsetWidth)).toBeLessThan(2);
    await expect(allow.offsetWidth).toBeGreaterThan(120);
    const open = request.getByRole("button", { name: "Open chat" });
    await expect(open.textContent).toBe("");
  },
};

export const PhoneQuestion: Story = { args: { chats: [chat([question])], width: 358 } };
export const PhoneLongCommand: Story = { args: { chats: [chat([approval(LONG)])], width: 358 } };
