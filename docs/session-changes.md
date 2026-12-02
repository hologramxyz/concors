# Each chat's changes

Chats in one workspace share its folder: there is no copy or worktree per chat, so the servers,
ports and databases set up there keep working for all of them. On top of that shared folder,
Concors keeps a list for each chat of the files it changed that are not committed yet, and lets
one chat's files be reviewed, committed or sent as a pull request on their own.

## What the person sees

- **The chat's header** says "3 files changed" and offers **Review changes** while the chat has
  uncommitted changes. On a phone, which has no pane header, a "3 files" pill in the header's row
  (between the workspace name and Files) opens the same panel, which then covers the chat below the
  header; the pill, or the panel's close, returns to the chat.
- **Review changes** opens beside the chat (where a sub-agent's details open) and lists only this
  chat's files, newest first, with "+12 −3" counts. Each file unfolds to its diff (the same diff
  lines the chat's edit rows show) and opens in the editor from its name.
- **Commit** stages exactly those files and commits them on the folder's branch. The message starts
  as the chat's title and can be edited. Anything else staged or changed in the folder, including
  other chats' work, stays as it was. The chat's list then clears.
- **Open PR** asks for a title and a branch. On a feature branch it offers that branch: the commit
  is added there and pushed. On the default branch (or a detached one) it offers a new branch named
  after the title, made from the current one with `git switch --create`: the folder moves to it but
  no file changes, so other chats' uncommitted edits stay in place, now on that branch. It then
  pushes and opens a pull request into the default branch, or reports the one already open for the
  branch. The result links to it on GitHub.
- **Same-file warning.** When a chat changes a file another chat in the folder also has uncommitted
  changes to (and that chat is working or open in a pane), both chats show a card above the prompt
  box: "QA Engineer is also editing PlanCard.astro". **Wait for it**, offered while the other chat
  is working, pauses this chat's queued messages until the other's turn ends, using the queue's
  own pause; **Keep going** dismisses the card (and stops a wait). The cards go once either chat's
  change to the file is committed or reverted.

## How a file becomes a chat's

Git alone cannot tell whose change is whose in a shared folder, so two sources decide:

1. **The agent's own edit tools.** Codex file changes, Claude Code's Write/Edit/MultiEdit and
   OpenCode's edits reach the daemon as file-edit items naming each file. They count the moment they
   complete. Replayed history (a resumed session) does not count.
2. **Git at the end of each turn.** The daemon notes the folder's changed files (and their size and
   modification time) when a prompt is sent. When the turn ends, a file that changed meanwhile, and
   that no other chat owns, was changed by this chat's commands (a formatter, `sed`, a generator).
   When another chat in the same checkout was working at the same time, no file is credited this
   way, because nobody can tell whose command it was; tool edits still are.

Git then keeps every list honest. Each check (after edits, at turn ends, when Review changes opens,
and once a minute) drops files that are no longer changed, whether committed (in Concors, a
terminal or an editor), reverted or ignored by `.gitignore`, and takes line counts from
`git diff` against the last commit; an untracked file counts all its lines as added. Renames read as
a deletion and an addition. A list keeps at most 500 files; Review changes shows the 200 most
recent with diffs of up to 100,000 characters each.

Folders outside a Git checkout are not tracked. Files outside the session's checkout (another
repository next to it) are not tracked either.

## Protocol

The daemon advertises `session-changes-v1`. Everything is additive
(`packages/protocol/src/session-changes.ts`):

- `AgentInfo.changes?: { files, added, removed, updatedAt }`, absent when the chat has nothing
  uncommitted.
- `AgentInfo.fileOverlaps?: { id, sessionId, path, createdAt, waiting }[]`, one per file another
  chat is also changing, naming that chat. At most 8.
- `changes.request` / `changes.result`, with operations `list` (files with diffs, branch, default
  branch, whether there is a GitHub remote, a suggested message), `commit` (paths, message,
  optional new branch), `open-pr` (paths, message, title, body, branch), `clear` (stop tracking some
  or all files; the files are untouched) and `overlap` (`wait` or `dismiss`).
- `readyForReview(agent)`: a chat that is not working or waiting on the person and has uncommitted
  changes. Overview's "Ready for review" stage uses it.

Older clients drop the new row fields when they parse a session and never send `changes.request`;
newer clients show nothing of this against an older daemon. The lists live in their own table,
`agent_changes`, which older daemons create and ignore, so the database version does not change.
Lists and warnings survive a restart. A wait cut short by a restart ends, and the queue stays
paused, as every queue does after a restart, until the person resumes it.

Commits run the repository's hooks and use the machine's Git identity. Pushing uses the machine's
Git credentials; opening the pull request uses the machine's GitHub sign-in, found as the
[Pull requests page](pull-requests.md#github-access) finds it. The pull request goes to the
repository the checkout's remote names; forks whose pull requests belong upstream are not handled
yet.

## Checks

- `packages/daemon/src/changes/*.test.ts`: tool edits, command changes, shared turns, Git pruning,
  restart, warnings and waits, and commit/branch/push/pull request against real Git checkouts.
- `packages/protocol/src/session-changes.test.ts`: the row fields with older parsers, branch names,
  `readyForReview`.
- `apps/mobile/e2e/review-changes.spec.ts`: the phone's pill, the panel over the chat, Commit and
  Open PR, against the demo's simulated changes (`?demo-session-changes`,
  `apps/mobile/src/demo/changes.ts`).
- `e2e/session-changes.spec.ts`: the header count, Review changes, Commit, Open PR (pushed to a local
  copy behind a GitHub remote; the pull request itself is the fixture's), and the same-file card
  with Wait for it in two chats.
