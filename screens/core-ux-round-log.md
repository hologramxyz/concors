# Core UX round log

Overnight run on `polish-core-ux`, started 2026-12-08 23:09 AST.

## Setup

- **Merge:** `git fetch origin --prune` left `origin/main` at `fae6f010`, which is already in
  this branch, so there was nothing to merge and no merge commit. There was no uncommitted work
  to stash.
- **Conflict list:** `screens/core-ux-setup/conflict-files.txt` now has three sections: the two
  prototype branches and open PR #315 (4 files).
- **The "159 files each" from the setup report is real:** the two lists were not one branch
  compared twice.
  - `prototype-bot-workflow` is at `40c1101b` and `prototype-overview-first` at `94ce9f75`.
  - They share their merge base with main.
  - They share 105 changed files, and each changes 54 the other does not.
- **Files the slices are likely to touch that are on the conflict list:** `pane-layout.tsx`,
  `App.tsx`, `agents/chat.tsx`, `agents/composer.tsx` (also PR #315), `agents/step-groups.ts` and
  `agents/timeline-item.tsx`.
- **Not on the list:** `turn-activity.tsx`, `sub-agent-card.tsx`, `pinned-sub-agents.tsx`,
  `folder-picker.tsx` and `project-setup-dialog.tsx`.

### Baseline (untouched branch)

| Check                   | Result                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `pnpm format:check`     | clean                                                                                       |
| `pnpm lint`             | clean; 2 PRE-EXISTING `no-console` warnings in `apps/desktop/scripts/release-highlights.ts` |
| `pnpm typecheck`        | clean                                                                                       |
| `pnpm test` (all units) | all pass: desktop 1082, daemon 776, mobile 251, and the packages                            |
| e2e, 35 area specs      | 126 passed, 3 failed (below)                                                                |

The specs covered pane layout and resize, the composer, turn activity and timeline rows, and Open
folder and project setup:

- composer-short-pane, chat-to-workspace, composer-one-row, folder-workspaces, pane-fork,
  pane-resize, pane-drag, session-continuity, small-panes, tab-names, terminal-agents and workspace
- agent-composer, composer-autosize, composer-drop, composer-menus-sidebar and composer-reconnect
- attachment-errors, chat-primitives, chat, chat-switch-scroll, dictation, slash-commands,
  sub-agent-pane, supervisor, sidebar-rail and steer
- corner-style, dialogs, github, project-dialog-focus, projects, shortcuts, sidebar-nav and setup

PRE-EXISTING failures. Each was rerun alone on the untouched branch:

- `e2e/setup.spec.ts:163` "someone who already has workspaces is not stopped by setup". It cannot
  find "Existing work" in the Primary navigation. It fails alone too.
- `e2e/shortcuts.spec.ts:427` "each app teaches its own main shortcut…". It finds no `kbd` next to
  "New tab". It fails alone too.
- `e2e/sidebar-nav.spec.ts:75` "the sidebar shows no count of active schedules". It cannot find
  "No schedules yet" in the full run, but passes alone, so it is flaky in a long run.

The first e2e run already included slice 1's edit, because I made it while the run was starting.
The three failures above are outside slice 1's files, and rerunning them on untouched code gave
the same answers.

## Slice 1: pane-resize-no-snap-back

**PASSED.** The commit is the one that adds this entry ("Keep a resized split where it was dropped until the workspace confirms it"). Took about 15 minutes (23:11 to 23:26).

### What changed

- **Waits for the machine:** a split you resize now stays where you dropped it until the machine confirms the new size, however slow it is.
- **New fallback:** if the machine never answers, the split goes back to the saved size after 15 seconds instead of 3.
- **Cleared once confirmed:** the dropped size is forgotten as soon as the machine reports any new size, so a later change back to the old size shows straight away.

- **Files:** `apps/desktop/src/workspace/pane-layout.tsx` (`Split` only) and `e2e/pane-resize.spec.ts` (one new test).
- **Conflict-list overlap:** `pane-layout.tsx` is changed by both prototype branches. The edit is 9 lines inside `Split`.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1082 passed.
- **Specs, 40 passed:** pane-resize (including the new one), pane-drag, pane-fork, small-panes, composer-short-pane, composer-one-row, chat-to-workspace, folder-workspaces, session-continuity, tab-names, terminal-agents and workspace.
  - The new spec holds every answer back by 4 s. It checks the divider never moves for 6 s after release, then reloads to prove the size was saved.
- **Reproduction:** I used the setup report's method: two agent panes and a drag from 50% to 27%, sampled every frame.

  | Daemon delay   | Before       | After                        |
  | -------------- | ------------ | ---------------------------- |
  | 400 ms         | 27           | 27                           |
  | 4 s            | 27 → 50 → 27 | 27                           |
  | Never answered | n/a          | 27 for 14 s, then back to 50 |
  - Two resizes in a row ended on the second one (32, then 59).
  - The arrow keys moved it 59 → 49.
  - Escape during a drag returned it to 49.

- **Mobile:** the mobile layout has no split panes (the mobile shell does not use `PaneLayout`), so there is nothing to check there.
- **Review:** no ground-rule breaks.
  - **Fixed:** the dropped size was not cleared once the answer arrived. A later move back to the old size could have been hidden for up to 15 s. It is now cleared as soon as the size changes.
  - **Fixed:** the new spec now reloads to prove the answer landed, waits for the drag to end, and collects page errors.
  - **Removed:** handling for a second resize while the first is still saving. It cannot happen today, because the handle is disabled while a workspace change saves.
  - **Accepted:** a resize the machine rejects now shows the dropped size for up to 15 s instead of 3. See the DECISION.

### Screenshots

`screens/pane-resize-no-snap-back/`:

- `before-4s-delay-3.3s-after-release-light.png` (snapped back to 50/50)
- `before-4s-delay-3.5s-after-release-dark.png`
- `after-4s-delay-3.3s-after-release-light.png` (held at 27%)
- `after-4s-delay-3.5s-after-release-dark.png`

### DECISIONS

- **Show a rejected resize at once.** The split cannot see a rejected resize: workspace commands report failure only to the app-wide error. Passing the command's result down to the split would let it fall back immediately instead of after 15 s. That means changing the `onCommand` prop's type through `App.tsx`, `project-workspace.tsx` and `pane-layout.tsx`, all on the conflict list. Worth it?
