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
