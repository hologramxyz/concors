# Core UX round log

## Summary

### Review fixes, 9 Dec

All six review fixes passed, each committed and pushed on `polish-core-ux`. Nothing was force-pushed, `main` was not touched, there is no pull request, and no CI was started.

| Fix                                | Result | Commit     | What changed                                                                                                                                                                |
| ---------------------------------- | ------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0 remove-setup-screenshots         | PASSED | `b41b93c4` | The 45 setup images, some showing the real home folder, are deleted; the README keeps its numbers                                                                           |
| 1 activity-row-running-screenshots | PASSED | `cfd4525b` | The 8 thin running-turn shots are retaken at 1360 by 850, before and after held at the same point                                                                           |
| 2 reply-footer-no-zero-seconds     | PASSED | `20fb1ddc` | No "Worked for 0s" under a reply; 9 specs now wait for the reply's Copy button instead                                                                                      |
| 3 sub-agent-pinned-row-steady      | PASSED | `b725b469` | The strip above the composer lists only working sub-agents, whatever the scroll; it never comes and goes while scrolling                                                    |
| 4 cards-stay-during-save           | PASSED | `86b92a72` | The account and usage-limit cards stay during a save; with a 4 s save the composer no longer drops 62 px                                                                    |
| 5 open-folder-review-fixes         | PASSED | `b44ef7ee` | Open folder: no "Open ~/…" line, Home crumb, `~` path field, one current place, list focused on open (13 keys, was 19), filter over the list, clash labels, "this computer" |

**Gate on the whole branch:**

- Format and type-check: clean. Lint: only the 2 PRE-EXISTING warnings.
- Unit tests: all pass (desktop 1091, daemon 776, mobile 251, and the packages).
- E2E, the whole desktop suite (374 tests): 46 failed in the long run; 37 of them passed when run again on their own. The 9 that failed again are all PRE-EXISTING:
  - `shortcuts.spec.ts:427`, `chat-history.spec.ts:10` (both widths) and `window-controls.spec.ts` (3 tests, which need their own config), as logged before;
  - newly seen, and failing on `origin/main` too: `agent-keyboard.spec.ts:28`, `files.spec.ts:267` and `mcp-servers.spec.ts:8`.
- The phone suite `mobile.spec.ts` (52) and `e2e-direct` `clone` and `direct` (2) passed during fix 5.

