import type { Meta, StoryObj } from "@storybook/react-vite";
import type { PullRequestAutomation, PullRequestCheck, PullRequestDetail } from "@concors/protocol";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";

import { MergeButton, MergeStatus } from "./detail";

const chat = { sessionId: "11111111-1111-4111-8111-111111111111", name: "Tidy the checkout copy" };
const off: PullRequestAutomation = {
  chat,
  fixChecks: false,
  fixing: null,
  mergeWhenReady: false,
  message: null,
};
const failing: PullRequestCheck = {
  name: "Browser acceptance (3/4)",
  state: "failing",
  url: "https://github.com",
};
const passed: PullRequestCheck[] = ["Lint", "Unit tests", "Typecheck"].map((name) => ({
  name,
  state: "passing",
}));
const detail = (overrides: Partial<PullRequestDetail> = {}) =>
  ({
    repository: "hologramxyz/storefront",
    number: 482,
    title: "Tidy the checkout copy",
    state: "open",
    draft: false,
    baseBranch: "main",
    headBranch: "tidy-checkout-copy",
    review: "approved",
    mergeable: "mergeable",
    mergeState: "clean",
    mergeMethods: ["squash"],
    defaultMergeMethod: "squash",
    canMerge: true,
    canClose: true,
    checks: passed,
    checkCount: passed.length,
    automation: off,
    ...overrides,
  }) as PullRequestDetail;
const broken: Partial<PullRequestDetail> = {
  mergeState: "unstable",
  checks: [failing, ...passed],
  checkCount: 4,
};
const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();

const onAutomate = fn();
const onMerge = fn();
const onOpenChat = fn();
const meta: Meta<{ detail: PullRequestDetail; width?: number }> = {
  title: "Pull requests/Merge status",
  render: ({ detail, width = 640 }) => (
    <div className="bg-canvas p-ds-4 text-sm" style={{ width }}>
      {detail.canMerge && (
        <div className="flex justify-end">
          <MergeButton
            detail={detail}
            busy={false}
            onMerge={onMerge}
            onMergeWhenReady={onAutomate}
          />
        </div>
      )}
      <MergeStatus detail={detail} onOpenChat={onOpenChat} />
    </div>
  ),
  beforeEach: () => {
    onAutomate.mockClear();
    onMerge.mockClear();
    onOpenChat.mockClear();
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing to turn on: merging by itself is asked for from the Merge button's menu. */
export const ChecksFailing: Story = {
  args: { detail: detail(broken) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole("switch")).toBeNull();
    await userEvent.click(canvas.getByRole("button", { name: "More ways to merge" }));
    const item = await within(document.body).findByRole("menuitemcheckbox", {
      name: "Merge when checks pass",
    });
    await expect(item).toHaveAttribute("aria-checked", "false");
    await userEvent.click(item);
    await expect(onAutomate).toHaveBeenCalledWith(true);
    await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull());
  },
};

export const Fixing: Story = {
  args: {
    detail: detail({
      ...broken,
      automation: {
        ...off,
        fixChecks: true,
        fixing: { state: "fixing", check: failing.name, startedAt },
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Fixing Browser acceptance (3/4)")).toBeVisible();
  },
};

export const Queued: Story = {
  args: {
    detail: detail({
      ...broken,
      automation: {
        ...off,
        fixChecks: true,
        fixing: { state: "queued", check: failing.name, startedAt },
      },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Waiting to fix Browser acceptance (3/4)")).toBeVisible();
    await expect(canvas.getByText(/^Queued in chat "/)).toBeVisible();
  },
};

export const ChatStopped: Story = {
  args: {
    detail: detail({
      ...broken,
      automation: {
        ...off,
        fixChecks: true,
        fixing: { state: "stopped", check: failing.name, startedAt },
      },
    }),
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Open chat" }));
    await expect(onOpenChat).toHaveBeenCalledWith(chat.sessionId);
  },
};

export const ReadyToMerge: Story = { args: { detail: detail() } };

export const MergesWhenChecksPass: Story = {
  args: {
    detail: detail({
      mergeState: "unstable",
      checks: [...passed.slice(0, 2), { name: "Typecheck", state: "pending" }],
      automation: { ...off, mergeWhenReady: true },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Merges when checks pass")).toBeVisible();
    await expect(canvas.getByText("2 of 3 checks done")).toBeVisible();
    // The menu is where it is turned off again, while Merge itself waits for the checks.
    await userEvent.click(canvas.getByRole("button", { name: "More ways to merge" }));
    const item = await within(document.body).findByRole("menuitemcheckbox", {
      name: "Merge when checks pass",
    });
    await expect(item).toHaveAttribute("aria-checked", "true");
    await userEvent.click(item);
    await expect(onAutomate).toHaveBeenCalledWith(false);
    await waitFor(() => expect(within(document.body).queryByRole("menu")).toBeNull());
  },
};

/** A reviewer's "not yet" holds the merge even where the repository would allow it. */
export const WaitsForRequestedChanges: Story = {
  args: {
    detail: detail({ review: "changes-requested", automation: { ...off, mergeWhenReady: true } }),
  },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText("Waiting for requested changes")).toBeVisible();
  },
};

export const Conflicts: Story = {
  args: { detail: detail({ mergeable: "conflicting", mergeState: "dirty" }) },
};

/** Nobody is working on the branch, so there is no chat to send failures to. */
export const NoChat: Story = {
  args: {
    detail: detail({
      ...broken,
      automation: { ...off, chat: null },
    }),
  },
};

/** Merging by itself that turned itself off says why. */
export const TurnedItselfOff: Story = {
  args: {
    detail: detail({ automation: { ...off, message: "Head branch was modified." } }),
  },
};

/** Someone who cannot merge is not offered Merge or its menu. */
export const CannotMerge: Story = {
  args: { detail: detail({ ...broken, canMerge: false }) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole("button", { name: "More ways to merge" }),
    ).toBeNull();
  },
};

export const Phone: Story = {
  args: {
    width: 390,
    detail: detail({
      ...broken,
      automation: {
        ...off,
        fixChecks: true,
        fixing: { state: "stopped", check: failing.name, startedAt },
      },
    }),
  },
};
