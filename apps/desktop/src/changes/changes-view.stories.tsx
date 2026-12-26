import { useState, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, waitFor, within } from "storybook/test";
import type { GitReviewFile, GitReviewScope, GitState } from "@concors/protocol";
import { CompactLayoutContext } from "@/components/compact-layout";
import { ChangesView } from "./changes-view";
import type { DraftComment } from "./diff";
import type { FileDiff, GitReview } from "./use-git-review";

const MONEY = `@@ -12,5 +12,9 @@ export function formatMoney(cents: number) {
   const amount = cents / 100;
-  return "$" + amount.toFixed(2);
+  const locale = navigator.language;
+  return new Intl.NumberFormat(locale, {
+    style: "currency", currency: "USD",
+  }).format(amount);
 }
`;
const TAX = `@@ -0,0 +1,5 @@
+import { formatMoney } from "./money";
+
+export function taxLine(cents: number, rate: number) {
+  return formatMoney(Math.round(cents * rate));
+}
`;
const CONFLICT = `@@ -12,3 +12,7 @@
   const amount = cents / 100;
+<<<<<<< checkout-copy
+  const locale = navigator.language;
+=======
+  const locale = shop.locale;
+>>>>>>> main
`;

const FILES: GitReviewFile[] = [
  { path: "lib/money.ts", change: "modified", additions: 4, deletions: 1, binary: false },
  { path: "lib/tax.ts", change: "added", additions: 5, deletions: 0, binary: false },
  { path: "public/logo.txt", change: "deleted", additions: 0, deletions: 5, binary: false },
];
const ready = (patch: string): FileDiff => ({
  status: "ready",
  patch,
  binary: false,
  truncated: false,
});
const DIFFS: Record<string, FileDiff> = {
  "lib/money.ts": ready(MONEY),
  "lib/tax.ts": ready(TAX),
  "public/logo.txt": ready("@@ -1,2 +0,0 @@\n-Storefront\n-logo\n"),
};
const state = (over: Partial<GitState> = {}): GitState => ({
  root: "/repo",
  branch: "checkout-copy",
  head: "a".repeat(40),
  baseBranch: "main",
  aheadOfBase: 0,
  upstream: null,
  remote: "origin",
  uncommitted: 3,
  conflicted: false,
  operation: null,
  gitHub: "acme/storefront",
  lastTurn: true,
  ...over,
});
const review = (over: Partial<GitReview> = {}): GitReview => ({
  phase: "ready",
  state: state(),
  files: FILES,
  truncated: false,
  noTurn: false,
  error: null,
  diffs: DIFFS,
  refresh: () => undefined,
  loadDiff: () => undefined,
  run: async (operation) =>
    operation.kind === "create-pull-request"
      ? {
          status: "pull-request-created",
          repository: "acme/storefront",
          number: 128,
          url: "https://github.com/acme/storefront/pull/128",
        }
      : operation.kind === "push"
        ? { status: "pushed", state: state({ uncommitted: 0 }) }
        : { status: "committed", sha: "b".repeat(40), state: state({ uncommitted: 0 }) },
  ...over,
});

function Panel({
  review: shown,
  scope: first = "uncommitted",
  comments: drafts = [],
  pullRequest = null,
  phone = false,
  onSend = async () => undefined,
}: {
  review: GitReview;
  scope?: GitReviewScope;
  comments?: DraftComment[];
  pullRequest?: { number: number } | null;
  phone?: boolean;
  onSend?: (text: string) => Promise<void>;
}) {
  const [scope, setScope] = useState(first);
  const [comments, setComments] = useState<readonly DraftComment[]>(drafts);
  const [made, setMade] = useState(pullRequest);
  const frame = (children: ReactNode) =>
    phone ? (
      <CompactLayoutContext value={true}>
        <div className="chat-with-sub-agent relative flex h-[720px] w-[390px] bg-background">
          {children}
        </div>
      </CompactLayoutContext>
    ) : (
      <div className="chat-with-sub-agent relative flex h-[640px] w-[1120px] bg-background">
        <div className="min-w-0 flex-1" />
        {children}
      </div>
    );
  return frame(
    <ChangesView
      review={shown}
      scope={scope}
      onScope={setScope}
      comments={comments}
      onComments={setComments}
      pullRequest={made}
      subject="Format prices in the buyer's currency"
      onSend={onSend}
      onPullRequestCreated={setMade}
      onOpenPullRequest={() => undefined}
      onClose={() => undefined}
    />,
  );
}

const meta: Meta<typeof Panel> = {
  title: "Changes/Panel",
  component: Panel,
  parameters: { layout: "padded" },
};
export default meta;
type Story = StoryObj<typeof Panel>;

const COMMENT: DraftComment = {
  id: "1",
  path: "lib/money.ts",
  line: 13,
  quote: "  const locale = navigator.language;",
  text: "Use the shop's currency setting, not USD.",
};

/** Uncommitted changes: the files open, and the one button says Commit. */
export const Uncommitted: Story = {
  args: { review: review() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("button", { name: "Commit" })).toBeEnabled();
    await expect(canvas.getAllByRole("group", { name: /^Changes to/ })).toHaveLength(3);
    await expect(canvas.getByRole("radio", { name: /Uncommitted 3/ })).toBeChecked();
  },
};

/** A comment is a draft on its line until Send to chat, which is then the primary button. */
export const CommentOnALine: Story = {
  args: { review: review() },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getAllByRole("button", { name: "Comment on line 13" })[0] as HTMLElement,
    );
    await userEvent.type(canvas.getByRole("textbox", { name: "Comment" }), "Use the shop setting");
    await userEvent.click(canvas.getByRole("button", { name: "Add comment" }));
    await expect(canvas.getByText("Use the shop setting")).toBeVisible();
    await expect(canvas.getByText("1 comment")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Send to chat" })).toBeEnabled();
  },
};