**Last night's DECISIONs these settle:** 3 (account card during a save), 8 (the reply footer's "0s"), 9 (the composer moving while scrolling), 13 (the Open line and button), 14 (Clone's description), 18 (phone title, now named when there is more than one machine), 19 ("this computer"), 20 (the list takes focus).

**New DECISIONs:**

1. **Setup images still in history (fix 0).** Commit `a391c92` on `polish-core-ux` still holds the setup images with the real home folder. Removing them for good needs a history rewrite and a force-push, which this run may not do.
2. **Real folder names in last night's shots (fix 0).** 34 screenshots in `open-folder-layout` and `open-folder-select-and-keys`, and some lines of this log, show the fake home "sam" with the real folder names `Holo Work`, `Concors` and `agent-sandbox`, but no username. Retake them with neutral names?
3. **Running row count vs what it opens to (fix 1).** The running row counts 3 steps but opens to 1 when the turn's steps are split by a reply. Count only what it opens to, or open to every step?
4. **A bare "Worked for 0s" line (fix 2).** A turn with no reply and no activity row still shows a "Worked for 0s" line in the timeline. Hide it too?
5. **Finished sub-agents leave the strip (fix 3).** A finished sub-agent's result is now opened from its card in the timeline only; last night's "latest batch stays pinned, finished" is gone by the new rule.

### Overnight run, 8 to 9 Dec

Overnight run on `polish-core-ux`, 2026-12-08 23:09 to 2026-12-09 01:50 AST. All seven slices passed. Every commit is pushed, nothing was force-pushed, `main` was not touched, there is no pull request, and no CI was started.

| Slice                                     | Result | Commit     | What changed                                                                                                                                        |
| ----------------------------------------- | ------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup                                     | done   | `63bc428b` | Conflict list in three sections, baseline checks, this log                                                                                          |
| 1 pane-resize-no-snap-back                | PASSED | `16e63d5c` | A resized split stays where it was dropped until the machine confirms it; it falls back after 15 s, not 3                                           |
| 2 typing-not-locked-by-workspace-commands | PASSED | `722a887f` | Chat boxes keep taking typing while a workspace change saves; only sending waits                                                                    |
| 3 activity-row-labels                     | PASSED | `cd3ff782` | The activity row counts its steps while a turn runs, reads "Worked for 7s" after, never "0s", and has no "·"                                        |
| 4 no-duplicate-step-rows                  | PASSED | `153107e7` | A sub-agent is no longer repeated above the composer while its own card is on screen; command rows are by design                                    |
| 5 open-folder-text-fixes                  | PASSED | `669c7241` | Open folder: no stale target, `~` paths shortened in the middle, an "Open <folder>" button, plain timeout copy with a Mac-only hint, no helper line |
| 6 open-folder-layout                      | PASSED | `7a72fe5e` | Open folder: places, recents, a clickable breadcrumb with ⌘L, the hidden-folders eye toggle, "Open folder on <machine>", a phone layout             |
| 7 open-folder-select-and-keys             | PASSED | `490afeb5` | Click picks and double click goes in; Up, Down, Enter, ⌘↑, ⌘L and Escape; a tap still goes in                                                       |

**Final gate on the whole branch:**

- Format and type-check: clean.
- Lint: only the 2 PRE-EXISTING warnings.
- Unit tests: all pass (desktop 1093, daemon 776, mobile 251, and the packages).
- E2E, 42 spec files: 139 passed and 3 failed, none caused by this round:
  - `shortcuts.spec.ts:427`: PRE-EXISTING.
  - `sidebar-nav.spec.ts:75`: PRE-EXISTING, flaky in long runs.
  - `chat-primitives.spec.ts:8`: an attachment preview timed out in the long run, then passed 4 of 4 on its own. It is flaky, and in code this round did not touch.
- Also seen during the round, also PRE-EXISTING:
  - `setup.spec.ts:163`;
  - `chat-history.spec.ts:10` (flaky on the untouched branch too);
  - `github.spec.ts:228` (an avatar size flake);
  - `window-controls.spec.ts`, which needs its own config.

### Every DECISION

1. **Show a rejected resize at once (slice 1).** Pass workspace command results down to the split, so a rejected resize falls back at once instead of after 15 s. That touches `onCommand` across 3 files on the conflict list.
2. **Controls that still lock during a save (slice 2).** The Workspaces "+" menu, tab and pane menus, the resize handle and pane drag still lock while a workspace change saves. Suggestion: queue a second workspace command behind the first, or keep menus that send nothing open.
3. **The account card hides during a save (slice 2).** The usage-limit and "Connect your ChatGPT account" cards hide during a save, which moves the composer by about 60 px. Gate them on the machine being ready, not on `pending`?
4. **Terminal keys on mobile (slice 2).** The mobile terminal keys, terminal restart and CLI install also lock during a save. Should they follow the composer?
5. **Activity row defaults (slice 3).** These are the slice's defaults, to confirm:
   - a step count while running;
   - nothing before the first folded step;
   - the step count instead of "Worked for 0s";
   - a red failure label with no separator;
   - thinking counted as a step.
6. **Activity row units (slice 3).** The header counts calls, while the folded summaries count distinct files. Use one unit for both?
7. **Turns with no time (slice 3).** Failed and interrupted turns never get a "Worked for" time from the daemon, so they keep the step count.
8. **The reply footer's "Worked for 0s" (slice 3).** It still shows on turns without activity (`timeline-item.tsx`). Match the activity row?
9. **The composer moves while scrolling (slice 4).** The pinned sub-agent row appears and goes as its card scrolls in and out of view, and the composer moves with it. Keep the strip's height while the turn runs instead?
10. **Short commands repeat when opened (slice 4).** An opened row shows the command in its title and again in its details when it fits. Drop the repeated line?
11. **Permission-denied wording (slice 5, daemon change).** The daemon's message for an unreadable folder talks about creating a project and `~/repos`.
12. **How a Mac is detected (slice 5).** A machine counts as a Mac when the home it reports is under `/Users/`. A daemon field for the OS would make this exact.
13. **The Open line and the button repeat "Open" (slice 5).**
14. **Clone's description (slice 5).** "Bring a repository into your workspace." is also a helper line.
15. **Start folder (slice 6).** The dialog still starts at `~`. The app does not record when a workspace was opened, so the brief's "parent of the most recently opened workspace" is not known. The recent places put it one click away.
16. **Recent places (slice 6).** These are the folders holding the machine's closed workspaces, newest first, then its open ones, at most 4. Two recents with the same name differ only in their tooltip.
17. **Native Open window (slice 6).** The macOS Open window was not added; it needs a new Tauri plugin.
18. **Phone title (slice 6).** On the phone the title stays "Open folder", because `mobile/shell.tsx` does not pass the machine name.
19. **Machine name capitalisation (slice 6).** The title reads "Open folder on This computer", with the switcher's own capital.
20. **Fewer keys for the keyboard path (slice 7).** The keyboard path takes 19 keys, mostly Tabs. Let the folder list take focus when the dialog opens?
21. **Escape with a pick (slice 7).** Should Escape clear a picked folder before it closes the dialog?

### Noticed, not touched

- **Task list doubled:** "1 of 2 tasks" shows twice while a turn runs, in the timeline and above the composer (`screens/no-duplicate-step-rows/before-subagent-running-rows-closed-dark.png`).
- **Interrupted vs Failed:** an interrupted sub-agent reads "interrupted" on its card but "Failed" in the pinned strip (`screens/no-duplicate-step-rows/after-subagent-card-scrolled-away-light.png`).
- **"Latest" covers text:** the timeline's "Latest" button sits over message text (`screens/no-duplicate-step-rows/after-subagent-card-scrolled-back-light.png`, `screens/activity-row-labels/after-mobile-activity-light.png`).
- **A focused button looks disabled:** in dark, a focused primary button looks dimmed (`screens/open-folder-select-and-keys/after-3-keyboard-open-focused-dark.png`).
- **Mobile demo ignores dark mode:** the mobile demo ignores an emulated dark scheme, so phone screenshots are light only (`screens/activity-row-labels/after-mobile-activity-light.png`).

### Notes on how this run worked

- **Baseline order:** the first baseline e2e run started after slice 1's edit was already in the tree. Its 3 failures were rerun on untouched code; see Setup.
- **No home folder in shots:** screenshots use fake homes made in the temp folder ("sam", "robin") or the mobile demo's `/home/demo`. The harness rewrote each daemon's reported home.
- **One near miss:** one slice 6 shot of the second machine briefly showed the real home folder. It was deleted before any commit and retaken.
- **Corrected times:** three slice end times were corrected here; the original entries had them wrong (slices 2, 5 and 6).

---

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

## Slice 2: typing-not-locked-by-workspace-commands

### Investigation, written before any code change

- **What `pending` protects.** `execute()` in `App.tsx` sets it for every workspace command except `selection.set`, and clears it when the command settles.
  - Each workspace command carries the project's `expectedVersion`. A second command sent before the first lands would carry a stale version, and the daemon would reject it.
  - So the flag keeps workspace commands one at a time and in order, and stops double-clicked workspace actions.
  - It has nothing to do with messages. The composer sends through agent requests, which carry no workspace version and never go through `execute()`. Nothing under `apps/desktop/src/agents/` sends a workspace command.
  - Sending a message has its own guards: `sendingRef`, `busy`, and the receipt ID used for retries.
- **What it disables today, through `canEdit`:**
  - **Sidebar:** the Workspaces "+" menu, project and tab row menus (new tab, rename, close and the rest), row drag-reordering, and selecting a project through `canSelectProject`.
  - **Tab bar:** new tab, the tab menus, tab drag and the previous, next and move-tab shortcuts.
  - **Panes:** split, close, profile, fork and rename; the resize handle; pane drag.
  - **Chat and terminal:**
    - In chat: choosing a provider and the start buttons; the composer's textarea (`writable`); and its send button and controls (`connected`).
    - The usage-limit prompt.
    - Terminal restart, the mobile terminal keys and CLI install.
  - **Shortcut:** the new-workspace shortcut.
- **PR #315:** it changes only `composer.tsx`, the textarea's `disabled` line and the deferred-send path. This slice changes one expression in `chat.tsx`: what `writable` is computed from. The two do not share lines.
- **Conclusion: safe as a UI-only change.**
  - Typing is local to the draft, so it cannot reorder workspace commands.
  - Sending stays gated by `connected`, which still includes `canEdit`. Enter or Send while a workspace change is saving does nothing and keeps the draft. Once it lands, sending works as before, and the existing guards still prevent a double send.

### Result

**PASSED.** The commit is the one that adds this entry ("Let people keep typing while a workspace change is saving"). Took about 10 minutes (23:26 to 23:36).

#### What changed

- **Typing no longer waits for workspace changes.** While a workspace change is saving, such as a resize or a new tab, every chat box keeps taking typing. Before, each one was disabled until the machine answered.
- **Sending still waits.** Enter or Send during the save does nothing and keeps the draft. Once the change lands, sending works and the message goes once.
- **Wider than a save:** the textarea also stays usable during the other moments the workspace is busy, such as a project launching or a new workspace being created. Sending waits in those cases too.

- **Files:** `apps/desktop/src/agents/chat.tsx` (one expression) and `e2e/composer-reconnect.spec.ts` (one new test).
- **Conflict-list overlap:** `chat.tsx` is changed by both prototype branches. This is a 3-line edit.
- **PR #315:** it touches `composer.tsx` only, so the lines do not overlap. Once #315 merges, both changes feed the same textarea's disabled state and should be checked together.

#### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1082 passed.
- **Desktop specs, 46 passed:** agent-composer, composer-autosize, composer-drop, composer-menus-sidebar, composer-one-row, composer-reconnect, composer-short-pane, chat, chat-draft-recovery, steer, slash-commands, dictation, pane-resize, small-panes and session-continuity.
- **Mobile specs, 10 passed:** the `mobile.spec.ts` composer and draft tests (`apps/mobile/playwright.config.mts`). The mobile shell shares this chat.
- **New spec:** it fails on the old code and passes now. Each answer is held back for 4 s, and the spec checks that:
  - both composers stay enabled while the resize saves,
  - typing goes in,
  - Enter during the save keeps the draft and sends nothing,
  - the caret and focus are unchanged when the save lands,
  - exactly one send goes out after it lands.
- **Reproduction:** I typed in a split chat, dragged the divider with a 4 s answer, and kept typing.
  - **Before:** the box was disabled for the whole 4 s.
  - **After:** the text went in. The caret stayed at 25 with focus kept when the save landed. One send went out, and the message showed once in the log.
- **Review:** it found no correctness problems.
  - **Fixed:** the DECISION lines were missing.
  - **Fixed:** the log now says the change is wider than a save.
  - **Fixed:** the double-send check now waits a second, then asserts exactly one send with the right text.
  - **Fixed:** the second composer is now checked too.
  - **Fixed:** the "before" screenshots had been taken after the save landed, because the click waited for the box to re-enable. They were retaken 0.3 s into the save.
  - **Logged, not fixed:** the account card hides during a save and moves the composer (DECISION below).

#### Screenshots

`screens/typing-not-locked-by-workspace-commands/`:

- `before-0.3s-into-4s-save-light.png` and `before-0.5s-into-4s-save-dark.png` (the draft greyed out)
- `after-0.3s-into-4s-save-light.png` and `after-0.5s-into-4s-save-dark.png`
- `after-typed-during-save-light.png` and `after-typed-during-save-dark.png`

#### DECISIONS

- **Controls that still lock during a save.** The Workspaces "+" menu, tab and pane menus, the resize handle, pane drag and the tab shortcuts still lock while any workspace change saves (also setup item 13). Each workspace command carries the project version, so a second one sent too early would be rejected.
  - **Suggestion:** queue a second workspace command behind the first, and send it with the new version once the first lands, instead of disabling the controls.
  - **Smaller option:** keep the "+" menu and tab selection usable, since opening a menu sends nothing. Only the item chosen would wait.
- **The account card hides during a save.** The usage-limit prompt and the "Connect your ChatGPT account" card hide during a save, because they follow `connected`. Hiding them moves the composer up by about 60 px, and it moves back when the save lands.
  - **Suggestion:** gate those cards on the machine being ready, not on `pending`.
- **Terminal keys on mobile.** The terminal's mobile key bar, terminal restart and CLI install also lock during a save. Should terminal input follow the composer?

## Slice 3: activity-row-labels

**PASSED.** The commit is the one that adds this entry ("Label the activity row with its steps while a turn runs"). Took about 30 minutes (23:36 to 00:06).

### What changed

- **While a turn runs:** the folded activity header counts its steps ("1 step", "3 steps") instead of reading "Activity".
- **Before anything is folded:** it shows nothing.
- **Once the turn ends:** it reads "Worked for 7s" as before. A turn under a second keeps its step count instead of "Worked for 0s".
- **Failure label:** "1 command failed" stays red beside the label, separated by spacing only. The same "·" was also removed from the folded step-run line in this file, because the ground rules ban it everywhere.

- **Files:** `apps/desktop/src/agents/turn-activity.tsx`. Specs updated on purpose: `e2e/agent-composer.spec.ts`, `chat-primitives.spec.ts`, `chat-switch-scroll.spec.ts`, `chat.spec.ts`, `supervisor.spec.ts` and `apps/mobile/e2e-direct/direct.spec.ts`. They matched "Activity" or "Worked for" on sub-second turns.
- **Conflict-list overlap:** none for the source file.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1082 passed. `whats-new/previews.test.ts` still passes, because its preview turn lasts 3 s.
- **Desktop specs, 57 passed:** chat-primitives, chat, attachment-errors, dictation, sidebar-rail, slash-commands, small-panes, sub-agent-pane, supervisor, agent-composer, chat-switch-scroll, chat-follow, steer and resume-chat.
- **Mobile direct suite:** 36 passed (`apps/mobile/playwright.direct.config.mts`).
- **New PRE-EXISTING flake found:** `e2e/chat-history.spec.ts:10` "chat automatically pages both ways…" failed 2 of 4 runs on the untouched branch too. Its fixture has only user messages, and it was not in the baseline list. Logged here and not counted against the slice.
  - The first full run also failed 6 supervisor tests from line 430 on. They pass on their own with this change; they were knock-on effects of the label failure at `supervisor.spec.ts:385`.
- **Reproduction**, with the setup report's turns:

  | Turn                             | Before                             | After                                                  |
  | -------------------------------- | ---------------------------------- | ------------------------------------------------------ |
  | Paced review turn, while running | "Activity"                         | "1 step" → "2 steps" → "3 steps", then "Worked for 7s" |
  | Under 1 s ("rich")               | "Worked for 0s"                    | "3 steps"                                              |
  | Failed command                   | "Worked for 0s · 1 command failed" | "1 step 1 command failed"                              |
  - Opening and closing the row mid-turn works as before.
  - The header's left edge matches the reply text: 400.75 px for both.
  - On mobile (the demo in `apps/mobile`), the header reads "4 steps" and its tap target is 44 px tall.

- **Review:**
  - **Fixed:** with only thinking folded, the header disappeared and left those rows unreachable. Thinking now counts as a step, so the header hides only when nothing is folded.
  - **Fixed:** the button's accessible name ran together as "1 step1 command failed". A space now separates the two parts.
  - **Fixed:** a wrong code comment.
  - **Fixed:** two spec matchers were too loose. `chat.spec` searched the whole page, where a sub-agent card's "2 steps" could match. `supervisor.spec` only checked "contains". Both are now scoped to the activity header.
  - **Fixed:** the finished-turn screenshot did not show the row. It was retaken.
  - **Logged:** the count counts calls, while the step-run summary inside counts distinct files. So "3 steps" can open onto "Read 1 file".
  - **Logged:** when the label changes at the end, the chevron and failure text move sideways with the label's width. The row itself does not move up or down.
  - **Not done:** dark screenshots of the mobile demo. It ignores the emulated colour scheme, so its dark shot came out light and was deleted.

### Screenshots

`screens/activity-row-labels/`:

- `before-` and `after-running-turn-header-closed-{light,dark}`
- `before-` and `after-running-turn-header-opened-{light,dark}` (crops of the header)
- `before-` and `after-finished-turn-{light,dark}`
- `before-` and `after-turn-under-1s-{light,dark}`
- `before-` and `after-failed-command-{light,dark}`
- `before-` and `after-mobile-activity-light`

### DECISIONS

These are the slice's defaults, for the team to confirm:

- **Running label:** a step count while running, and nothing before the first folded step.
- **Under a second:** keep the step count instead of "Worked for 0s".
- **Failure label:** red text after the label, with no separator.
- **Thinking counts as a step.** Otherwise a header over thinking-only rows would vanish and leave them unreachable.
- **Count calls or summary units?** The header counts calls, while the folded summaries count distinct files. Should the header use the same units?
- **Turns with no time.** Failed or interrupted turns never get a "Worked for" time, because the daemon only reports one for completed turns. They keep the step count.
- **The reply footer still says "Worked for 0s".** It shows on turns without activity (`timeline-item.tsx`) and was left alone as outside this slice. Should it match?

## Slice 4: no-duplicate-step-rows

**PASSED.** The commit is the one that adds this entry ("Show each sub-agent card and command once"). Took about 25 minutes (00:06 to 00:30).

### What was shown twice, and where

- **Sub-agent:** reproduced with the fixture's "rich hold" turn. It is one timeline entry drawn in two places, not two entries.
  - Its inline card in the timeline ("Sub-agent activity": "Sub-agent Check the test coverage 2 steps 1s, Running a command").
  - Its row in the "Sub-agents" strip pinned above the composer, with the same task, step count and current step.
  - Both were on screen together while the card was in view (`before-subagent-running-rows-closed-*`).
- **Command row: by design.** A closed row shows only its title ("Ran pnpm --filter … step-groups.test.ts", or "Running echo fixture"). Opening it shows the full command in its details, as the tool-call polish round intended. No closed row showed the same text twice.
  - While a command runs, the live line above the composer also names it ("Running echo fixture"). That is the turn's live status, not a second row.

### What changed

- **Pinned only when needed:** the strip above the composer now leaves out a sub-agent while at least half of its own card shows in the timeline.
- **Still keeps it in view:** once the timeline moves on and the card scrolls away, the sub-agent is pinned again, so the strip still does its job.
- **Command rows:** unchanged.

- **Files:** `apps/desktop/src/agents/pinned-sub-agents.tsx`, and `e2e/sub-agent-pane.spec.ts`, updated on purpose. It now checks there is no pinned copy while the card is on screen, then pushes the card away with a long reply before using the pinned row.
- **Conflict-list overlap:** none.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1082 passed.
- **Desktop specs, 38 passed:** sub-agent-pane (also 3 repeats in a row), agent-composer, chat, chat-primitives, supervisor, small-panes, composer-short-pane, composer-one-row and chat-follow.
- **Mobile suite:** all 80 passed (`apps/mobile/playwright.config.mts`). The mobile chat uses the same strip.
- **Reproduction**, with the sub-agent's task text counted as actually visible on screen:

  | State                     | Before         | After      |
  | ------------------------- | -------------- | ---------- |
  | Running                   | card and strip | card only  |
  | Card scrolled away        | strip only     | strip only |
  | Scrolled back to the card | card and strip | card only  |
  - With nothing to show, the prompts area above the composer still collapses: `display: none`, height 0.

- **Review:**
  - **Fixed, blocking:** the first version kept a hidden element in the strip so it could find its chat. That stopped the prompts area from collapsing, leaving a blank band above the composer in every chat. It was replaced by a page-wide lookup of the card by its item ID, which is unique to one chat.
  - **Fixed:** visibility is now settled before the first paint, so the strip no longer flashes a copy for a frame.
  - **Fixed:** visibility is tracked per card, and cards that leave the page are released.
  - **Fixed:** the page is re-scanned at most once a frame.
  - **Fixed:** the component's comment now says a sub-agent on screen is not repeated.
  - **Logged:** while scrolling past a card, the strip appears or goes and the composer moves with it (DECISION).
  - **Logged:** if the pinned row that had the details panel open is hidden, its pressed state and any keyboard focus on it go with it. The panel stays open.
  - **Logged:** the "Latest" button over the timeline, the "Failed" vs "interrupted" mismatch, and the doubled task list. All three are older and outside this slice; see "noticed".

### Screenshots

`screens/no-duplicate-step-rows/`, before and after, light and dark:

- `subagent-running-rows-closed`
- `short-command-open`
- `long-command-closed` and `long-command-open`
- `subagent-card-scrolled-away` and `subagent-card-scrolled-back`

### DECISIONS

- **The composer moves while scrolling past a card.** As the sub-agent card scrolls out of view, its row appears above the composer and the composer moves up, by about one row per sub-agent. Is that acceptable, or should the strip keep its height while the turn runs?
- **Short commands repeat when opened.** A short command shows the same text in an opened row's title and its details, because the title is the full command when it fits. The details could leave out the command line when the title already shows all of it.

### Noticed, not touched

- **Task list doubled:** "1 of 2 tasks" shows both in the timeline and pinned above the composer while a turn runs (`before-subagent-running-rows-closed-dark.png`). This is the same kind of duplicate.
- **Interrupted vs Failed:** an interrupted sub-agent reads "interrupted" on its card but "Failed" in the pinned strip (`after-subagent-card-scrolled-away-light.png`).
- **"Latest" covers text:** the timeline's "Latest" button sits over the command text (`after-subagent-card-scrolled-back-light.png`).

## Slice 5: open-folder-text-fixes

**PASSED.** The commit is the one that adds this entry ("Make the Open folder dialog's paths and errors read clearly"). Took about 20 minutes (00:29 to 00:49).

### Where the folder picker is used

`FolderPicker` is used in one place: the Open folder mode of `ProjectSetupDialog`. That dialog is opened from:

- the Workspaces "+" menu,
- the empty-state "Open folder" buttons (for example on Pull requests),
- the mobile shell's workspace sheet.

Clone repository shares the dialog but not the picker, and New workspace uses neither. All four were checked and screenshotted (desktop "+" menu, empty state, Clone, mobile).

### What changed

- **Open line while loading:** the "Open …" line names a folder only once that folder is listed. While a folder loads, or after it fails, it names nothing instead of the folder left behind.
- **Paths:** paths under the home folder the machine reports are written with `~`. A path too long for its line drops whole folders from the middle ("~/…/Concors/agent-sandbox") and keeps the last folder whole. The path field scrolls to show the end of the path.
- **Helper line:** removed. The Open button names the folder it opens ("Open agent-sandbox").
- **Timeouts:** a folder that times out reads "Couldn't read this folder." with the existing Retry. When the machine is a Mac, it adds "If macOS is asking for permission, allow it, then try again." The shared connection error is unchanged.

- **Files:**
  - `apps/desktop/src/workspace/folder-picker.tsx`
  - `project-setup-dialog.tsx`
  - new `folder-path.ts` with `folder-path.test.ts`
  - `e2e/projects.spec.ts` (new test)
  - `e2e/support/projects.ts` and `apps/mobile/e2e/mobile.spec.ts`, updated on purpose for the button's new name
- **Conflict-list overlap:** none.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1089 passed, 7 of them new for paths.
- **Desktop specs:** project-dialog-focus, sidebar-nav, projects, dialogs, folder-workspaces, sidebar-polish, terminal-clipboard, setup, github and corner-style. All passed apart from these:
  - `setup.spec.ts:163`: PRE-EXISTING.
  - `shortcuts.spec.ts:427`: PRE-EXISTING.
  - `github.spec.ts:228`: an avatar size off by 0.52 px against a 0.5 tolerance. It failed once and passed once with this change, and passed on clean code. It is flaky, in the clone repository picker, which this slice does not touch.
  - `window-controls.spec.ts`: it needs its own `playwright.window.config.ts`, and fails the same way on clean code under the default config. Not counted.
- **Mobile specs:** the `mobile.spec.ts` folder and workspace tests (3) passed.
- **New spec:** it fails on the old code and passes now. It checks that:
  - the Open button names the folder;
  - during a 4 s read, the old folder is not shown and Open is disabled;
  - a read that never answers shows "Couldn't read this folder." with Retry.
- **Reproduction:** in a fake home made in the temp folder, so no real home folder shows. The harness rewrote the daemon's `~` and its reported home.

  | Case                                      | Before                                                           | After                                                                                      |
  | ----------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | Normal folder: Open line                  | full `/private/var/…/agent-sandbox`, wrapping mid-word           | "Open ~/Documents/Holo Work/Concors/agent-sandbox"                                         |
  | Normal folder: button                     | "Open folder"                                                    | "Open agent-sandbox"                                                                       |
  | Normal folder: path field                 | showed its start                                                 | shows its end                                                                              |
  | 110-character folder name                 | wrapped mid-word over 3 lines; button "Open folder"              | "Open ~/…/<name>", wrapping only at the name's hyphens; button truncates inside the dialog |
  | Slow read (4 s)                           | still "Open <previous folder>"                                   | nothing; Open disabled until the new folder is listed                                      |
  | Unreadable folder                         | daemon's message, previous folder still named                    | daemon's message, nothing named                                                            |
  | Timed out, Mac (home under `/Users`)      | "Request timed out; check project setup history before retrying" | "Couldn't read this folder. If macOS is asking for permission, allow it, then try again."  |
  | Timed out, not a Mac (home under `/home`) | same old message                                                 | "Couldn't read this folder."                                                               |
  | Mobile demo                               | "Open /home/demo", "Open folder"                                 | "Open ~", "Open demo"; tap targets 44 px                                                   |

  The unreadable-folder message is the daemon's and was left unchanged (DECISION).

- **Review:** no ground-rule breaks.
  - **Fixed:** the path field did not scroll to the end after a failed read.
  - **Fixed:** the line's measurement did not allow for the app's font features or a late-loading web font. It now has a margin, refits once fonts load, and falls back to an ellipsis.
  - **Fixed:** a home of `/` and trailing separators were not handled, and folders were counted two different ways.
  - **Fixed:** a comment now says where the timeout message comes from.
  - **Fixed:** the spec's delay is now 4 s, per the ground rules.
  - **Logged:** a folder name too long for the line on its own still breaks, preferably at a hyphen, because there is no other way to show it whole.
  - **Logged:** the blank placeholder line is one line tall, so a two-line target still shifts the buttons.
  - **Logged:** the Open line and the Open button both start with "Open" (DECISION).

### Screenshots

`screens/open-folder-text-fixes/`, before and after, light and dark:

- `1-dialog-opened`
- `2-normal-folder`
- `3-long-folder-name`
- `4-slow-read-loading`
- `5-unreadable-folder`
- `6-timed-out-mac`
- `7-timed-out-not-mac`
- `8-from-empty-state`
- `9-clone-repository`
- `10-mobile-open-folder` (light only: the mobile demo ignores the emulated dark scheme)

### DECISIONS

- **Permission-denied wording (daemon change).** The daemon still says "This machine's user cannot access or create "…". Use the default ~/repos folder…", which is written for creating a project, not browsing. Rewording it needs a daemon change, or an error code the client can word itself.
- **How a Mac is detected.** No machine reports its OS. A machine counts as a Mac when the home folder it reports is under `/Users/`. Before its first answer, the desktop app treats this computer as a Mac when the app itself runs on one. A phone talking directly to a Mac gets no hint if the very first read times out. A daemon field for the OS would make this exact.
- **The Open line and the button repeat each other.** Both start with "Open" ("Open ~/…/agent-sandbox" and "Open agent-sandbox"). Should the line show just the path?
- **Clone's description.** The Clone repository dialog keeps "Bring a repository into your workspace." That is not the picker, so it was left alone, but it is the same kind of helper line.

## Slice 6: open-folder-layout

**PASSED.** The commit is the one that adds this entry ("Give the Open folder dialog places and a breadcrumb"). Took about 35 minutes (00:49 to 01:25).

### What changed

- **Layout:** Open folder now uses the Clone dialog's existing wide frame: a header, a body that takes the height, and a footer bar with Cancel and Open at the bottom right. Inside it:
  - a breadcrumb of the current folder on top, beside a hidden-folders toggle;
  - the filter field;
  - places on the left and the folder list on the right, filling the height.
- **Places:** Home, then Desktop, Documents and Downloads when home has them, then up to four recent folders. Recent folders are the folders that hold this machine's open and recently closed workspaces, which the app already keeps.
- **Breadcrumb:** each folder in it goes there. Its empty end, or ⌘L (Ctrl+L elsewhere), turns it into the path field. Enter goes there, and Escape or leaving the field goes back to the breadcrumb without closing the dialog. The Home, Up and Go buttons are gone.
- **Hidden folders:** the checkbox is replaced by the file tree's eye toggle.
- **Title:** reads "Open folder on <machine>" when the account has other machines.
- **Phone:** places become a scrolling row of chips above the list, and every control is at least 44 pt.

- **Files:** `apps/desktop/src/workspace/folder-picker.tsx`, `folder-path.ts` and its test, `project-setup-dialog.tsx`, and `apps/desktop/src/App.tsx`. App.tsx passes the machine name and reads the switcher's machine list from its cache, which adds no new kind of request.
- **Specs updated on purpose:** `e2e/support/projects.ts`, `e2e/projects.spec.ts`, `corner-style.spec.ts`, `project-dialog-focus.spec.ts` and `apps/mobile/e2e/mobile.spec.ts`. They now open the path field with "Type a path" instead of Go.
- **New spec:** in `e2e/projects.spec.ts`, for the breadcrumb, ⌘L, Escape and Places.
- **Conflict-list overlap:** `App.tsx` is changed by both prototype branches. This edit is 6 lines next to the selected machine.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1093 passed, including breadcrumb, parent, join, recents and typed-path cases.
- **Desktop specs:** project-dialog-focus, sidebar-nav, projects (also 3 repeats, 9 of 9), dialogs, folder-workspaces, sidebar-polish, terminal-clipboard, corner-style, machine-selection, setup and github.
  - All passed apart from the known `setup.spec.ts:163` and the flaky `github.spec.ts:228`.
  - `projects.spec.ts:7` failed once in a long run and passed 3 times in a row on its own.
- **Mobile suite:** all 80 passed.
- **Reproduction**, in a fake home "sam" with Documents/Holo Work/Concors/{agent-sandbox, concors}, Desktop, Downloads, Music and .config:

  | Check                                                | Result                                                                                                                                      |
  | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
  | Mouse clicks to open `~/Documents/Holo Work/Concors` | before: 6 ("+", Open folder, Documents, Holo Work, Concors, Open)                                                                           |
  |                                                      | after, through the list: still 6                                                                                                            |
  |                                                      | after, with the recent place: 4 ("+", Open folder, Concors, "Open Concors")                                                                 |
  | Places' Documents                                    | reaches ~/Documents in one click from any folder                                                                                            |
  | Breadcrumb                                           | a crumb went up; Type a path, then Escape, came back with the dialog open; ⌘L focused the field                                             |
  | Hidden folders                                       | toggle showed and hid `.config`                                                                                                             |
  | Slow read (4 s)                                      | the breadcrumb already showed the folder being loaded, and Open waited                                                                      |
  | Timed-out read                                       | "Couldn't read this folder." with Retry, as slice 5 left it                                                                                 |
  | Title                                                | "Open folder on This computer" with a second test machine present; "Open folder on Second machine" after switching. Fake home "robin" there |
  | Phone demo                                           | places in a row, breadcrumb and chips 44 pt tall, list 208 px, "Open demo"                                                                  |

- **Review:**
  - **Fixed:** setup progress rendered below the new frame. It now sits in the footer bar.
  - **Fixed:** leaving the path field kept the abandoned text. It now restores the path.
  - **Fixed:** focus was lost after Enter.
  - **Fixed:** Escape was caught during IME composition.
  - **Fixed:** during an error, places and the breadcrumb highlighted the previous folder. They now follow the folder asked for.
  - **Fixed:** on the phone, the list was 160 px and the breadcrumb and "Type a path" were under 44 pt.
  - **Fixed:** there was no spec for Escape, ⌘L or Places.
  - **Not done:** starting in the parent of the newest workspace (DECISION).
  - **Logged:** the phone title, the capital "This computer", and recents ordering and labels (DECISIONS).
  - **Removed:** one screenshot run had shown the real home folder for the second machine. Both files were deleted before anything was committed, and the shots were retaken in a fake home.
  - The temp-folder path in `after-4-typing-a-path` is the test's own temp folder, not home.

### Screenshots

`screens/open-folder-layout/`:

- `before-` and `after-1-opened-at-home-{light,dark}`
- `before-` and `after-2-three-levels-down-{light,dark}`
- `after-3-recent-place-{light,dark}`
- `after-4-typing-a-path-{light,dark}`
- `after-5-hidden-folders-shown-{light,dark}`
- `after-6-slow-read-{light,dark}`
- `after-7-timed-out-{light,dark}`
- `before-` and `after-8-second-machine-{light,dark}`
- `before-` and `after-9-mobile-open-folder-light` (the mobile demo ignores emulated dark mode)

### DECISIONS

- **Start folder.** The dialog still starts at `~`. The app does not record when a workspace was opened, only the order of open workspaces and when closed ones closed. So "the parent of the most recently opened workspace" is not known. Using the newest closed one, or the last open one, would be a guess. The recent places put that folder one click away instead.
- **Recent places.** These are the folders that hold this machine's workspaces: closed ones newest first, then open ones, at most four. Workspace folders themselves are not listed, because opening one only focuses that workspace. Two recents with the same name are told apart only by their tooltip.
- **Native Open window.** The macOS Open window was not added; it needs a new Tauri plugin.
- **Phone title.** On the phone the title stays "Open folder": the mobile shell does not pass a machine name, and the change would be in `mobile/shell.tsx`.
- **Machine name capitalisation.** The title uses the switcher's own label, so it reads "Open folder on This computer", capitalised.

## Slice 7: open-folder-select-and-keys

**PASSED.** The commit is the one that adds this entry ("Select folders with a click and open them from the keyboard"). Took about 15 minutes (01:25 to 01:40).

### What changed

- **Mouse:** a click picks a folder and a double click goes into it. Open opens and names the picked folder, or the one shown when nothing is picked. The "Open …" line under the list follows the same rule.
- **Touch:** a tap still goes in, and there is no double tap.
- **Keyboard:** Up and Down move the pick, Enter goes in, ⌘↑ (Ctrl+Up elsewhere) goes to the parent, and ⌘L types a path. Escape leaves the path field first, then closes the dialog. None of these act from the filter or path fields.
- **Focus:** after going in or up from the list, focus moves to the new folder's first row. The picked row uses the existing selected style (`bg-muted`), and keyboard focus adds the standard ring.
- **Reset:** the pick is cleared when the folder changes, and when the filter or the hidden-folders toggle hides it.

- **Files:** `apps/desktop/src/workspace/folder-picker.tsx`, and `e2e/projects.spec.ts`. The spec has one new test; the main test now double-clicks to go into a folder.
- **Conflict-list overlap:** none.

### Gate

- **Format, type-check, unit tests:** clean. Lint has only the 2 PRE-EXISTING warnings. Desktop unit tests: 1093 passed.
- **Desktop specs, all passed:** projects (twice in a row), project-dialog-focus, sidebar-nav, dialogs, folder-workspaces, sidebar-polish, terminal-clipboard, corner-style and machine-selection.
- **Mobile specs:** the `mobile.spec.ts` folder tests passed.
- **Reproduction**, in the fake home "sam":

  | Check                                          | Result                                                                                                                                  |
  | ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
  | Keyboard only, `~/Documents/Holo Work/Concors` | 19 keys from the sidebar's "+": Enter, the menu, Tab into the list, Down and Enter twice, Down to Concors, Tab to "Open Concors", Enter |
  | Mouse only, same folder                        | 6 presses: "+", Open folder, the Documents place, double click Holo Work, click Concors, "Open Concors"                                 |
  | Touch, phone demo                              | one tap on a folder went into it, as before                                                                                             |
  | Screen reader names                            | the list is a `listbox` named "Folders on this machine" with options and `aria-selected`; the button's name is "Open Concors"           |

- **Review:** no ground-rule breaks.
  - **Fixed:** the filter or the hidden toggle could hide the picked folder while Open still opened it. The pick is now cleared.
  - **Fixed:** focus fell to the page after ⌘↑, a double click, or going into an empty folder.
  - **Fixed:** arrow keys acted with modifiers held, and while the dialog was disabled or loading.
  - **Fixed:** the focus ring was too faint.
  - **Fixed:** the ⌘L comment was stale.
  - **Fixed:** the test's "nothing happened" checks passed before the keys could act. They now read once, after a wait.
  - **Logged, not changed:**
    - Escape does not clear a pick; the brief gives Escape to the path field, then the dialog.
    - Space, Home and End are not handled.
    - The "Folder list is limited" note sits inside the listbox.
    - Touch is detected by the pointer type of the click, plus the phone layout. A tap would only pick on a large touch screen that reports clicks without a pointer type. That does not happen on the platforms the desktop app runs on.

### Screenshots

`screens/open-folder-select-and-keys/`:

- `before-1-list-{light,dark}`
- `after-2-keyboard-concors-picked-{light,dark}`
- `after-3-keyboard-open-focused-{light,dark}`
- `after-4-mouse-concors-picked-{light,dark}`
- `before-` and `after-5-mobile-tap-went-in-light`. The two are the same, because a tap still goes in. The demo's folder is empty inside.

### DECISIONS

- **Fewer keys for the keyboard path.** Most of the 19 keys are Tabs through the breadcrumb, toggle, filter and places to reach the list. The list could take focus when the dialog opens, so typing letters and arrows works at once.
- **Escape with a pick.** Should Escape clear a picked folder before it closes the dialog?

---

## Review fixes, 9 Dec

Run on `polish-core-ux`, started 2026-12-09. `origin/main` had not moved since `fae6f010`, so no merge was needed.

### Fix 0: remove-setup-screenshots: PASSED

Commit: see `git log`; "Remove setup screenshots that show a real home folder".

- **What changed:** all 45 images in `screens/core-ux-setup/` are deleted, because some showed the real home folder and username. The README no longer names real folders or links the images, and it says that commit `a391c92` still holds them. Its numbers and `conflict-files.txt` are unchanged. One mention of the username in this log now reads "the team".
- **Files touched:** `screens/core-ux-setup/*.png` (deleted), `screens/core-ux-setup/README.md`, `screens/core-ux-round-log.md`.
- **Conflict overlaps:** none (no source files).
- **Other screenshot folders:** every image in `open-folder-text-fixes`, `open-folder-layout` and `open-folder-select-and-keys` that shows a path was opened and checked, plus samples from the other four folders. All show the fake homes ("sam", "robin", `/var/folders/…/coreux-…`) or the mobile demo's. None shows the real username or the real home folder's path, so none was retaken. The fake home "sam" does copy real folder names: `Documents/Holo Work/Concors/{agent-sandbox, concors}` is the chain this repo sits in on the dev Mac, taken from the setup brief's example. New screenshots in this run use neutral folder names.
- **Gate:** format clean on the changed Markdown. No code, so no lint, type-check, unit or e2e change. `grep` finds no username or real path in `screens/`.
- **Review:** no rule breaks. Fixed: a README line still pointed at a deleted image, and the "counted, not clicked" line had lost its reason. Logged: the fake home "sam" uses real folder names (see the DECISION below).
- **Screenshots:** none; this fix only removes them.
- DECISION: history was not rewritten, so commit `a391c92` on `polish-core-ux` still holds the setup images with the real home folder. Removing them for good needs a history rewrite and force-push, which this run may not do. The dev mate should decide whether that is needed before the branch merges.
- DECISION: 34 screenshots in `open-folder-layout` and `open-folder-select-and-keys`, and some lines of this log, show the fake home "sam" with the real folder names `Holo Work`, `Concors` and `agent-sandbox`, but no username. They were kept. Retake them with neutral names if those folder names should not be public.

### Fix 1: activity-row-running-screenshots: PASSED

Commit: "Retake the running-turn activity row screenshots".

- **What changed:** the 8 running-turn shots in `screens/activity-row-labels/` were 13 by 120 px, because last night's crop used the phone width (`390 - x`) at desktop size. They are retaken at the full 1360 by 850 window. Each shows the "Review the workspace…" fixture turn while it runs, with the row closed and opened, before (`origin/main` source) and after, light and dark. No code changed.
- **How:** both builds were held at the same point: the daemon's messages were held back once the task list read "2 of 3 tasks" (the after build's row then reads "3 steps"), so the turn stayed running while the row was scrolled into view and shot. They were released afterwards and the turn finished normally ("Worked for 7s"). That hold is why the status line's timer reads 10 to 11 s in the shots.
- **What the retake shows:** before, the row reads "Activity" while the turn runs; after, it reads "3 steps".
- **A problem the retake shows (not fixed, no code change in this fix):** the row reads "3 steps", but opening it shows only one step, "Ran rg --files". The other two are in a separate "Ran 2 commands" group further down the same turn. The count is for the whole turn, while the opened row lists only the steps before the first reply.
- **Files touched:** the 8 PNGs and this log.
- **Conflict overlaps:** none.
- **Gate:** format clean on this log. No code, so no lint, type-check, unit or e2e change. All 8 files checked at 1360 by 850.
- **Review:** one finding, fixed: the first before set was held earlier in the turn than the after set. Both were retaken at the same point.
- **Screenshots:** `screens/activity-row-labels/{before,after}-running-turn-header-{closed,opened}-{light,dark}.png`.
- DECISION: should the running row count only the steps it opens to, or should opening it show every step in the turn? Today it counts 3 and shows 1 when the turn's steps are split by a reply.

