import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import type { AgentPending } from "@concors/protocol";
import { PendingInput } from "./pending-input";
import { CompactLayoutContext } from "@/components/compact-layout";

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

const optional: AgentPending = {
  ...three,
  questions: three.questions.map((q) => ({ ...q, required: false })),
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

const long = (n: number) =>
  `${["Keep", "Move", "Split", "Merge"][n]} the drafts ${"with every revision and its history, ".repeat(2)}so nothing is lost`;

/** Four long choices, more than fit above the composer at 1280 by 800. */
const tall: AgentPending = {
  ...base,
  questions: [
    {
      id: "plan",
      header: "Plan",
      question: "How should the drafts be handled when the project moves?",
      isSecret: false,
      options: [0, 1, 2, 3].map((n) => ({
        label: n === 0 ? `${long(n)} (Recommended)` : long(n),
        description: `${"Each step is written down first, then checked against the last saved copy before anything is changed, ".repeat(2)}and nothing is removed.`,
      })),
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
      ],
    },
  ],
};

/** The chat's room, as a size container: the card caps itself to its height, as above the composer. */
const shortRoom: Meta["decorators"] = [
  (Story) => (
    <div className="[container-type:size] h-[420px] w-[640px] max-w-[calc(100vw-32px)]">
      <Story />
    </div>
  ),
];

const NONE: AgentPending["questions"][number] = {
  id: "none",
  header: "",
  question: "",
  isSecret: false,
  options: null,
};

const card = (canvas: HTMLElement) =>
  within(canvas).getByRole("region", { name: "Codex needs your input" });

/** Past the moments after a change of question in which a pointer's click is ignored, Skip's too. */
const settled = (canvas: HTMLElement) =>
  waitFor(() => {
    expect(card(canvas)).not.toHaveAttribute("data-settling");
    expect(card(canvas)).not.toHaveAttribute("data-skip-settling");
  });

/**
 * A pointer's click, dispatched at once. The card holds a click back for a quarter of a second
 * after the question changes, and `userEvent.click` takes several turns of the page to land: on a
 * slow runner the wait was over by then and the click counted. Called inside the `waitFor` that
 * sees the change, this lands in the same turn, however slow the page is.
 */
const pointerClick = (target: HTMLElement) =>
  target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));

export const FirstOfThree: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.getByRole("button", { name: "Previous question" })).toBeDisabled();
    // A required question needs an answer, but the whole request can still be dismissed.
    await expect(region.getByRole("button", { name: "Next question" })).toBeDisabled();
    await expect(region.getByRole("button", { name: "Dismiss" })).toBeEnabled();
    await expect(region.queryByRole("button", { name: "Cancel turn" })).toBeNull();
    await expect(region.queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(region.queryByRole("button", { name: /^(Next|Submit answers?)$/ })).toBeNull();
    const recommended = region.getByRole("radio", { name: /In the project\s*Recommended/ });
    // Only marked, never chosen for the person.
    await expect(recommended).not.toBeChecked();
    await expect(region.queryByText(/\(Recommended\)/)).toBeNull();
    await expect(region.getByRole("textbox", { name: /^Other answer/ })).toBeVisible();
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
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("checkbox", { name: /Lint/ }));
    await waitFor(() => expect(region.getByText("2 selected")).toBeVisible());
    // Back and forth: the pick and the checks are still there.
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.getByRole("radio", { name: /On this computer/ })).toBeChecked();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next question" }));
    await expect(region.getByRole("checkbox", { name: /Unit tests/ })).toBeChecked();
    await expect(region.getByRole("checkbox", { name: /Lint/ })).toBeChecked();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await settled(canvasElement);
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
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Type check/ }));
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await settled(canvasElement);
    const box = region.getByRole("textbox", { name: "Anything else to keep in mind?" });
    await userEvent.type(box, "  Keep the API stable  ");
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
    await userEvent.click(region.getByRole("textbox", { name: /^Other answer/ }));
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
    await settled(canvasElement);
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
    await expect(region.queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(region.queryByRole("button", { name: /^(Next|Submit answers?)$/ })).toBeNull();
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

export const HeldKeysCannotAnswerTheNextQuestion: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    region.getByRole("radio", { name: /In the project/ }).focus();
    await userEvent.keyboard("a");
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    const choice = region.getByRole("checkbox", { name: /Unit tests/ });
    // The OS can repeat a held key after focus has moved to another question.
    choice.focus();
    for (const key of ["a", "Enter"]) {
      const repeat = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        repeat: true,
      });
      choice.dispatchEvent(repeat);
      await expect(repeat.defaultPrevented).toBe(true);
      await expect(choice).not.toBeChecked();
    }
    await expect(args.onRespond).not.toHaveBeenCalled();
    await userEvent.keyboard("a");
    await expect(choice).toBeChecked();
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
    await settled(canvasElement);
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

