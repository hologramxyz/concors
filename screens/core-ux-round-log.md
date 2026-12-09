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
