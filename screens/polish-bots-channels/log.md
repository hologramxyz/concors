# Polish: bots and channels

## Setup

- Base: `8bdfa81fe` (origin/tong0x/bots-and-channels, "Add the global bot dock, shared coding chats and team bot requests").
- Worktree `../concors-bots-channels` on `polish/bots-and-channels`. Upstream unset so a bare `git push` can never reach Tong's branch.
- Node 24.22.1, pnpm 11.1.1, `pnpm install` clean.

## Steps

### Step 1: Bots panel clear of the composer (done)

- Chose "anchor above": shifting left cannot work, because the composer is centred at reading
  width and the 360px panel overlaps its right side at every common window width.
- `directoryClearance` (bot-windows.ts, pure, unit-tested) lifts the panel's bottom edge above every
  `.dock-aware-composer` it overlaps horizontally, which includes the approval card and prompts
  above the composer, with the existing space-4 gap. The launcher stays where it was. If lifting
  would leave less than four touch rows (header plus three bots), it falls back to today's
  position rather than show an unusable list. No new styles: the offset is measured, like the
  panel's existing measured width.
- Only the page's composers count; chats open in the dock itself are ignored.
- "No bots yet" already used the shared `EmptyState compact`; no change needed.
- Screenshots: `1-bots-panel-{empty,bots}-{light,dark}.png` (e2e fixture, fake HOME, a chat with
  a pending "Allow command execution?").

### Step 2: Floating chat size and position (done)

- Width: half of `--ds-layout-reading` (384px, was two-thirds, 512px). `dockLayout` uses the same
  value, so the "fits two chats / fits the list beside a chat" thresholds moved with it (unit tests
  updated).
- Height: `min(720px, 60dvh)` (was `min(720px, 90dvh)`): 360 at the 600-high minimum window, 600
  at 1000 high, keeping the page header and the first Needs you rows readable.
- Position: the chat now floats with the bot list's existing classes (`mb-ds-4`, bottom corners
  rounded, bottom border) instead of sitting on the window edge, so its bottom gap matches the
  launcher's and it stays anchored bottom-right next to the launcher.
- Long content: tables and dates wrap inside the panel at word boundaries (checked with a table of
  full dates). A date may still wrap at its spaces in a narrow column ("December 23, / 2026"); no
  change to message rendering, since keeping dates whole would need per-content styling.
- `e2e/bot-dock.spec.ts` size assertions updated (510 × 384 at 1360 × 850; bubble wider than 300);
  the spec passes.
- Screenshots: `2-floating-chat-{small,large}-{light,dark}.png` (960 × 600 minimum, 1600 × 1000).