/**
 * In a dock that also holds a notice and has less room than the cap allows, the card gives up the
 * difference, so the dock never scrolls and only the rows do.
 */
export const FitsTheDock: Story = {
  args: { paged: true, pending: tall },
  decorators: [
    (Story) => (
      <div className="chat-prompts flex max-h-[360px] w-[640px] max-w-[calc(100vw-32px)] overflow-y-auto">
        <div className="h-fit w-full">
          <Story />
          <p className="py-ds-3 text-xs text-fg-secondary">A notice under the card</p>
        </div>
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    await userEvent.click(region.getByRole("textbox", { name: /^Other answer/ }));
    const dock = canvasElement.querySelector<HTMLElement>(".chat-prompts");
    await waitFor(() =>
      expect((dock?.scrollHeight ?? 0) - (dock?.clientHeight ?? 0)).toBeLessThanOrEqual(1),
    );
    const rows = section.querySelector<HTMLElement>("[data-question-rows]");
    await expect(rows && rows.scrollHeight > rows.clientHeight).toBe(true);
    const box = section.getBoundingClientRect();
    const next = region.getByRole("button", { name: "Next question" }).getBoundingClientRect();
    await expect(next.top).toBeGreaterThanOrEqual(box.top);
  },
};

/** Taller than the room: the title row and the bottom row stay, only the rows scroll. */
export const TallQuestionScrollsRows: Story = {
  args: { paged: true, pending: tall },
  decorators: shortRoom,
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    await userEvent.click(region.getByRole("textbox", { name: /^Other answer/ }));
    const room = canvasElement.querySelector<HTMLElement>("[class*='container-type']");
    const box = section.getBoundingClientRect();
    await expect(box.height).toBeLessThanOrEqual((room?.clientHeight ?? 0) + 1);
    const inside = (element: Element) => {
      const r = element.getBoundingClientRect();
      return r.top >= box.top - 1 && r.bottom <= box.bottom + 1;
    };
    await expect(inside(region.getByRole("button", { name: "Next question" }))).toBe(true);
    await expect(inside(region.getByRole("heading", { level: 3 }))).toBe(true);
    const field = region.getByRole("textbox", { name: /Other answer/ });
    await userEvent.type(field, "Keep them where they are");
    await expect(inside(region.getByRole("button", { name: "Next" }))).toBe(true);
    // The rows' own scroller: the question above and the field inside each scroll their own words.
    const rows = section.querySelector<HTMLElement>("[data-question-rows]");
    await expect(rows && rows.scrollHeight > rows.clientHeight).toBe(true);
  },
};

/**
 * Right after the question changes, a pointer's second click is ignored: it would pick a row of the
 * next question, or send the last one. Keys are never held back, and nothing shows as disabled.
 */
export const StrayClickIgnored: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => {
      const row = region.getByRole("checkbox", { name: /Unit tests/ });
      expect(row).toBeEnabled();
      pointerClick(row);
    });
    const tests = region.getByRole("checkbox", { name: /Unit tests/ });
    await expect(tests).not.toBeChecked();
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await waitFor(() => expect(region.getByText("0 selected")).toBeVisible());
    await userEvent.keyboard("a");
    await expect(tests).toBeChecked();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => {
      region.getByText("3 of 3");
      pointerClick(region.getByRole("button", { name: "Previous question" }));
      pointerClick(region.getByRole("button", { name: /^(Skip|Submit answers)$/ }));
    });
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await expect(args.onRespond).not.toHaveBeenCalled();
  },
};

