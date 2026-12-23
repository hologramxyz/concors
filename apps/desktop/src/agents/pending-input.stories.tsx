import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { AgentPending } from "@concors/protocol";
import { PendingInput } from "./pending-input";

/**
 * The question card above the chat's composer, which pages (`paged`), beside the stacked card the
 * Needs you dialog and a bot's page keep. The play functions are the paging's specs: answers kept
 * while paging, a single pick moving on, the last one sending every answer at once.
 */
const meta: Meta<typeof PendingInput> = {
  title: "Agents/Question card",
  component: PendingInput,
  decorators: [
    (Story) => (
      <div className="w-[640px] max-w-[calc(100vw-32px)]">
        <Story />
      </div>
    ),
  ],
  args: { disabled: false, onRespond: fn(async () => undefined) },
};
export default meta;
type Story = StoryObj<typeof meta>;

const base = {
  id: "pending",
  turnId: "turn",
  kind: "questions",
  title: "Codex needs your input",
  summary: "",
  detail: "",
  decisions: ["decline", "cancel"],
} satisfies Omit<AgentPending, "questions">;

const three: AgentPending = {
  ...base,
  questions: [
    {
      id: "store",
      header: "Storage",
      question: "Where should drafts be kept?",
      isSecret: false,
      options: [
        { label: "In the project (Recommended)", description: "Saved beside the code" },
        { label: "On this computer", description: "Kept out of version control" },
      ],
    },
    {
      id: "checks",
      header: "Checks",
      question: "Which checks should run?",
      isSecret: false,
      multiSelect: true,
      options: [
        { label: "Unit tests", description: "Run the focused suite" },
        { label: "Type check", description: "Verify types" },
        { label: "Lint", description: "Check style" },
      ],
    },
    {
      id: "notes",
      header: "Notes",
      question: "Anything else to keep in mind?",
      isSecret: false,
      required: false,
      options: [],
    },
  ],
};

const single: AgentPending = {
  ...base,
  questions: [
    {
      id: "color",
      header: "Color",
      question: "Which color?",
      isSecret: false,
      options: [
        { label: "Blue", description: "Use blue" },
        { label: "Neutral", description: "Use a neutral palette" },
      ],
    },
  ],
};

const card = (canvas: HTMLElement) =>
  within(canvas).getByRole("region", { name: "Codex needs your input" });

export const FirstOfThree: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.getByRole("button", { name: "Previous question" })).toBeDisabled();
    // Required and unanswered: the next arrow waits, and there is no button.
    await expect(region.getByRole("button", { name: "Next question" })).toBeDisabled();
    await expect(region.getByRole("button", { name: "Dismiss" })).toBeEnabled();
    await expect(region.queryByRole("button", { name: "Cancel turn" })).toBeNull();
    await expect(
      region.queryByRole("button", { name: /^(Next|Skip|Submit answers?)$/ }),
    ).toBeNull();
    const recommended = region.getByRole("radio", { name: /In the project\s*Recommended/ });
    // Only marked, never chosen for the person.
    await expect(recommended).not.toBeChecked();
    await expect(region.queryByText(/\(Recommended\)/)).toBeNull();
    await expect(region.getByRole("radio", { name: /Something else/ })).toBeVisible();
  },
};

export const PagingKeepsAnswers: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    // A single pick moves on after its beat.
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await waitFor(() => expect(region.getByText("0 selected")).toBeVisible());
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("checkbox", { name: /Lint/ }));
    await waitFor(() => expect(region.getByText("2 selected")).toBeVisible());
    // Back and forth: the pick and the checks are still there.
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.getByRole("radio", { name: /On this computer/ })).toBeChecked();
    await userEvent.click(region.getByRole("button", { name: "Next question" }));
    await expect(region.getByRole("checkbox", { name: /Unit tests/ })).toBeChecked();
    await expect(region.getByRole("checkbox", { name: /Lint/ })).toBeChecked();
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    // The last one is optional and empty: Skip, which sends every answer at once.
    await expect(region.queryByRole("button", { name: "Submit answers" })).toBeNull();
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await expect(args.onRespond).toHaveBeenCalledTimes(1);
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: { store: ["On this computer"], checks: ["Unit tests", "Lint"], notes: [] },
    });
  },
};

