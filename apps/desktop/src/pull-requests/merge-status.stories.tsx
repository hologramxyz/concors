import type { Meta, StoryObj } from "@storybook/react-vite";
import type { PullRequestAutomation, PullRequestCheck, PullRequestDetail } from "@concors/protocol";
import { expect, fn, userEvent, within } from "storybook/test";

import { MergeStatus } from "./detail";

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
const onOpenChat = fn();
const meta: Meta<{ detail: PullRequestDetail; width?: number }> = {
  title: "Pull requests/Merge status",
  render: ({ detail, width = 640 }) => (
    <div className="bg-canvas p-ds-4 text-sm" style={{ width }}>
      <MergeStatus
        detail={detail}
        switching={null}
        onAutomate={onAutomate}
        onOpenChat={onOpenChat}
      />
    </div>
  ),
  beforeEach: () => {
    onAutomate.mockClear();
    onOpenChat.mockClear();
  },
};
export default meta;
type Story = StoryObj<typeof meta>;

/** Both switches are off until someone turns them on. */
export const ChecksFailing: Story = {
  args: { detail: detail(broken) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const fix = canvas.getByRole("switch", {
      name: /^Let Tidy the checkout copy fix failing checks/,
    });
    const merge = canvas.getByRole("switch", { name: /^Merge when checks pass/ });
    await expect(fix).toHaveTextContent("Stops after 3 tries.");
    await expect(fix).toHaveAttribute("aria-checked", "false");
    await expect(merge).toHaveAttribute("aria-checked", "false");
    await userEvent.click(fix);
    await expect(onAutomate).toHaveBeenCalledWith("fixChecks", true);
    await userEvent.click(merge);
    await expect(onAutomate).toHaveBeenCalledWith("mergeWhenReady", true);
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
    await expect(
      canvas.getByText("Tidy the checkout copy is fixing Browser acceptance (3/4)"),
    ).toBeVisible();
    await expect(
      canvas.getByRole("switch", { name: /^Let Tidy the checkout copy fix failing checks/ }),
    ).toHaveAttribute("aria-checked", "true");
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
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("switch", { name: /^Let the chat fix failing checks/ }),
    ).toBeDisabled();
    await expect(
      within(canvasElement).getByText("No chat is working on this branch."),
    ).toBeVisible();
  },
};

/** A switch that turned itself off says why. */
export const TurnedItselfOff: Story = {
  args: {
    detail: detail({ automation: { ...off, message: "Head branch was modified." } }),
  },
};

/** Someone who cannot merge is not offered the merge switch. */
export const CannotMerge: Story = {
  args: { detail: detail({ ...broken, canMerge: false }) },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).queryByRole("switch", { name: /^Merge when checks pass/ }),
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