/** "Something else" ticked on a multiple choice counts, and lets the card move on, once it has words. */
export const EmptySomethingElseNotCounted: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /In the project/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Something else/ }));
    await expect(region.getByText("0 selected")).toBeVisible();
    const next = () => region.getByRole("button", { name: "Next" });
    await expect(next()).toBeDisabled();
    await expect(region.getByRole("button", { name: "Next question" })).toBeDisabled();
    await userEvent.keyboard("   ");
    await expect(region.getByText("0 selected")).toBeVisible();
    await userEvent.keyboard("Snapshot tests");
    await expect(region.getByText("1 selected")).toBeVisible();
    await expect(next()).toBeEnabled();
  },
};

/**
 * The bottom row keeps a button's room on every question, so the card's height never jumps as one
 * comes. A multiple choice shows Next from the start, off until something is ticked.
 */
export const SteadyBottomRow: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const row = () => section.querySelector<HTMLElement>("[data-question-actions]");
    // A required single choice: no button of its own, the room kept.
    await expect(region.queryByRole("button", { name: /^(Next|Submit answers?)$/ })).toBeNull();
    const empty = row()?.getBoundingClientRect().height ?? 0;
    await expect(empty).toBeGreaterThan(0);
    await userEvent.click(region.getByRole("textbox", { name: /^Other answer/ }));
    const before = section.getBoundingClientRect().height;
    await userEvent.keyboard("Shared");
    await expect(region.getByRole("button", { name: "Next" })).toBeEnabled();
    await expect(section.getBoundingClientRect().height).toBe(before);
    await expect(row()?.getBoundingClientRect().height).toBe(empty);
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    const next = region.getByRole("button", { name: "Next" });
    await expect(next).toBeDisabled();
    await expect(region.getByText("0 selected")).toBeVisible();
    const height = section.getBoundingClientRect().height;
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("checkbox", { name: /Lint/ }));
    await expect(region.getByText("2 selected")).toBeVisible();
    await expect(next).toBeEnabled();
    await expect(section.getBoundingClientRect().height).toBe(height);
  },
};

/**
 * "Something else" is a field from the start, in its own row with its letter, or among several its
 * checkbox. Typing chooses it, clearing it unchooses it, and a single choice's pick replaces it. A
 * question with no choices keeps its own answer box.
 */
export const SomethingElseInItsRow: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement, args }) => {
    const section = card(canvasElement);
    const region = within(section);
    const field = region.getByRole("textbox", {
      name: "Other answer: Where should drafts be kept?",
    });
    // There from the start, and not focused until reached.
    await expect(field).not.toHaveFocus();
    await expect(field).toHaveAttribute("placeholder", "Something else");
    const row = field.closest<HTMLElement>("[data-choice-row]");
    await expect(row).toHaveTextContent("C");
    await expect(region.queryByRole("radio", { name: /Something else/ })).toBeNull();
    await expect(section.querySelectorAll("textarea")).toHaveLength(1);
    // A click on the row, off the field, puts the caret in it.
    await userEvent.click(row?.firstElementChild ?? field);
    await expect(field).toHaveFocus();
    await userEvent.keyboard("Shared");
    await expect(row?.className).toContain("border-fg-primary");
    await userEvent.keyboard("{Backspace>6/}");
    await expect(row?.className).not.toContain("border-fg-primary");
    await userEvent.keyboard("Shared");
    // Another pick replaces the words.
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await expect(field).toHaveValue("");
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    const tick = region.getByRole("checkbox", { name: "Something else" });
    const other = region.getByRole("textbox", { name: "Other answer: Which checks should run?" });
    // Empty, its checkbox puts the caret in the field; typing ticks it.
    await userEvent.click(tick);
    await expect(other).toHaveFocus();
    await expect(tick).not.toBeChecked();
    await userEvent.keyboard("Snapshots");
    await expect(tick).toBeChecked();
    await expect(region.getByText("2 selected")).toBeVisible();
    // Unticked, its words stay but no longer count; ticked again, they do.
    await userEvent.click(tick);
    await expect(tick).not.toBeChecked();
    await expect(other).toHaveValue("Snapshots");
    await expect(region.getByText("1 selected")).toBeVisible();
    await userEvent.click(tick);
    await expect(region.getByText("2 selected")).toBeVisible();
    // Cleared, it unticks.
    await userEvent.clear(other);
    await expect(tick).not.toBeChecked();
    await expect(region.getByText("1 selected")).toBeVisible();
    await userEvent.type(other, "Snapshots{Enter}");
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await expect(
      region.getByRole("textbox", { name: "Anything else to keep in mind?" }),
    ).toHaveAttribute("data-answer-box");
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: { store: ["On this computer"], checks: ["Unit tests", "Snapshots"], notes: [] },
    });
  },
};