### Fix 2: reply-footer-no-zero-seconds: PASSED

Commit: "Don't show Worked for 0s under a reply".

- **What changed:** the footer under a turn's last reply no longer says "Worked for 0s". A turn under a second shows only Copy and Fork there; a turn of a second or more still reads "Worked for 3s". The activity row already drops "0s" the same way.
- **Files touched:** `apps/desktop/src/agents/timeline-item.tsx`; specs `e2e/attachment-errors`, `chat-primitives`, `chat`, `dictation`, `sidebar-rail`, `slash-commands`, `small-panes`, `sub-agent-pane`, `supervisor` (`.spec.ts`).
- **Specs:** 9 specs used "Worked for" under a fixture reply as their sign that a turn had finished, and those turns take under a second, so all 9 failed on purpose. They now wait for the final reply's "Copy message" button, which shows once per finished turn. `chat.spec.ts` also checks that the quick "hello again" reply shows no time, which covers this fix.
- **Conflict overlaps:** `timeline-item.tsx` is on the list (`origin/prototype-bot-workflow` and `origin/prototype-overview-first`). The edit is 3 lines inside the reply footer.
- **Gate:** format, type-check clean; lint has only the 2 PRE-EXISTING warnings. Desktop unit tests 1093 passed. The 10 spec files that touch "Worked for" (with `agent-composer`): 51 passed.
- **Reproduced:** before, two "hello" replies each read "Worked for 0s"; after, neither shows a time. The 7 s fixture turn still reads "Worked for 7s" (fix 1's run).
- **Mobile:** the phone demo never records a turn's time, so its footer shows only Copy and Fork in both builds. The phone demo ignores dark mode, so its shots are light only.
- **Review:** no rule breaks. Logged, not changed:
  - A turn with no reply and no activity row still shows its own "Worked for 0s" line, because the time has nowhere else to go. That is not under a reply, so it is outside this fix.
  - The specs now wait on the reply's Copy button, which shows once the agent stops working, not on the turn's own time record. The test daemon reports the turn as started before any reply, so the order holds.
  - The phone before and after shots are the same image, as noted above.
- **Screenshots:** `screens/reply-footer-no-zero-seconds/{before,after}-reply-under-1s-{light,dark}.png`, `{before,after}-mobile-reply-light.png`.
- DECISION: a turn with no reply and no activity row still shows a bare "Worked for 0s" line in the timeline. Hide it too?

### Fix 3: sub-agent-pinned-row-steady: PASSED

Commit: "Keep the pinned sub-agent row steady while scrolling".

- **What changed:** the strip above the composer now lists only the sub-agents that are working, whatever the scroll position. A sub-agent leaves it as soon as it finishes, fails or is interrupted, and its card in the timeline shows how it ended. Last night's check of whether the card is on screen is gone, so scrolling never adds or removes the strip, and the composer and timeline stay put.
- **Same word for the same state:** the strip no longer shows finished, failed or interrupted sub-agents at all, so "Failed" in the strip against "interrupted" on the card can't happen. While it works, both read the same: the step count and the running time.
- **Files touched:** `apps/desktop/src/agents/pinned-sub-agents.tsx`, `apps/desktop/src/agents/chat.tsx`, `apps/desktop/src/agents/running-sub-agents.ts` (doc comment only), `e2e/sub-agent-pane.spec.ts`.
- **Conflict overlaps:** `chat.tsx` is on the list (both prototype branches). The edit is one word in an import and one in a call: the strip is now given `runningSubAgents`, which already existed, instead of `pinnedSubAgents`.
- **Spec:** `sub-agent-pane.spec.ts` now checks that a working sub-agent is pinned while its card is on screen, and that the strip is gone once it finishes. That replaces last night's checks for the opposite.
- **Reproduced, with the "background" fixture plus "long-reply", messages held back so the sub-agent kept working, then 24 wheel steps up and down:**

  | State              | Before: strip shown           | Before: timeline bottom | After: strip shown | After: timeline bottom |
  | ------------------ | ----------------------------- | ----------------------- | ------------------ | ---------------------- |
  | Sub-agent working  | came and went with the scroll | 605 and 567 px          | always             | 567 px                 |
  | Sub-agent finished | came and went with the scroll | 605 and 567 px          | never              | 605 px                 |

  The composer's text box stayed at 716 px throughout; the strip takes its height from the timeline, so the timeline's bottom edge is what moved.

- **Gate:** format and type-check clean; lint has only the 2 PRE-EXISTING warnings. Desktop unit tests 1093 passed. `sub-agent-pane`, `chat` and `supervisor` specs: 21 passed.
- **Review:** no rule breaks. Fixed: the first version filtered finished ones inside the strip while `chat.tsx` still passed them, and `pinnedSubAgents`' comment still described the old strip. Not changed: `pinnedSubAgents` and its unit test still return the latest batch's finished sub-agents, because `runningSubAgents` builds on it; the card's `data-sub-agent` attribute, now unread, came from `main`.
- **Mobile:** the phone demo's only sub-agent has finished, so neither build pins anything there, and the timeline held still while scrolling. Light only (the demo ignores dark mode).
- **Screenshots:** `screens/sub-agent-pinned-row-steady/{before,after}-{running-at-bottom,running-card-in-view,ended-card-in-view,ended-at-bottom}-{light,dark}.png`, `{before,after}-mobile-light.png`.
- DECISION: a finished sub-agent's result can no longer be opened from the strip; it is opened from its card in the timeline. Last night's "latest batch stays pinned, finished" behaviour is gone by this rule.

### Fix 4: cards-stay-during-save: PASSED

Commit: "Keep the account cards in place while a workspace change saves".

- **What changed:** the account card ("Connect your ChatGPT account", and the install card) and the usage-limit card above the composer now hide only while the machine is not ready. A workspace change saving no longer hides them, so the composer stays put. Their buttons stay usable during a save: they ask the machine about accounts, installs and plan usage, which a layout save does not touch, so there was nothing to disable.
- **Files touched:** `apps/desktop/src/agents/chat.tsx`.
- **Conflict overlaps:** `chat.tsx` is on the list (both prototype branches). The edit is 3 lines where the two cards are placed, plus one `reachable` line.
- **Reproduced, with two chat panes, a 4 s delay on every daemon message, and the split dragged 200 px:**

  | Build  | Account cards during the save | Composer top in each pane          |
  | ------ | ----------------------------- | ---------------------------------- |
  | Before | both gone for 4.0 s           | 469 px, then 407 px, back at 4.0 s |
  | After  | both stay                     | 469 px throughout                  |

- **Not reproduced:** the usage-limit card needs a chat that has hit a plan limit, which this check did not set up. It uses the same gate, so it follows the account card; `usage-limit.spec.ts` passes.
- **Gate:** format and type-check clean; lint has only the 2 PRE-EXISTING warnings. Desktop unit tests 1093 passed. Specs `agent-accounts`, `chat-chrome`, `attachment-uploads`, `image-paste`, `small-panes`, `subscriptions`, `supervisor-overview`, `terminal-cli-install`, `supervisor-mentions`, `usage-limit`, `composer-reconnect`, `pane-resize`, `chat`: 48 passed.
- **Review:** no rule breaks; the buttons are confirmed safe during a save (account and provider requests only, none a workspace command). Logged, not changed, as side effects of the same gate:
  - The cards also stay while a new workspace is being created, and in the short window after a reconnect before the first workspace snapshot arrives. In that window the account card may send its read-only account check.
  - The cards now keep their state across a save. Before, every save unmounted them: a dismissed usage-limit card came back, the account card checked the account again, and the chat's start error flickered back for the length of the save.
  - On the phone, the same gate applies the same way.
- **Mobile:** not shot. The phone demo shows no account card and has no slow save to hold back; the phone uses the same `Chat` and the same gate.
- **Screenshots:** `screens/cards-stay-during-save/{before,after}-0.5s-into-4s-save-{light,dark}.png`, `{before,after}-after-save-{light,dark}.png`.

### Fix 5: open-folder-review-fixes: PASSED

Commit: "Tidy the Open folder dialog after review".

- **What changed in Open folder:**
  - The "Open ~/…" line is gone; the button names the folder ("Open acme"), and the breadcrumb shows where it is. At home the button keeps the folder's own name ("Open sam").
  - The breadcrumb starts with the Home icon and the word Home, not the account's folder name.
  - The path field opens with the `~` form of the folder shown ("~/Documents/Projects/acme"), not the full path.
  - Highlights: one place at most is current (a recent folder that is already a place, such as Documents, is no longer listed twice). Hover is `hover:bg-muted/50`, lighter than the current or picked `bg-muted`, the same pair as the setup step's choices. The keyboard cursor is the focus ring, now also on places and crumbs, where focus used to look the same as current. With nothing picked, no row has a fill.
  - The folder list takes focus when the dialog opens, so the arrow keys work at once.
  - The filter field sits over the folder list only.
  - Two recent places with the same name show the folder that holds each as quiet text ("acme Projects", "acme archive"), only when the names clash.
  - The title reads "Open folder on this computer" in lower case inside the sentence. The phone gets the machine name in its title when its account has more than one machine.
  - After a read fails, the breadcrumb and places show the folder that was asked for, which Retry reads again. Before, they showed the folder left behind (found while checking timed-out reads).
  - Phone rows were 35.75 px tall (`min-h-11` is 2.75 × the app's 13 px rem); they now use the existing `mobile-tap-target` and are 44 px, like the other controls (found while checking touch targets).
- **Clone repository:** "Bring a repository into your workspace." is gone. The title, the "1 Repository, 2 Destination" steps and the source switch say what it does; the steps stay.
- **Keyboard only, from the sidebar's "+" to opening a folder three levels down (`~/Documents/Projects/acme`):** 13 keys, was 19. Enter on "+", Down to Open folder, Enter; Down to Documents, Enter; Down to Projects, Enter; Down twice to acme; Tab twice to "Open acme", Enter.
- **Files touched:** `apps/desktop/src/workspace/folder-picker.tsx`, `folder-path.ts` and `folder-path.test.ts` (the path-shortening helper, used only by the removed line, is gone with its tests), `project-setup-dialog.tsx`, `apps/desktop/src/App.tsx`, `apps/desktop/src/mobile/shell.tsx`; specs `e2e/dialogs.spec.ts` (Clone has no description now) and `e2e/projects.spec.ts` (no "Open …" line).
- **Conflict overlaps:** `App.tsx` (both prototype branches): the `machineName` value only. `mobile/shell.tsx` (one branch): one `machineName` prop.
- **Where the picker is used:** Open folder from the Workspaces "+" menu, the empty state and the command palette (all one dialog), on desktop and phone. Clone repository shares the dialog, not the picker; the new-project flow doesn't use it. All were opened.
- **Gate:** format and type-check clean; lint has only the 2 PRE-EXISTING warnings. Desktop unit tests 1091 passed (2 fewer: the removed helper's). Specs `dialogs`, `corner-style`, `github`, `project-dialog-focus`, `projects`, `sidebar-nav`: 22 passed; `shortcuts.spec.ts:427` fails as PRE-EXISTING. Phone `mobile.spec.ts` 52 passed; `e2e-direct` `clone` and `direct` 2 passed.
- **Checked by hand in the harness:** mouse (double click in, click to pick), keyboard (arrows, Enter, ⌘L, Escape, the count above), touch (phone demo, a tap goes in), a 4 s read (loading, then listed) and a dropped read (timed out, Retry). Light and dark on desktop; light on the phone (the demo ignores dark mode). The phone demo has one machine, so its title stays "Open folder"; the title with a machine name there was not seen.
- **Review:** no rule breaks; all bullets done. Fixed after review:
  - The first listing took focus even when the person had already clicked or typed in the dialog during a slow read, which closed a path field being typed in. It now takes focus only if nothing was touched meanwhile. A listing no longer overwrites the path being typed. Checked with a 4 s first read: ⌘L, typing, and the field kept focus and text.
  - After a failed read, ⌘↑ and ⌘L now act on the folder asked for, matching the breadcrumb.
  - A clashing recent folder that sits in home is labelled "Home", not the account's folder name.
  - A failed first read puts focus on Retry.
  - The phone counts only machines that are not deleted, as the desktop does.
  - Logged, not changed: two clashing recents whose holders share a name too both show that name; recents that duplicate a place are dropped after the cap of 4, so Recent can show fewer than 4. Phone place buttons measure 44 px already. In shot 3 the keyboard cursor and the pick are on the same row, because the arrow keys pick as they move.
- **Screenshots:** `screens/open-folder-review-fixes/{before,after}-{1-opened-at-home,2-three-levels-down,4-recent-names-clash,5-typing-a-path,6-slow-read,7-timed-out,8-this-computer,8-second-machine,9-clone-repository}-{light,dark}.png`, `after-3-picked-cursor-hover-{light,dark}.png`, `{before,after}-10-mobile-open-folder-light.png`. The fake home is "sam" with neutral folder names; the before shots of the path field show its temp path, with no username.

---

## System Open folder window, 9 Dec (branch `feat/native-open-folder`)

Approved feature, on its own branch from `polish-core-ux` at `3de2e5dd`.

- **What changed:** in the desktop app, with this computer selected, "Open folder" opens the operating system's own folder window, from every place that opened the Open folder dialog (the Workspaces "+" menu, the empty state, the command palette and first-run setup all go through `openProjectDialog`). It picks one folder, is titled "Open folder", and starts in the folder that holds the workspace added last on this computer, else home. A picked folder is opened with the same request the in-app dialog's Open button sends (`startProject`, now shared by both), and the app moves to the workspace once its setup is done. Closing the window does nothing. If opening the picked folder fails, the in-app dialog opens at that folder with the error, so its message and Retry show. If the window cannot be shown, the in-app dialog opens instead, without a word. A remote machine, the browser build and the phone keep the in-app dialog; Clone repository is unchanged.
- **Dependency and permission:** `tauri-plugin-dialog = "~2.7.3"` (Rust) and `@tauri-apps/plugin-dialog` `~2.7.3` (JS). 2.8 and later need a newer Tauri than the 2.11.5 locked here. Its `tauri-plugin-fs` dependency is locked at 2.5.2, the newest that accepts Tauri 2.11; letting Cargo choose had bumped Tauri to 2.12 and about 70 other crates. The lockfile now only adds `tauri-plugin-dialog`, `tauri-plugin-fs`, `rfd` and the Windows crates `rfd` needs. Registered in `src-tauri/src/lib.rs`; the one permission `dialog:allow-open` is granted in `capabilities/default.json`. No other native change.
- **Files:** `apps/desktop/src-tauri/{Cargo.toml,Cargo.lock,src/lib.rs,capabilities/default.json}`, `apps/desktop/package.json`, `pnpm-lock.yaml`, `apps/desktop/src/tauri/{pick-folder.ts,index.ts}`, `apps/desktop/src/mobile/native-platform.ts` (the phone's stand-in, which always falls back), `apps/desktop/src/workspace/{open-folder.ts,open-folder.test.ts,start-project.ts,start-project.test.ts,project-setup-dialog.tsx,folder-picker.tsx}`, `apps/desktop/src/App.tsx`.
- **Gate:** format, lint (only the 2 PRE-EXISTING warnings), type-check, all unit tests (desktop 1099, with 8 new: system window on this computer in the desktop app; in-app for a remote machine, the browser build and the phone; cancel does nothing; a window that fails falls back; a failed open reopens in-app at the folder; the start folder; setup done and failed). Unchanged browser specs `projects`, `project-dialog-focus`, `dialogs`, `corner-style`, `sidebar-nav`, `github`: all pass; `setup.spec.ts:163` fails as PRE-EXISTING. Phone `mobile.spec.ts`: 52 passed. `cargo check`: passes. `tauri dev` built and launched the app (window on screen), with its own temp data folder and a one-off identifier passed on the command line, so it shared nothing with the installed app; it was then stopped.
- **Review:** native side and scope clean: only the dialog plugin, only `dialog:allow-open`, the lockfile only adds, and the in-app dialog is untouched for a remote machine, the browser build, the phone and Clone. Fixed: a failure that comes back after the person opened another dialog, or switched to another machine, no longer takes over that dialog or opens on that machine. The fallback error text reuses the existing "Could not start project setup", so no new UI text is added. Logged, not changed: waiting for a setup to finish has no time limit, so if the connection drops after the machine accepted the folder, neither the workspace nor the fallback dialog appears (the daemon marks unfinished setups failed when it restarts). While a picked folder is being set up, nothing shows progress and there is no Cancel; an open folder sets up at once.
- **Not tested here:** the system window itself. Driving it needs macOS Accessibility permission, which this session does not have, so cancel, pick and the start folder were not tried in the real window. It needs a hand test on a Mac.
- **Screenshots:** `screens/native-open-folder/in-app-dialog-second-machine-{light,dark}.png` (a second machine still gets the in-app dialog) and `in-app-dialog-browser-build-{light,dark}.png` (the browser build still gets it for this computer). The system window was not captured: it would show the real home folder.

## Final batch, 9 Dec

### Fix A1: activity-row-count-matches: PASSED

Commit: "Count only the steps an activity row opens to".

- **What changed:** a turn's activity row now counts the rows it opens to, not every step in the turn. A run of steps between two messages opens as one summing line once it holds two calls or more ("Ran 2 commands"), and as its own rows otherwise; the count adds those up across every run in the turn, including runs a reply splits off. The same count stands in for a time on short, failed and interrupted turns. The rule lives in one helper the row and the run both use, so the two cannot drift apart.
- **Files:** `apps/desktop/src/agents/step-groups.ts` (`summedRun`, `runShownRows`), `step-groups.test.ts`, `turn-activity.tsx`.
- **Conflict overlaps:** none of the three is on the list.
- **Reproduced, the "Review the workspace…" fixture held at "2 of 3 tasks":** before, the row read "3 steps" and opened to 2 rows ("Ran rg --files" under the row, "Ran 2 commands" after the reply); after, it reads "2 steps" and opens to the same 2. A turn with its steps together ("primitive-failed-command") reads "1 step" and opens to 1 row, before and after.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1092 passed (1 new). Specs that read the count (`agent-composer`, `chat-primitives`, `chat-to-workspace`, `chat`, `chat-switch-scroll`, `composer-reconnect`, `composer-short-pane`, `composer-one-row`, `supervisor`, `sub-agent-pane`, `agent-keyboard`): 46 passed; `agent-keyboard.spec.ts:28` fails as PRE-EXISTING. Phone `e2e-direct/direct.spec.ts`: passed.
- **Screenshots:** `screens/activity-row-count-matches/{before,after}-{1-split-running-closed,2-split-running-opened,3-split-running-opened-second-run,4-together-opened}-{light,dark}.png`.
- **Review:** no rule breaks, no change beyond the fix; the count matched the rows in every case checked (thinking only, one call with thinking, two calls up, runs split by replies or cards, failures, approvals, sub-agent cards). Logged as DECISIONs below: two side effects of the rule.
- DECISION: while a turn runs, the count can go down: one thought and one call read "2 steps", and when a second call joins that run it becomes one summing line, "1 step".
- DECISION: ten calls together read "1 step", because they open to one summing line.
- DECISION: a summing line counts as one row, so "2 steps" can open to "Ran rg --files" and "Ran 2 commands", three calls in all. That follows the rule as written; counting calls instead would bring back the mismatch with the rows.

### Fix A2: no-bare-zero-seconds-line: PASSED

Commit: "Don't show Worked for 0s on an empty turn".

- **What changed:** a turn under a second that has no reply and no activity row no longer shows a "Worked for 0s" line of its own; nothing is shown for it. A turn of a second or more still gets its line ("Worked for 4s").
- **Every place that could print "Worked for 0s", and what each does now:**
  - The activity row (`turn-activity.tsx`): already showed the step count instead (overnight slice 3).
  - The reply footer (`timeline-item.tsx`, the assistant row): already dropped it (fix 2 of the review fixes).
  - The bare turn line in the chat (`completedTurnFooters` in `duration.ts`): now hides the line when it would read "0s", so no empty row is left in the timeline.
  - The same bare line in the sub-agent panel's timeline, which draws rows through `TimelineItem` directly: `TimelineItem` now draws nothing for it.
  - Running timers (`activity.tsx`, the sub-agent card and pinned row) count up while working and never say "Worked for"; the card and pinned row already hide 0s.
- **Files:** `apps/desktop/src/agents/duration.ts`, `duration.test.ts` (1 new test), `timeline-item.tsx`, `e2e/chat.spec.ts`.
- **Conflict overlaps:** `timeline-item.tsx` (both prototype branches): the system-row branch only.
- **Reproduced with the "question" fixture, which ends the turn as soon as the question is answered:** before, the timeline read "Questions: Which color?: Blue" then "Worked for 0s"; after, only the answer.
- **Spec:** `chat.spec.ts` waited for that bare line as the question turn's finish. It no longer does; once the next turn has replied, it checks that the question turn shows no time.
- **Review:** no rule breaks; every place is covered (the chat, the sub-agent panel, the reply footer, the activity row; the phone loads the same bundle). Fixed: the spec's first version could pass before the question turn had ended. Not changed: the sub-agent panel's path has no unit test of its own; it is the same check in `TimelineItem`.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1093 passed. Specs `agent-composer`, `chat`, `chat-primitives`, `supervisor`, `sub-agent-pane`: all pass.
- **Screenshots:** `screens/no-bare-zero-seconds-line/{before,after}-empty-turn-{light,dark}.png`.

### End of Part A: checks on the whole branch

- Format and type-check clean; lint only the 2 PRE-EXISTING warnings.
- Unit tests all pass (desktop 1093, daemon 776, mobile 251, and the packages).
- The whole desktop browser suite (374 tests): 47 failed in the long run, and 40 of them passed when run again. The 7 that failed again are all PRE-EXISTING: `agent-keyboard.spec.ts:28`, `files.spec.ts:267`, `setup.spec.ts:163`, `shortcuts.spec.ts:427`, and `window-controls.spec.ts` (3 tests, which need their own config).

### Fix B1: native-open-folder-progress: PASSED (branch `feat/native-open-folder`)

`polish-core-ux` (with Part A) was merged in first, with a merge commit; the only conflict was this log, where both branches had added a section, and both were kept.

Commit: "Show progress while a picked folder opens, and give up after a limit".

- **What changed:** from the moment the system folder window closes with a folder until the workspace appears, a notice at the top of the window reads "Setting up your project…" with a turning spinner. If the setup has not finished after 20 seconds, or the connection drops, the in-app Open folder dialog opens at that folder with its existing message, "Could not start project setup", as a failed open already did. Picking the same folder again while it is still being set up starts nothing new; the first setup carries on.
- **The loading pattern reused:** the in-app Open folder dialog's own: its LoaderCircle spinner (the Open button's busy state) and its words for a project being set up ("Setting up your project…", from its progress section), shown in the notice the app already uses at the top of the window for a new workspace's error (same markup and motion). No new component or copy.
- **Files:** `apps/desktop/src/App.tsx`, `apps/desktop/src/workspace/start-project.ts` (the 20 s limit and the dropped connection), `start-project.test.ts`, `open-folder.ts` (a folder already being set up is not set up again), `open-folder.test.ts`.
- **Checked in the browser build with the desktop bridge faked** (the app believing it runs in Tauri, the system window returning a temp folder, the local daemon being the e2e one), with daemon messages held back:

  | Case                                      | Before                                        | After                                                                                                  |
  | ----------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
  | Every message held 4 s                    | nothing shows; the workspace appears at 4.5 s | the notice shows from 0.5 s; the workspace appears at 4.4 s and the notice goes                        |
  | Setup status never sent                   | nothing shows, ever                           | the notice shows; at 20.7 s the in-app dialog opens at the folder with "Could not start project setup" |
  | Connection dropped mid-setup              | nothing shows, ever                           | the in-app dialog opens 0.8 s after the drop, with the same message                                    |
  | Same folder picked twice while it sets up | (not reached)                                 | one notice, one setup, one workspace                                                                   |

  In the never-answers case only the status messages were held back, so the daemon did open the folder behind the dialog; a daemon that really hangs would not.

- **Unit tests (new):** the setup gives up at 20 s with the dialog's message and stops listening; it gives up when the connection drops; a folder still being set up is not set up again, while another folder is.
- **Gate:** format, type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1106 passed. Specs `projects`, `project-dialog-focus`, `dialogs`, `sidebar-nav`, `setup`: 13 passed, `setup.spec.ts:163` PRE-EXISTING. `cargo check` passes.
- **Review:** no blockers. Fixed: the 20 s limit now runs from the moment the system window closes, the start request included (it used to start after the request, which has its own 10 s limit); a connection already gone when the wait starts is caught at once; the same-folder check ignores a trailing separator; the notice hides, and the app does not switch view, when another machine was chosen meanwhile; the spinner stops under reduced motion. Logged, not changed:
  - After the limit or a drop, the daemon may still finish setting the folder up. The folder is then no longer guarded, so Open in the fallback dialog, or another pick, can start a second setup of it.
  - The same-folder check compares paths as given (after dropping a trailing separator), not by case or through links; the system window gives the same path for the same folder.
  - The notice copies the new-workspace error notice's classes rather than sharing them, and the two would overlap if both showed at once.
- **Also changed in this commit:** one line of this log ("It needs a hand test on a Mac.") no longer names the username, so neither branch tip does.
- **Screenshots:** `screens/native-open-folder-progress/{before,after}-{1-progress,2-workspace-opened,3-fallback-after-limit,4-fallback-after-drop}-{light,dark}.png`. The fallback shots show a temp folder path, with no username.

### Part C: clean branches for the pull requests

Commit a391c92 put screenshots of a real home folder into the history of `polish-core-ux` and `feat/native-open-folder`, in a public repo. A later commit deleted the files, but the history keeps them. These two new branches were built so their history never held them:

- **`polish/core-ux-clean`**, from `origin/main` (`fae6f010`): the 20 commits of `polish-core-ux`, then this log entry.
- **`feat/native-open-folder-clean`**, on top of `polish/core-ux-clean`: the 2 commits of the system-window work. Each carries this log entry too, at the end of the log, so the stack adds only the feature's own changes.

**How they were built: one commit per original commit, with its message and author.** Each original commit's snapshot was rebuilt on the new parent with a script kept outside the repo. No cherry-picks were needed, so there were no conflicts to resolve, and the per-group fallback was not used. In each snapshot:

- **Images:** every image under `screens/core-ux-setup/` is left out.
- **Setup README:** `screens/core-ux-setup/README.md` is the final version, with its numbers and no real folders or username. `conflict-files.txt` (repo paths only) is kept.
- **Username:** two log lines that named the username read as the later commits already word them ("for the team to confirm", "It needs a hand test on a Mac.").

On `feat/native-open-folder-clean`, the system-window commit takes the tree of the old branch's merge of `polish-core-ux` (`2b470e6c`) with the message of `d21fe4f2`, so its history is a straight line with no merge commit. The progress fix (`dce922e0`) follows it.

The first clean commit keeps its original message, "Add core UX round setup notes and screenshots", though it no longer holds any screenshots.

**Proof 1: the clean tips match the old ones.**

| Old tip                              | Clean branch                                                      | Diff outside `screens/core-ux-setup/`                          | Diff inside |
| ------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------- | ----------- |
| `polish-core-ux` `d9356488`          | `polish/core-ux-clean`, its commit before this entry (`9a437787`) | 0 lines                                                        | 0 files     |
| `polish-core-ux` `d9356488`          | `polish/core-ux-clean` tip                                        | only this entry, added at the end of this log; 0 lines removed | 0 files     |
| `feat/native-open-folder` `dce922e0` | `feat/native-open-folder-clean` tip                               | only this entry, added at the end of this log; 0 lines removed | 0 files     |

`a391c92` is an ancestor of neither clean branch. Neither has a merge commit.

**Proof 2: no setup image and no username in any commit.** Every commit on both clean branches was checked: 21 on `polish/core-ux-clean`, 23 on `feat/native-open-folder-clean`, this entry included. Each was searched for files under `screens/core-ux-setup/` that are not `.md` or `.txt`, for the username in any file name, and for the username in any text file. Every check found nothing (0 of 44 commits). Commit messages have no username and no Co-Authored-By lines.

**Checks on each clean branch:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. All unit tests pass (desktop 1093 on `polish/core-ux-clean`, 1106 on `feat/native-open-folder-clean`; daemon 776, mobile 251, and the packages).

**The old branches:** `polish-core-ux` and `feat/native-open-folder` are left exactly as they were, here and on GitHub.

- DECISION (for the project owner and the dev mate): delete the old remote branches `polish-core-ux` and `feat/native-open-folder` once the clean branches are confirmed. This run does not delete remote branches.
- DECISION (for the project owner and the dev mate): even after those branches are deleted, the old commit `a391c92`, with the home-folder screenshots, may stay reachable on GitHub by its ID until GitHub clears unreferenced commits. Asking GitHub Support to purge it would remove it sooner.
- DECISION: the 34 screenshots in `open-folder-layout` and `open-folder-select-and-keys` with the real folder names "Holo Work", "Concors" and "agent-sandbox" (no username) are kept on the clean branches too, as the earlier DECISION left them.

## Last fix, 9 Dec

Worked on the clean branches only; `polish-core-ux` and `feat/native-open-folder` are left as they were.

### Fix 1: activity-row-counts-actions: PASSED

Commit: "Count the actions inside an activity row".

- **What changed:** the activity row's number now counts the actions inside it, calls and thoughts, rather than the rows it opens to. A summing line counts as the calls it sums, so ten commands read "10 steps" and a row that opens to "Ran rg --files" and "Ran 2 commands" reads "3 steps". Each turn keeps its own row, so a later turn's actions are never counted in an earlier one. The same number stands in for the time on short, failed and interrupted turns.
- **Never down:** a running turn only adds actions to its row. A call that stops to wait on a permission answer is not folded away, but it now stays inside the row it ran in and stays counted, so the number holds while it waits. Before, a turn's first call that turned to wait (or an earlier call still waiting while a later one ran) dropped out of the row, and the count fell.
- **Files:** `apps/desktop/src/agents/step-groups.ts` (`actionCount`, and `groupTurnActivity` keeps a waiting call in its row; `runShownRows` removed), `step-groups.test.ts` (4 new tests: ten commands, a split turn and the next turn, a running turn through a waiting call, a first call that waits), `turn-activity.tsx`.
- **Checked in the browser build, labels read while the turn ran:**
  - **Ten commands fed one by one:** before, "1 step" all the way; after, "1 step", "2 steps" … "10 steps". Opened, the row and its summing line hold 10 calls.
  - **The "Review the workspace…" turn, split by its reply, held at "2 of 3 tasks":** before "2 steps"; after "3 steps". Opened: "Ran rg --files", then after the reply "Ran 2 commands" with 2 calls, 3 in all. Over the whole run the label went "1 step", "2 steps", "3 steps", then "Worked for 7s".
  - **"primitive-activity-recovery", waiting on Allow once for its last call:** before "2 steps"; after "4 steps", and the row holds 4 calls.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1096 passed. Timeline and approval specs (`agent-composer`, `chat-primitives`, `chat-to-workspace`, `chat`, `chat-switch-scroll`, `composer-reconnect`, `composer-short-pane`, `composer-one-row`, `supervisor`, `supervisor-overview`, `sub-agent-pane`, `agent-keyboard`, `chat-follow`, `chat-history`, `steer`, `agent-accounts`): 73 passed; `agent-keyboard.spec.ts:28` fails as PRE-EXISTING.
- **Screenshots:** `screens/activity-row-counts-actions/{before,after}-{1-ten-running-closed,2-ten-running-opened,3-split-running-closed,4-split-running-opened,5-split-running-opened-second-run,6-waiting-closed,7-waiting-opened}-{light,dark}.png`. The ten commands were added to a fixture turn by the test harness.
- **Review:** no rule breaks, no unrelated edits. It found that the count could still fall when a turn's first call, or an earlier parallel call, turned to wait; fixed as above, with a test. Not changed: a turn longer than the chat's 240-item window loses its earliest steps from view, so its count can fall then (PRE-EXISTING window, not this rule).
- DECISION: a call waiting on a permission answer is counted, though it shows under the row rather than inside what the row opens to. That keeps the number from falling while it waits. A turn whose only call is waiting reads "1 step", and opening the row shows nothing more.
- DECISION: a summing line that names files ("Read 1 file") counts each call, so three reads of the same file count 3, as the opened line shows 3 rows. A thought inside a summing run also counts, though the line's words leave thoughts out.

### Tidy 1: the setup notes

Commit: "Tidy the setup notes".

- `screens/core-ux-setup/README.md` no longer says an old commit holds the removed screenshots. The line that says they were removed stays. Nothing else changed.

### Feature branch: merge and check 1

- **Merge:** `polish/core-ux-clean` merged into `feat/native-open-folder-clean` with a merge commit; no conflicts (the log merged on its own).
- **Check 1, the Home breadcrumb in the fallback Open folder dialog: right as it is; no code change.** The earlier screenshot `after-3-fallback-after-limit` shows the full path because its test folder sat in the system's temp folder, which is not under the home folder at all. Run again with the fixture daemon's home set to a fake home whose path has no symlink in it, and a folder under it picked in the system window, setup never answering: after the limit the dialog opens with "Could not start project setup" and its breadcrumb reads Home › Projects › stuck. Screenshots: `screens/native-open-folder-progress/check-3-fallback-after-limit-home-{light,dark}.png`.
- **Home behind a symlink:** with the same fake home written through the `/var` link, the breadcrumb shows the full `/private/var/…` path. The daemon lists the folder by its resolved path but reports home as written, so the two differ only by the link. Per the brief, logged and not changed. On a Mac the home folder under `/Users` is not behind a link.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. All unit tests pass (desktop 1109, daemon 776, mobile 251, and the packages). Open folder and projects specs (`projects`, `project-dialog-focus`, `dialogs`, `sidebar-nav`, `corner-style`, `setup`, `folder-workspaces`): 17 passed; the PRE-EXISTING `setup.spec.ts:163` passed this run. `cargo check` passes.

## Final polish, 9 Dec

### Fix 1: no-busy-flash-after-resize: SKIPPED

Commit: "Log skipped fix no-busy-flash-after-resize". No app code changed.

- **Reproduced:** with the local test daemon, sampled every frame (about 60 per second). Releasing the divider, moving a tab (Alt+Shift+Arrow) and splitting a pane each dim or hide about 30 controls for one save, about a tenth of a second. A 400 ms daemon delay makes the flash easy to see (`before-1-400ms-delay-150ms-after-release-{light,dark}.png`). With a 4 s delay they stay dimmed for the whole save (`before-2-4s-delay-1s-after-release-{light,dark}.png`).
- **Every control that reacts to pending.** `pending` in `App.tsx` turns `canEdit` off, and `canEdit` reaches these:
  - **Sidebar:** the Workspaces "+" (`app-sidebar.tsx`, "Open workspace menu"); each workspace row (`sidebar-item.tsx`, dims to half); each row's "Actions for …" menu (`workspace-tree.tsx`, hidden).
  - **Tab bar:** "New tab", "New tab options" (`new-tab-menu.tsx`); each tab's close button; tab dragging, renaming, and the next, previous and move-tab shortcuts (`project-workspace.tsx`).
  - **Panes:** the pane menu (split, move, rename, close, fork), "Close pane", the profile choice, and the divider (`pane-layout.tsx`, drag and arrow keys); the close-pane shortcut.
  - **Chats:** the composer toolbar (attach, agent and model, thinking effort, permission mode, plan mode, speed, dictation) and Send, through the chat's `connected`; "Fork from here" under replies, hidden with its row of icons when it is the only one (`pane-layout.tsx` `forkable`); the quick-start buttons (Terminal, Claude Code, Codex, OpenCode, Antigravity, in `start-options.tsx`); the chat's automatic start and provider list (`chat.tsx`); the account and limit prompts (`account-prompt.tsx`, `limit-prompt.tsx`, through the chat).
  - **Elsewhere:** the terminal pane's automatic start and Restart (`terminal-pane.tsx`); "New workspace" and Open folder (`App.tsx`, `project-workspace.tsx`); the project actions menu (`project-actions.tsx`).
- **Attempt 1:** `canEdit` followed a value that turns busy only after 500 ms, and `execute()` refused a second command while one was pending.
  - **Result:** no control changed look after a resize or a tab move; controls dimmed at 0.5 s with a 4 s delay; clicks were refused; typing worked.
  - **Review found it broke more than it fixed:**
    - a pane drop sends a move and a resize back to back, and the resize was always refused, so the divider snapped back;
    - deleting a chat showed its notice while the pane stayed open;
    - closing a workspace closed the dialog without closing the workspace;
    - resuming a chat and the first-run new chat selected tabs that were never made.
- **Attempt 2:** the same 500 ms value for the look, and during that half second a window listener refused a person's clicks, a control's Enter and Space, and shortcuts, while `execute()` stayed as it was.
  - **Result:** the same measurements held ("+" refused at 0.2 s, typing at 0.2 s, controls dimmed at about 0.5 s).
  - **Review found it both too weak and too strong:**
    - **Too weak:** a divider drag already under way, arrow keys on a focused divider, tab drag-and-drop, the second key of a two-key shortcut, and the chat's and terminal's automatic starts all still ran during a save.
    - **Too strong:** typing with Option or AltGr, terminal clicks and selection, window dragging, clicking outside a menu to close it, links and copy buttons were all refused for that half second.
    - **Specs:** `pane-drag.spec.ts:388` failed with it.
- **Why skipped:** two attempts failed review, and the hour was up. Keeping every control disabled while changing only its look needs a different shape: each control marked as disabled only by the save, as the existing `data-steady-while-creating` does for six controls when a tab is created, plus the three controls that hide rather than dim ("Actions for …", "Fork from here", the account card). That is a change across about a dozen files.
- **Also found:** the phone keeps its own `pending` (`mobile/shell.tsx`), so a fix in `App.tsx` alone would not reach it.
- DECISION: how should the lock work during a quick save? Either mark each control (all disabled, only their look held steady), or let controls stay usable and queue workspace commands until the save ends. The first keeps today's behaviour exactly; the second is smaller, but is a change of behaviour.
- **Screenshots:** `screens/no-busy-flash-after-resize/before-*` (no after shots, since no code was kept).

### Fix 2: activity-row-says-what-happened: PASSED

Commit: "Say what a turn has done in its activity row".

- **What changed:**
  - **The label:** the row says what the turn has done so far, in the words the run lines already use (`stepSummary`, unchanged): "Ran 1 command", then "Ran 3 commands, read 1 file and 2 more" as calls arrive, in place of "N steps".
  - **End of a turn:** a finished turn of a second or more still reads "Worked for 7s". A turn under a second keeps the sentence.
  - **Interrupted:** an interrupted turn keeps the sentence and adds "Interrupted" in the row's quiet text. The raw "Interrupted: 0s" line under it is gone. A stopped turn with no row shows a line that says only "Interrupted".
  - **One fold less:** unless a reply splits the turn, opening the row shows the calls themselves. When a reply splits it, each run of two calls or more keeps its own line, as before.
  - **Failures:** "1 command failed" shows once, in red after the label. The run lines no longer repeat it.
  - **Thinking only:** a turn that has only thought so far shows its thinking as before, with no row. The row forms with the first call and takes those thoughts in.
- **Clicks from the closed row to one command's output:** 2 (the row, then the command), down from 3. With a reply splitting the turn and two calls or more in that run, it is still 3.
- **Files:** `apps/desktop/src/agents/turn-activity.tsx`, `step-groups.ts` (no row before the first call; `actionCount` removed, as nothing shows a count now), `duration.ts` (interrupted turns), `timeline-item.tsx` (the plain "Interrupted" line), `chat.tsx`, `stable-rows.ts`, the unit tests in `step-groups.test.ts` and `duration.test.ts`, and `docs/agent-interface.md`.
- **Specs that expected "N steps":** `agent-composer`, `chat`, `chat-primitives`, `chat-switch-scroll`, `supervisor`, and the phone's `e2e-direct/direct.spec.ts`. `openStepRuns` (`e2e/support/agents.ts`) now leaves a turn's own row alone, since its label reads like a run line.
- **Checked in the browser build and the phone preview, with the test daemons and a fake home**, words before → after:
  - **Several calls, running:** "6 steps" → "Ran 3 commands, read 1 file and 2 more". Opened, it shows the six calls at once.
  - **Split by a reply:** "2 steps" → "Ran 2 commands".
  - **Waiting on a permission:** "1 step" → "Ran 1 command".
  - **Under a second:** "1 step" → "Read 1 file".
  - **Failed:** "1 step 1 command failed" → "Ran 1 command 1 command failed", and the run line no longer repeats it.
  - **Interrupted:** "1 step" plus a raw "Interrupted: 0s" line → "Ran 1 command Interrupted", with no raw line.
  - **Thinking only:** "1 step" → no row.
  - **Claude Code chat** (the same retry turn): "4 steps" → "Ran 4 commands", then "Worked for 6s".
  - **The 260-call turn:** "182 steps" → "Ran 182 commands". It still counts only what the chat's 240-item window holds, as the brief asked; logged, not changed.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1098 passed. Specs: see the end-of-round checks below.
- **Screenshots:** `screens/activity-row-says-what-happened/{before,after}-{desktop,phone}-NN-<state>[-closed|-opened]-{light,dark}.png`, for the states the brief asks to check: before the first call, one call, several calls running, thinking only, waiting on a permission, split by a reply, under a second, a failed command, a failure with a waiting retry, interrupted, and the 240-item window. A Claude Code chat waiting on its retry is shown on desktop.
- **Review:**
  - No rule breaks. The chat log is not a live region, so the growing label is not read out again and again.
  - **Fixed after review:**
    - run lines now appear only when a reply splits the turn; a waiting approval or a sub-agent card no longer splits it;
    - four stale comments and one line of the docs;
    - `openStepRuns` opened other turns' rows.
  - **Not changed:**
    - no component test covers the label; the pure helpers are tested, and the specs check the words;
    - the row's label wraps rather than truncating on a narrow phone screen, so nothing is hidden.
- DECISION: the label can still get shorter in two cases, both from the existing wording rules, which the brief says to reuse rather than change. When a fourth kind of call arrives, "Ran 3 commands, read 1 file and edited 1 file" becomes "Ran 3 commands, read 1 file and 2 more". A file first counted as edited and later found to be new moves from "edited" to "created". No count ever goes down.
- DECISION: a turn that only ever thinks never gets a row, so its thoughts stay in view. The brief said "no row yet"; this keeps it that way to the end.
- DECISION: if a reply arrives while the row is open, the calls already shown fold under a new run line.

### End of the final polish: checks on polish/core-ux-clean

- Format and type-check clean; lint only the 2 PRE-EXISTING warnings.
- Unit tests all pass: desktop 1098, daemon 776, mobile 251, and the packages.
- **Specs:**
  - **Timeline, composer and pane specs:** `agent-composer`, `chat-primitives`, `chat-to-workspace`, `chat`, `chat-switch-scroll`, `composer-reconnect`, `composer-short-pane`, `composer-one-row`, `composer-autosize`, `composer-drop`, `composer-menus-sidebar`, `supervisor`, `supervisor-overview`, `sub-agent-pane`, `agent-keyboard`, `chat-follow`, `chat-history`, `steer`, `desktop-polish`, `terminal-agents`, `message-navigation`, `pane-resize`, `pane-drag`, `pane-fork` and `small-panes`. 92 passed.
  - **Failures:** `agent-keyboard.spec.ts:28` is PRE-EXISTING. Seven `supervisor.spec.ts` tests failed late in that long run, when the test daemon's Supervisor fixture ended "failed"; run on its own, `supervisor.spec.ts` passed all 17.
  - **Phone:** `e2e-direct/direct.spec.ts` passed.

### Final polish on feat/native-open-folder-clean

- `polish/core-ux-clean` merged in with a merge commit. The only conflict was this log, where both sections were kept.
- Format and type-check clean; lint only the 2 PRE-EXISTING warnings. Unit tests all pass: desktop 1111, daemon 776, mobile 251, and the packages. `cargo check` passes.
- **Specs:**
  - **Timeline, composer and pane specs, plus the Open folder and projects specs** (`projects`, `project-dialog-focus`, `dialogs`, `sidebar-nav`, `corner-style`, `setup`, `folder-workspaces`): 85 passed.
  - **Failures:** `agent-keyboard.spec.ts:28` and `setup.spec.ts:163` are PRE-EXISTING. `sidebar-nav.spec.ts:75` failed late in the long run and passed when run on its own (3 of 3).
  - **Supervisor:** `supervisor` and `supervisor-overview`, run on their own, passed 27 of 27.

## Steady controls, 9 Dec (branch `polish/steady-controls`)

### Fix A: steady-controls-during-quick-save: PASSED

Commit: "Hold controls steady during a quick workspace save".

- **What changed:** when a workspace save takes under half a second (releasing a divider, moving a tab, splitting a pane), no control changes how it looks. A save that takes longer dims them at half a second, as before. What is disabled and what is refused do not change: `execute()`'s command, `pending` and `canEdit` work as before, nothing is queued, and no listener blocks input.
- **How, in one place** (`apps/desktop/src/workspace/steady-save.ts`):
  - **The delayed value:** `App.tsx` gets one delayed value, `useSteadyLook(pending)`, which turns busy only after 500 ms.
  - **Marking:** as a save starts, `holdLookForSave` marks every control that is enabled and fully shown at that moment (`data-steady-while-saving`).
  - **The look:** while the save is quick, the root carries `data-quick-save`. A rule in `styles.css`, built like the existing `data-steady-while-creating` one, keeps a marked control's opacity and pointer while it is disabled; the pane divider keeps its hover and focus line and its resize cursor.
  - **What is never marked:** a control already disabled for its own reason (an empty Send, say), or one that shows only on hover, so neither brightens.
  - **Clearing:** the marks are cleared when the save ends or starts to look busy.
- **Controls that hide during a save stay in place, disabled, for that half second:** "Fork from here" under replies (`chat.tsx`, `timeline-item.tsx`) and each tab row's "Actions for …" menu on desktop and phone (`sidebar-tabs.tsx`, `row-menu-sheet.tsx` gained a `disabled` prop). They hide once the save looks busy, as before.
- **Covered** (every control the last report listed):
  - **Sidebar:** the Workspaces "+", the workspace rows, and the tab rows' "Actions for …".
  - **Tab bar:** "New tab", "New tab options", and the tab close buttons (these show only on hover, so they keep their own rule).
  - **Panes:** the pane menu, "Close pane", the profile choices, and the divider.
  - **Chats:** the composer toolbar, Send, "Fork from here", and the quick-start buttons.
  - **Elsewhere:** terminal Restart, "New workspace", Open folder, and the project actions menu.
  - The account and limit prompts follow the connection, not the save (`reachable`), so a save never touched them.
- **Phone:** covered with the same two lines in `mobile/shell.tsx` (`useSteadyLook`, `holdLookForSave`); it loads the same `styles.css`. Not covered: the phone's native composer (drawn by the phone itself, which CSS cannot reach).
- **Proof:**
  - **Frame capture, every frame, with each save delayed 400 ms:**
    - **Releasing the divider and moving a tab:** 0 of 66 controls changed look. Before, about 30 dimmed or vanished.
    - **Splitting a pane:** the pane redraws into the split, as before. No existing control dimmed.
  - **With a save delayed 4 s:** controls take the busy look about half a second after release (before: at once). The "+" refused a click at 0.4 s and was disabled at 1 s. Typing went on, including Option and Ctrl+Alt (AltGr) keys, none prevented. A press on the title bar (where the desktop app's window is dragged) reached the window unprevented. A click into a terminal during a save focused it.
- **Behaviour checks:** these specs all pass:
  - `pane-drag` (dropping a pane into a split keeps its resize);
  - `chat-pin-delete` (deleting a chat closes its pane);
  - `workspace-close` (closing a workspace closes it);
  - `pane-resize`, `pane-fork`, `small-panes`, `workspace`, the tab and sidebar specs, the composer and timeline specs, `terminal`, `shortcuts`, `agent-keyboard`, `mobile-app`.

  PRE-EXISTING: `agent-keyboard.spec.ts:28`, `shortcuts.spec.ts:427`. The phone's `e2e-direct/direct.spec.ts` passed.

- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. Desktop unit tests 1102 passed (`steady-save.test.ts`: the delay, marking, and leaving hover-only controls alone).
- **Screenshots:** `screens/steady-controls-during-quick-save/{before,after}-1-400ms-save-250ms-after-release-{light,dark}.png` (before: the sidebar, "+", composer toolbars and quick-start buttons dimmed and the fork icons gone; after: unchanged), `{before,after}-2-4s-save-1s-after-release-{light,dark}.png` (both busy).
- **Review fixes:**
  - the divider's hover line and cursor are now held steady;
  - the phone's "…" was tappable during a save and is now disabled;
  - extending `data-steady-while-creating` to every save brightened a "+" dimmed at the 32-tab limit, so that extension was dropped;
  - stale marks are cleared before each save.
- **Known gaps, not changed:**
  - A control that first appears during a save, such as a split's new pane, takes the save's look at once: the same as before.
  - The queued "Steer" button and the workspace search's "Reconnect…" line still follow `canEdit` directly.
  - A shadcn `Button` loses its hover background while disabled (`disabled:pointer-events-none`).
- **Cost:** each save starts with one pass over the page's enabled controls, reading each one's opacity, and clearing the marks is a second pass.
- DECISION: during that half second, the fork button and the "…" menus are disabled rather than gone, so a screen reader can find them, dimmed, where before there was nothing.

### Fix B: activity-row-failure-not-twice: PASSED

Commit: "Don't say a failed command twice in the activity row".

- **What changed:** when every call in a turn's row is a command and each one failed, the closed row shows only the red part, "1 command failed" (or "2 commands failed"), not "Ran 1 command" followed by it. Every other case is as it was:
  - a turn with other calls, or with a command that passed, keeps its sentence ("Ran 4 commands 1 command failed");
  - a finished turn of a second or more still reads "Worked for 7s" with the failure beside it.
- **Files:** `apps/desktop/src/agents/step-groups.ts` (`onlyFailedCommands`), `turn-activity.tsx` (the header shows when there is a label or a failure), `step-groups.test.ts` (2 new tests), `e2e/chat-primitives.spec.ts` (a new spec: the failed-command turn's row is named exactly "1 command failed" and opens to the command with "Exit code 1").
- **Checked:** with the test daemon and a fake home. The failed-command turn read "Ran 1 command 1 command failed" before and "1 command failed" after. The retry turn (4 commands, 1 failed) read "Ran 4 commands 1 command failed" both times.
- **Gate:** format and type-check clean; lint only the 2 PRE-EXISTING warnings. All unit tests pass: desktop 1104, daemon 776, mobile 251, and the packages. Specs `chat-primitives` (with the new one), `chat`, `agent-composer`, `chat-switch-scroll`, `chat-follow`, `chat-history`, `steer`, `composer-reconnect`, `composer-short-pane`, `composer-one-row`, `sub-agent-pane`, `pane-drag`, `pane-resize`, `pane-fork`, `small-panes` and `supervisor`: 60 passed.
- **Screenshots:** `screens/activity-row-failure-not-twice/{before,after}-{1-only-failed-command-closed,2-only-failed-command-opened,3-one-of-four-failed-closed}-{light,dark}.png`.
- **Self-review:** only the label changes; what the row opens to, and when it shows, are as before, apart from a row whose only content is the failure.
- DECISION: an interrupted turn whose only calls were failed commands reads "Interrupted 1 command failed".