export const CommentsNotSent: Story = {
  args: {
    review: review(),
    comments: [COMMENT],
    onSend: async () => {
      throw new Error("Machine is disconnected");
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Send to chat" }));
    await expect(await canvas.findByText("Couldn't send to the chat")).toBeVisible();
    // The draft is kept.
    await expect(canvas.getByText(COMMENT.text)).toBeVisible();
  },
};

/** Committed and not pushed: the button says Push. */
export const Push: Story = {
  args: { review: review({ state: state({ uncommitted: 0, aheadOfBase: 1 }) }), scope: "branch" },
};

/** Pushed: the button says Create pull request, and opens its dialog. */
export const CreatePullRequest: Story = {
  args: {
    review: review({
      state: state({
        uncommitted: 0,
        aheadOfBase: 1,
        upstream: { remote: "origin", branch: "checkout-copy", ahead: 0, behind: 0 },
      }),
    }),
    scope: "branch",
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Create pull request" }));
    const dialog = await within(document.body).findByRole("dialog");
    await waitFor(() => expect(within(dialog).getByLabelText("Title")).toBeVisible());
    await expect(within(dialog).getByLabelText("Title")).toHaveValue(
      "Format prices in the buyer's currency",
    );
    await userEvent.click(within(dialog).getByRole("button", { name: "Create pull request" }));
    await expect(await canvas.findByRole("button", { name: "#128 Open" })).toBeVisible();
  },
};

export const CommitDialog: Story = {
  args: { review: review() },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Commit" }));
    const dialog = within(document.body).getByRole("dialog");
    // The dialog fades in.
    await waitFor(() => expect(within(dialog).getByText("Commit 3 files")).toBeVisible());
    await userEvent.click(within(dialog).getByRole("checkbox", { name: "public/logo.txt" }));
    await expect(within(dialog).getByText("Commit 2 files")).toBeVisible();
  },
};

export const CommitFailed: Story = {
  args: {
    review: review({
      run: async () => ({ status: "error", message: "eslint found 2 errors in money.ts" }),
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Commit" }));
    const dialog = within(document.body).getByRole("dialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Commit" }));
    await expect(
      await canvas.findByText("Commit failed: eslint found 2 errors in money.ts"),
    ).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Send to chat" })).toBeVisible();
  },
};

export const Empty: Story = {
  args: { review: review({ files: [], state: state({ uncommitted: 0 }) }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("No changes")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Commit" })).toBeDisabled();
  },
};

/** An edit staged and then undone on disk: Git counts it, no row shows it, Commit leaves it. */
export const StagedOnly: Story = {
  args: { review: review({ files: [], state: state({ uncommitted: 1 }) }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Nothing to commit")).toBeVisible();
    await expect(canvas.getByText(/stays staged/)).toBeVisible();
    await expect(canvas.getByRole("radio", { name: /Uncommitted 0/ })).toBeChecked();
    await expect(canvas.getByRole("button", { name: "Commit" })).toBeDisabled();
  },
};

export const EmptyLastTurn: Story = {
  args: { review: review({ files: [] }), scope: "last-turn" },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Show uncommitted" }));
    await expect(canvas.getByRole("radio", { name: /Uncommitted/ })).toBeChecked();
  },
};

export const NotARepository: Story = {
  args: { review: review({ phase: "no-repository", state: null, files: [] }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Not a Git repository")).toBeVisible();
    await expect(canvas.queryByRole("button", { name: "Commit" })).toBeNull();
  },
};

export const Loading: Story = {
  args: { review: review({ phase: "loading", files: [] }) },
};

/** A failed read keeps the last good list under the notice. */
export const CouldNotRead: Story = {
  args: { review: review({ error: "The machine took too long to read the changes." }) },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Couldn't read changes")).toBeVisible();
    await expect(canvas.getAllByRole("group", { name: /^Changes to/ })).toHaveLength(3);
  },
};

export const Conflict: Story = {
  args: {
    review: review({
      state: state({ conflicted: true, operation: "merge" }),
      files: [
        { path: "lib/money.ts", change: "modified", additions: 5, deletions: 0, binary: false },
      ],
      diffs: { "lib/money.ts": ready(CONFLICT) },
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Files conflict")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Commit" })).toBeDisabled();
  },
};

export const LargeChange: Story = {
  args: {
    review: review({
      truncated: true,
      state: state({ uncommitted: 2000 }),
      files: [
        {
          path: "pnpm-lock.yaml",
          change: "modified",
          additions: 4812,
          deletions: 3920,
          binary: false,
        },
        ...FILES,
      ],
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText("Showing the first 4 files")).toBeVisible();
    await expect(canvas.getByRole("button", { name: /pnpm-lock.yaml/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
  },
};

/** On a phone files start shut, lines wrap, and the button is at the foot. */
export const Phone: Story = {
  args: { review: review(), phone: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryAllByRole("table")).toHaveLength(0);
    await userEvent.click(canvas.getByRole("button", { name: /money.ts/ }));
    await expect(canvas.getAllByRole("group", { name: /^Changes to/ })).toHaveLength(1);
  },
};

export const PhoneComments: Story = {
  args: { review: review(), phone: true, comments: [COMMENT] },
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole("button", { name: "Send 1 comment" }),
    ).toBeVisible();
  },
};