/** Enter sends from the row on the last question; Shift+Enter starts a line. */
export const SomethingElseEnterSends: Story = {
  args: { paged: true, pending: single },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("textbox", { name: /^Other answer/ }));
    await userEvent.keyboard("Teal{Shift>}{Enter}{/Shift}ish");
    await expect(region.getByRole("textbox", { name: /Other answer/ })).toHaveValue("Teal\nish");
    await expect(args.onRespond).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    await expect(args.onRespond).toHaveBeenCalledWith({ answers: { color: ["Teal\nish"] } });
  },
};

/** Past the tooltip's wait, whether one shows or not. */
const pause = () => new Promise((done) => setTimeout(done, 900));

/**
 * Long choices are cut, the label to one line and the description to two, and "Recommended" stays
 * in view; hovering a cut row shows the whole of both. The question itself is never cut.
 */
export const CutOptionShowsWhole: Story = {
  args: { paged: true, pending: tall },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    const row = region.getByRole("radio", { name: /^Keep the drafts/ });
    await waitFor(() => expect(row).toHaveAttribute("data-cut"));
    const mark = row.querySelector("[data-recommended]");
    const edge = row.getBoundingClientRect();
    const box = mark?.getBoundingClientRect();
    await expect(!!box && box.width > 0 && box.right <= edge.right).toBe(true);
    const [label, description] = Array.from(row.querySelectorAll<HTMLElement>("[data-clamp]"));
    await expect(label && getComputedStyle(label).textOverflow).toBe("ellipsis");
    await expect(description && description.scrollHeight > description.clientHeight).toBe(true);
    const lines = description
      ? description.clientHeight / parseFloat(getComputedStyle(description).lineHeight)
      : 0;
    await expect(Math.round(lines)).toBeLessThanOrEqual(2);
    const heading = region.getByRole("heading", { level: 3 });
    await expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1);
    await userEvent.hover(row);
    const tip = await within(document.body).findByRole("tooltip", {}, { timeout: 2000 });
    await expect(tip).toHaveTextContent(tall.questions[0]?.options?.[0]?.description ?? "");
    await expect(tip).toHaveTextContent(/so nothing is lost/);
    // Under its row, clear of the question above.
    const content = document.querySelector<HTMLElement>("[data-side]");
    await expect(content).toHaveAttribute("data-side", "bottom");
    await expect(content?.getBoundingClientRect().top ?? 0).toBeGreaterThanOrEqual(
      row.getBoundingClientRect().bottom,
    );
    await userEvent.unhover(row);
  },
};

/** A choice that fits has no tooltip. */
export const WholeOptionNoTooltip: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    const row = region.getByRole("radio", { name: /On this computer/ });
    await expect(row).not.toHaveAttribute("data-cut");
    await userEvent.hover(row);
    await pause();
    await expect(within(document.body).queryByRole("tooltip")).toBeNull();
    await userEvent.unhover(row);
  },
};

/** On a phone a label takes up to two lines and a description three, with no tooltip. */
export const PhoneOptionLines: Story = {
  args: { paged: true, pending: tall },
  decorators: [
    (Story) => (
      <CompactLayoutContext.Provider value>
        <div className="w-[358px]">
          <Story />
        </div>
      </CompactLayoutContext.Provider>
    ),
  ],
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    const row = region.getByRole("radio", { name: /^Keep the drafts/ });
    const [label, description] = Array.from(row.querySelectorAll<HTMLElement>("[data-clamp]"));
    await expect(label && getComputedStyle(label).webkitLineClamp).toBe("2");
    await expect(description && getComputedStyle(description).webkitLineClamp).toBe("3");
    // Cut for real: its words taller than what shows, on three lines at most.
    await expect(description && description.scrollHeight > description.clientHeight).toBe(true);
    const shown = description
      ? description.clientHeight / parseFloat(getComputedStyle(description).lineHeight)
      : 0;
    await expect(Math.round(shown)).toBeLessThanOrEqual(3);
    await userEvent.hover(row);
    await pause();
    await expect(within(document.body).queryByRole("tooltip")).toBeNull();
  },
};