export const TypedAnswerSubmits: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /In the project/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await userEvent.click(region.getByRole("checkbox", { name: /Type check/ }));
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    const box = region.getByRole("textbox", { name: "Anything else to keep in mind?" });
    await userEvent.type(box, "  Keep the API stable  ");
    await expect(region.queryByRole("button", { name: "Skip" })).toBeNull();
    await userEvent.click(region.getByRole("button", { name: "Submit answers" }));
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: {
        store: ["In the project (Recommended)"],
        checks: ["Type check"],
        notes: ["Keep the API stable"],
      },
    });
  },
};

export const SomethingElseOpen: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /Something else/ }));
    const box = region.getByRole("textbox", { name: "Other answer: Where should drafts be kept?" });
    await expect(box).toHaveFocus();
    await userEvent.type(box, "In a shared folder");
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.getByRole("button", { name: "Next" })).toBeEnabled();
  },
};

export const LastQuestionSkip: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /In the project/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await waitFor(() => expect(region.getByRole("button", { name: "Skip" })).toBeVisible());
    await expect(region.getByRole("button", { name: "Next question" })).toBeDisabled();
  },
};

export const SingleQuestion: Story = {
  args: { paged: true, pending: single },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await expect(region.queryByText(/of 1/)).toBeNull();
    await expect(region.queryByRole("button", { name: "Next question" })).toBeNull();
    await expect(region.getByRole("button", { name: "Dismiss" })).toBeVisible();
    await expect(
      region.queryByRole("button", { name: /^(Next|Skip|Submit answers?)$/ }),
    ).toBeNull();
  },
};

export const SinglePickSubmits: Story = {
  args: { paged: true, pending: single },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    // The last pick sends the answer.
    await userEvent.click(region.getByRole("radio", { name: /Neutral/ }));
    await waitFor(() =>
      expect(args.onRespond).toHaveBeenCalledWith({ answers: { color: ["Neutral"] } }),
    );
  },
};

export const KeysAndDismiss: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /In the project/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    // Keys: a letter picks its row, Up and Down only move between rows.
    await userEvent.keyboard("b");
    await expect(region.getByRole("checkbox", { name: /Type check/ })).toBeChecked();
    await userEvent.keyboard("{ArrowDown}");
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await userEvent.keyboard("b");
    await expect(region.getByRole("checkbox", { name: /Type check/ })).not.toBeChecked();
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await userEvent.click(region.getByRole("button", { name: "Dismiss" }));
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "decline" });
  },
};

/** Without `paged`, as the Needs you dialog and a bot's page show it: the stacked card. */
export const StackedUnchanged: Story = {
  args: { pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await expect(region.getByRole("heading", { name: "Codex needs your input" })).toBeVisible();
    await expect(region.getByText("Choose all that apply.")).toBeVisible();
    await expect(region.getByRole("button", { name: "Cancel turn" })).toBeVisible();
    await expect(region.getByRole("button", { name: "Submit answers" })).toBeVisible();
    await expect(region.queryByText("1 of 3")).toBeNull();
    await expect(canvasElement.querySelector("[data-paged-questions]")).toBeNull();
  },
};

/** The Needs you dialog's rows (`plain`), which keep their Confirm. */
export const PlainUnchanged: Story = {
  args: { pending: single, plain: true, embeddedQuestion: true, embeddedTitle: "Which color?" },
  play: async ({ canvasElement }) => {
    const root = within(canvasElement);
    await expect(root.getByRole("button", { name: "Confirm" })).toBeVisible();
    await expect(canvasElement.querySelector("[data-paged-questions]")).toBeNull();
  },
};

/** A secret question stays stacked in the chat too. */
export const SecretStaysStacked: Story = {
  args: {
    paged: true,
    pending: {
      ...base,
      questions: [
        { id: "token", header: "Token", question: "API token", isSecret: true, options: [] },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("[data-paged-questions]")).toBeNull();
    await expect(within(canvasElement).getByRole("button", { name: "Cancel turn" })).toBeVisible();
  },
};