/** The buttons a bottom row holds, in order. */
const controls = (section: HTMLElement) =>
  Array.from(
    section.querySelectorAll<HTMLElement>(
      "[data-question-actions] button, [data-question-actions] span",
    ),
  )
    // A button's own label sits in a span of its own.
    .filter((element) => element.tagName === "BUTTON" || !element.closest("button"))
    .map((element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "")
    .filter(Boolean);

/**
 * Every control but the X sits in the bottom row: paging and a multiple choice's count on its
 * left, the answer's button on its right. The title row holds the question and the X alone.
 */
export const ControlsInTheBottomRow: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const title = section.firstElementChild;
    await expect(
      Array.from(title?.querySelectorAll("button") ?? []).map((b) => b.getAttribute("aria-label")),
    ).toEqual(["Dismiss"]);
    // Required single choices advance as soon as the person picks one.
    await expect(controls(section)).toEqual(["Previous question", "1 of 3", "Next question"]);
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await expect(controls(section)).toEqual([
      "Previous question",
      "2 of 3",
      "Next question",
      "0 selected",
      "Next",
    ]);
  },
};

/**
 * At a desktop's width the bottom row's widest case, a multiple choice last with its count, Skip
 * and "Submit answers", keeps to one line.
 */
export const BottomRowOneLineAtDesktopWidth: Story = {
  args: {
    paged: true,
    pending: {
      ...three,
      questions: optional.questions.slice(0, 2),
    },
  },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 2")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("checkbox", { name: /Lint/ }));
    await expect(region.getByText("2 selected")).toBeVisible();
    const row = section.querySelector<HTMLElement>("[data-question-actions]");
    const submit = region.getByRole("button", { name: "Submit answers" });
    await expect(row && row.scrollWidth <= row.clientWidth).toBe(true);
    await expect(row?.getBoundingClientRect().height).toBe(submit.getBoundingClientRect().height);
  },
};

/**
 * At 390 wide the chat leaves the card 269: when the controls cannot share one line, paging and the
 * count stay on the left of the first and the buttons wrap to a second, at the right.
 */
export const BottomRowWrapsWhenNarrow: Story = {
  args: {
    paged: true,
    pending: { ...three, questions: optional.questions.slice(0, 2) },
  },
  decorators: [
    (Story) => (
      <div className="w-[269px]">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 2")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("checkbox", { name: /Lint/ }));
    const row = section.querySelector<HTMLElement>("[data-question-actions]");
    const [left, right] = Array.from(row?.children ?? []).map((e) => e.getBoundingClientRect());
    await expect(row && row.scrollWidth <= row.clientWidth).toBe(true);
    await expect((right?.top ?? 0) >= (left?.bottom ?? 0)).toBe(true);
    await expect(Math.round(right?.right ?? 0)).toBe(
      Math.round(row?.getBoundingClientRect().right ?? 1),
    );
    await expect(Math.round(left?.left ?? 0)).toBe(
      Math.round(row?.getBoundingClientRect().left ?? 1),
    );
  },
};

/** A lone question has no paging: its bottom row holds the answer's button once there is one. */
export const SingleQuestionBottomRow: Story = {
  args: { paged: true, pending: single },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    await expect(controls(section)).toEqual([]);
    await expect(within(section).getByRole("button", { name: "Dismiss" })).toBeVisible();
  },
};

/** On the composer, the bottom row stays where it is on screen as the questions change height. */
export const BottomRowHoldsStill: Story = {
  args: { paged: true, pending: tall },
  decorators: [
    (Story) => (
      <div className="flex h-[640px] w-[640px] max-w-[calc(100vw-32px)] flex-col justify-end">
        <Story />
      </div>
    ),
  ],
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const row = () => section.querySelector("[data-question-actions]")?.getBoundingClientRect();
    const before = row();
    const height = section.getBoundingClientRect().height;
    await userEvent.click(region.getByRole("radio", { name: /^Move the drafts/ }));
    await waitFor(() => expect(region.getByText("2 of 2")).toBeVisible());
    await expect(section.getBoundingClientRect().height).toBeLessThan(height);
    await expect(row()?.bottom).toBe(before?.bottom);
    await expect(row()?.top).toBe(before?.top);
  },
};

/** The agent's short header for a question sits a line above it; a mere "Question 2" does not. */
export const HeaderAboveQuestion: Story = {
  args: {
    paged: true,
    pending: {
      ...three,
      questions: [
        three.questions[0] ?? NONE,
        { ...(three.questions[1] ?? NONE), header: "Question 2" },
        { ...(three.questions[2] ?? NONE), header: "" },
      ],
    },
  },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const header = () => section.querySelector<HTMLElement>("[data-question-header]");
    await expect(header()).toHaveTextContent("Storage");
    const title = region.getByRole("heading", { level: 3 });
    await expect(
      header()?.compareDocumentPosition(title) === Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(true);
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await expect(header()).toBeNull();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await expect(header()).toBeNull();
  },
};

/**
 * A multiple choice's checkbox sits on the left, where a letter would, with nothing at the end; a
 * single choice keeps its letter and shows a tick at the end on the chosen row and under the pointer.
 */
export const RowMarkers: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const first = region.getByRole("radio", { name: /In the project/ });
    await expect(first.firstElementChild).toHaveTextContent("A");
    const tick = (row: HTMLElement) => row.querySelector<HTMLElement>("[data-row-tick]");
    await expect(getComputedStyle(tick(first) as Element).opacity).toBe("0");
    // The tick under the pointer is CSS :hover, which only a real pointer brings (browser specs).
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    const box = region.getByRole("checkbox", { name: /Unit tests/ });
    await expect(box.firstElementChild).not.toHaveTextContent("A");
    await expect(box.firstElementChild?.querySelector("[class*='rounded-[4px]']")).not.toBeNull();
    await expect(box.lastElementChild?.querySelector("[class*='rounded-[4px]']")).toBeNull();
    await expect(tick(box)).toBeNull();
    // Letter keys still pick.
    await userEvent.keyboard("a");
    await expect(box).toBeChecked();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    const chosen = region.getByRole("radio", { name: /On this computer/ });
    await expect(chosen).toBeChecked();
    await waitFor(() => expect(getComputedStyle(tick(chosen) as Element).opacity).toBe("1"));
  },
};

/**
 * The rows' ends fade where there is more to scroll to; the thumb runs beside the rows, never on
 * them; the focused field keeps its last line in view; the count and counter are not selectable.
 */
export const SoftScrollEdges: Story = {
  args: { paged: true, pending: tall },
  decorators: shortRoom,
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const scroller = section.querySelector<HTMLElement>("[data-question-rows]");
    const fade = scroller?.parentElement;
    await expect(fade).toHaveAttribute("data-edge-fade");
    await waitFor(() => expect(fade).toHaveAttribute("data-fade-end", "true"));
    await expect(fade?.dataset["fadeStart"] ?? "false").toBe("false");
    const field = region.getByRole("textbox", { name: /^Other answer/ });
    await userEvent.click(field);
    await userEvent.keyboard("One{Shift>}{Enter}{/Shift}Two{Shift>}{Enter}{/Shift}Three");
    await waitFor(() => expect(fade).toHaveAttribute("data-fade-start", "true"));
    const row = field.closest<HTMLElement>("[data-choice-row]");
    await waitFor(() =>
      expect(row?.getBoundingClientRect().bottom ?? 0).toBeLessThanOrEqual(
        (scroller?.getBoundingClientRect().bottom ?? 0) + 1,
      ),
    );
    const thumb = section.querySelector<HTMLElement>("[data-overlay-scrollbar]");
    await expect(thumb?.hidden).toBe(false);
    await expect(thumb?.getBoundingClientRect().left ?? 0).toBeGreaterThanOrEqual(
      row?.getBoundingClientRect().right ?? Infinity,
    );
    await expect(getComputedStyle(region.getByText("1 of 2")).userSelect).toBe("none");
  },
};

/** A multiple choice's count is not selectable either. */
export const CountNotSelectable: Story = {
  args: { paged: true, pending: three },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("0 selected")).toBeVisible());
    await expect(getComputedStyle(region.getByText("0 selected")).userSelect).toBe("none");
    await expect(getComputedStyle(region.getByText("2 of 3")).userSelect).toBe("none");
  },
};

/** Skipping an optional question clears its draft and sends an empty answer list. */
export const SkipOmitsTheAnswer: Story = {
  args: { paged: true, pending: optional },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.type(region.getByRole("textbox", { name: /^Other answer/ }), "Shared");
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    // A second click right after the change is held back, Skip's too.
    await waitFor(() => {
      region.getByText("2 of 3");
      pointerClick(region.getByRole("button", { name: "Skip" }));
    });
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await waitFor(() => expect(region.getByText("1 of 3")).toBeVisible());
    await expect(region.queryByRole("radio", { checked: true })).toBeNull();
    await expect(region.getByRole("textbox", { name: /^Other answer/ })).toHaveValue("");
    await expect(region.getByRole("button", { name: "Next question" })).toBeEnabled();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next question" }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await userEvent.type(region.getByRole("textbox", { name: /Anything else/ }), "Keep it small");
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Submit answers" }));
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: { store: [], checks: ["Unit tests"], notes: ["Keep it small"] },
    });
  },
};

/** Skip clears what was chosen on its question, and with every question skipped, it dismisses. */
export const SkipEveryQuestionDeclines: Story = {
  args: { paged: true, pending: optional },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Previous question" }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    await expect(region.getByRole("checkbox", { name: /Unit tests/ })).not.toBeChecked();
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Next question" }));
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await settled(canvasElement);
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await expect(args.onRespond).toHaveBeenCalledTimes(1);
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "decline" });
  },
};

/** An earlier answer never lets a blank required response pass as a typed answer. */
export const RequiredTextNeedsAnAnswer: Story = {
  args: {
    paged: true,
    pending: {
      ...base,
      questions: [
        ...single.questions,
        { ...NONE, question: "Where should it go?", required: true },
      ],
    },
  },
  play: async ({ canvasElement, args }) => {
    const region = within(card(canvasElement));
    await userEvent.click(region.getByRole("radio", { name: /Blue/ }));
    const field = await region.findByRole("textbox", { name: "Where should it go?" });
    await expect(region.queryByRole("button", { name: "Skip" })).toBeNull();
    await userEvent.type(field, "   {Enter}");
    await expect(args.onRespond).not.toHaveBeenCalled();
    await userEvent.type(field, "Inbox{Enter}");
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: { color: ["Blue"], none: ["Inbox"] },
    });
  },
};

/** A required choice with no free text still needs a selection. */
export const NoSkipWithoutTypedAnswer: Story = {
  args: {
    paged: true,
    pending: {
      ...single,
      questions: single.questions.map((q) => ({ ...q, allowOther: false })),
    },
  },
  play: async ({ canvasElement }) => {
    const region = within(card(canvasElement));
    await expect(region.queryByRole("button", { name: "Skip" })).toBeNull();
    await expect(region.queryByRole("textbox")).toBeNull();
  },
};

/**
 * After a change of question Skip holds a pointer's click back twice as long as the other controls:
 * it can sit where Next was. Keys are never held back, and nothing looks disabled.
 */
export const SkipWaitsLonger: Story = {
  args: { paged: true, pending: optional },
  play: async ({ canvasElement, args }) => {
    const section = card(canvasElement);
    const region = within(section);
    await userEvent.click(region.getByRole("radio", { name: /On this computer/ }));
    await waitFor(() => expect(region.getByText("2 of 3")).toBeVisible());
    // The other controls' wait is over; Skip's is not.
    await waitFor(() => {
      expect(section).not.toHaveAttribute("data-settling");
      expect(section).toHaveAttribute("data-skip-settling");
      const skip = region.getByRole("button", { name: "Skip" });
      expect(skip).toBeEnabled();
      pointerClick(skip);
    });
    await expect(region.getByText("2 of 3")).toBeVisible();
    await userEvent.click(region.getByRole("checkbox", { name: /Unit tests/ }));
    await expect(region.getByRole("checkbox", { name: /Unit tests/ })).toBeChecked();
    // From the keyboard, Skip acts at once.
    region.getByRole("button", { name: "Skip" }).focus();
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(region.getByText("3 of 3")).toBeVisible());
    await waitFor(() => expect(section).not.toHaveAttribute("data-skip-settling"));
    await userEvent.click(region.getByRole("button", { name: "Skip" }));
    await expect(args.onRespond).toHaveBeenCalledWith({
      answers: { store: ["On this computer"], checks: [], notes: [] },
    });
  },
};

/**
 * In a tall card the focused "Something else" field keeps its last typed line clear of the rows'
 * bottom fade, while typing and as lines are added.
 */
export const TypedTextClearOfFade: Story = {
  args: { paged: true, pending: tall },
  decorators: shortRoom,
  play: async ({ canvasElement }) => {
    const section = card(canvasElement);
    const region = within(section);
    const scroller = section.querySelector<HTMLElement>("[data-question-rows]");
    const fade = scroller?.parentElement;
    const field = region.getByRole("textbox", { name: /^Other answer/ });
    // Where the field's last line ends, and where the bottom fade starts.
    const clear = () => {
      const style = getComputedStyle(field);
      const lineEnd = field.getBoundingClientRect().bottom - parseFloat(style.paddingBottom);
      const edge = parseFloat(fade?.style.getPropertyValue("--edge-end") ?? "") || 0;
      return { lineEnd, fadeStart: (scroller?.getBoundingClientRect().bottom ?? 0) - edge };
    };
    await userEvent.click(field);
    for (const [index, line] of ["One", "Two", "Three", "Four", "Five"].entries()) {
      if (index) await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
      await userEvent.keyboard(line);
      await waitFor(() => {
        const { lineEnd, fadeStart } = clear();
        expect(lineEnd).toBeLessThanOrEqual(fadeStart + 1);
      });
    }
    await expect(field).toHaveFocus();
    await expect(field).toHaveValue("One\nTwo\nThree\nFour\nFive");
  },
};

export const CommandApproval: Story = {
  args: {
    chatAgent: { provider: "codex", directory: "/projects" },
    pending: {
      ...base,
      kind: "approval",
      title: "Allow command execution?",
      summary: "pnpm test checkout",
      detail: JSON.stringify({ command: "pnpm test checkout", cwd: "/projects/checkout" }),
      decisions: ["accept", "decline", "cancel"],
      actions: [
        { id: "once", decision: "accept", label: "Allow once" },
        { id: "session", decision: "accept", label: "Allow for this session" },
        { id: "decline", decision: "decline", label: "Decline" },
        { id: "cancel", decision: "cancel", label: "Cancel turn" },
      ],
      questions: [],
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("heading")).toHaveTextContent("Allow Codex to run this command?");
    await expect(canvas.getByText("pnpm test checkout")).toBeVisible();
    await expect(canvas.getByText("/projects/checkout")).toBeVisible();
    await expect(canvas.queryByText("Review request details")).toBeNull();
    const buttons = canvas.getAllByRole("button");
    await expect(buttons.map((button) => button.textContent)).toEqual([
      "Cancel turn",
      "Allow for this session",
      "Decline",
      "Allow once",
    ]);
    await userEvent.click(canvas.getByRole("button", { name: "Allow once" }));
    await expect(args.onRespond).toHaveBeenCalledWith({ decision: "accept", actionId: "once" });
  },
};

export const LongCommandApproval: Story = {
  args: {
    chatAgent: { provider: "codex", directory: "/projects" },
    pending: {
      ...base,
      kind: "approval",
      title: "Allow command execution?",
      summary: "git status",
      detail: JSON.stringify({
        command: "git status\ngit diff\ngit branch\ngit ls-files",
        cwd: "/projects",
        networkApprovalContext: { host: "example.com" },
      }),
      decisions: ["accept", "decline", "cancel"],
      questions: [],
    },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Connects to example.com")).toBeVisible();
    await expect(canvas.queryByText("/projects")).toBeNull();
    await expect(canvas.queryByText("Review request details")).toBeNull();
    const toggle = await canvas.findByRole("button", { name: "Show full command" });
    const code = canvas.getByText(/git ls-files/);
    await expect(code.scrollHeight).toBeGreaterThan(code.clientHeight);
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(code.clientHeight).toBe(code.scrollHeight);
    await expect(canvas.getAllByText(/git status/)).toHaveLength(1);
    await userEvent.click(toggle);
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(args.onRespond).not.toHaveBeenCalled();
  },
};
