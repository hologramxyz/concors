# The activity row: an inventory (partial)

What the row under a message in chat is ("Activity", now "3 steps", then "Worked for 7s"), where it came from, every state it can be in, what sits around it, what the app knows, and how providers differ. This is a description only: no app code was changed, nothing was fixed, and no design is proposed.

Read on `polish/activity-row`, which is `origin/polish/core-ux-clean` at `3d0fa687`, on 9 Dec 2026.

**How the screenshots were made.** The desktop app's web build and the phone app's web preview were run against the repo's e2e test daemons, each with its home folder set to a fake one (`…/sam`), so paths in the shots are a temporary test folder, not a real home. The test daemon's scripted turns were used where one fits (a split turn, a failed command, a permission, an interrupt, sub-agents). Where none fits (several kinds of action, thinking only, a very long turn), the test script held back the daemon's messages and added steps of its own to the running turn. Shots are full size: desktop 1360×850, phone at iPhone 13 size. Each state has a closed shot, an opened shot and a "nested" shot with every level inside opened, in light and dark.

**Screenshot names:** `{desktop,phone}-NN-<state>[-closed|-opened|-nested]-{light,dark}.png`. A state with no row has one shot per theme, without a suffix.

**This inventory was stopped before it was finished.** What exists and what is missing:

- **Desktop: complete.** 110 shots covering states 3.1–3.21, closed, opened and nested, in light and dark.
- **Phone: light only, states 3.1–3.9.** These are 24 shots: `phone-01` to `phone-08` closed, opened and nested, and `phone-09` closed and opened.
- **Missing from the phone:**
  - every dark shot;
  - the nested shot of 3.9;
  - every shot of 3.10–3.21.

  An earlier phone run reached all states in both themes. Its words are used below, but its shots were replaced by the rerun that was stopped.

- **Weak shots:** in the split turn (3.9, 3.10), the row's span holds the whole reply, so its header can sit above the visible part of the shot. The opened shots are centred on the header.
- **States without a separate shot:** a sub-agent turn that finished with other actions in it (3.17 shows the test daemon's finished version, which has none), and a failed turn (the test daemon has none that fails as a turn).

---

## 1. What it is in the code

1. **One row per turn.** `groupTurnActivity` (`apps/desktop/src/agents/step-groups.ts`) walks the chat's rows. For each turn it finds the first and last action, and folds everything between them, inclusive, into one entry with an `activity` list. Rows before the first action and after the last one stay plain chat rows. An "action" is a call or a thought (`isAction`: a quiet call, a thinking row, or any call `stepKind` recognises).
2. **The pieces that draw it**, all in `apps/desktop/src/agents/`:
   - `chat.tsx`: `useTimelineRows` builds the rows (`timelineView` → `activitySteps` → the Supervisor folds → `groupTurnActivity`). The chat renders `<TurnActivity>` for an entry with `activity`, and `renderRow` for everything else, including every row inside the activity.
   - `turn-activity.tsx`:
     - `TurnActivityGroup` draws the header button, the red failure label and the chevron.
     - It splits the turn's rows into sections: runs of actions (folded) and everything else (always shown).
     - Each folded run is a `StepRun` inside a `Collapse`.
     - `StepRun` shows a run of two or more calls as one summing line ("Ran 3 commands, read 1 file and 2 more"), which opens to the calls. A run of one call, or of thoughts only, shows its rows directly.
   - `step-groups.ts`:
     - `activitySteps` marks calls `quiet` and pins "Allowed once" / "Declined" to calls.
     - `actionCount` gives the number on the header; `stepSummary` and `stepCounts` give the summing line.
     - `activityFailureLabel` gives "1 command failed"; `summedRun` decides whether a run gets a summing line.
   - `timeline-item.tsx`:
     - `StepRow` is one quiet call: icon, verb, target, "+1 −1", "Exit code 1", "Stopped", "Allowed once". Its first error line sits under it.
     - Opening a `StepRow` shows `StepDetails`, which is the command or output, the diff, or the arguments.
     - `Thinking` is one "Thought" / "Thinking" line that opens to the full text.
   - `duration.ts`:
     - `completedTurnFooters` takes the daemon's `turn:<id>` item (text `"7s"`).
     - The "7s" goes to the turn's activity row if there is one, else to the turn's last reply; the item's own line is then hidden.
   - `collapse.tsx`: the open and close animation.
   - `stable-rows.ts`: the memo comparison that keeps an earlier turn's row from re-rendering.
3. **What the header says** (`turn-activity.tsx`):
   - **"Worked for 7s":** the turn completed and the time is 1 s or more.
   - **"N step(s)":** otherwise, as long as N > 0. This covers a running turn, a turn under a second, a failed turn and an interrupted turn.
   - **No header:** before the first action.
   - **The number:** `actionCount`, every call and thought in the span. Each call a summing line sums counts.
   - **Beside it:** a red "N command(s) failed" or "N step(s) failed", then a chevron.
4. **What goes inside the row (folded away until opened):**
   - finished and running calls (commands, reads, edits, searches, web, MCP tools), failed ones included (since #278);
   - thinking rows;
   - a call waiting on a permission, but only if the daemon marks which call the permission is for, and no provider does today (see finding 5.4). In practice the waiting call stays folded as "Running pnpm test" (shot 07).
5. **What stays visible inside the row's span (not folded, but inside the `<article>`):**
   - replies the agent writes mid-turn (the "split" case), task-list cards, sub-agent cards, approval cards and system notices;
   - anything else that falls between the turn's first and last action.
6. **What stays outside the row in the chat:**
   - the user's prompt;
   - anything before the first action (an opening reply, a task list);
   - anything after the last action (usually the final reply and its footer);
   - a turn's bare end line when it has no row or reply;
   - the pending permission card, which sits above the composer;
   - a turn whose only action is a sub-agent gets no row at all (shots 18–19): sub-agent cards are not actions.
7. **Levels of folding: three, plus a fourth for long output.**
   1. The row header.
   2. A run's summing line, when the run has two or more calls.
   3. One step's details: output, diff or arguments. A thought opens to its full text at this level.
   4. Inside the details, output past 24 rem (`max-h-96`) scrolls in its own panel.

   A sub-agent card opens a side panel, outside the row.

8. **Clicks from the closed row to one command's output:**
   - **3** when the command shares a run with another call: header → summing line → the command.
   - **2** when it is the only call in its run: header → the command.
   - **0 more** for a failed command's first error line, which shows under its row once the row is open (shot 12).

   The row and each summing line remember being open, per chat (`openActivities` in `turn-activity.tsx`).

## 2. Where it came from

Sources: `git log`, `git show`, read-only `gh pr view`, repo docs and code comments. Quoted reasons are copied exactly; where none is given, it says so.

1. **8 Sep 2026, `a0f82596`, Simone, "Align agent shimmer and elapsed-time display":**
   - **Change:** "Worked for 12s" first appears, in the footer under a turn's last reply, or on a bare line when there is no reply.
   - **Reason:** none given.
2. **23 Nov 2026, PR #241, dekid-beep:**
   - **Commits:** `ec6b3848` "Group finished tool steps into quiet summary lines" and `83b44fd7` "Show running tool steps as one live line".
   - **Change:** in a finished turn, each run of quiet steps folds into one line, "Ran 1 command, read 2 files and edited 1 file", one per run. One live line shows the running step.
   - **Replaced:** a card per tool call.
   - **Reason (PR #241):** "Display-only polish for agent chats, the sidebar and the Supervisor." "Finished steps fold into one summary line … Failed steps, sub-agents and approvals stay on their own rows."
3. **2 Dec 2026, `06b475e1`, simozampa, "Show one expandable activity timer in chat" (PR #278, merged 3 Dec; replaces closed PR #262). The row is born.**
   - **Change:** one disclosure per turn.
     - **Running:** a spinner, "Working…" (or "Waiting for your approval") and a live timer.
     - **Finished:** "Worked for Xs".
     - **Otherwise:** "Activity".
     - A red "· N commands failed" beside it.
   - **Replaced:** the per-run summary lines, the live line, and "Worked for" under the reply. The time moved onto the row.
   - **Same PR, `2f033e63`, "Keep failed calls and retries in the same turn activity":** a failed command no longer ends the group.
   - **Reason (PR #262):** "A failed command used to end its tool group and leave follow-up work in separate rows. Keep the failure, follow-up calls, and retry in one expandable activity for the turn." "Show **Working…** with a live timer and **Worked for** with the saved duration."
   - **Docs (`docs/agent-interface.md`):** "Open **Working…** or **Worked for** to see a turn's tool activity."
4. **3 Dec 2026, `55b56e02`, simozampa (PR #278):**
   - **Change:** the row remembers being open across remounts.
   - **Reason (PR #278):** "The follow-up keeps opened activity with the cached conversation."
5. **4 Dec 2026, `6f4ac38b`, Devin AI for tong0x, "Pin chat turn progress and suggested next actions" (PR #294):**
   - **Change:** the spinner, "Working…" and timer come off the row, so a running turn's row reads "Activity ›". Live progress moves to a status dock above the composer, along with a finished-turn summary card.
   - **Replaced:** the animated "Working… 12s" header.
   - **Reason (PR #294):** "A long agent reply pushed the only loading indicator (at the turn's first tool row) off screen, so a running chat looked dead. The live state now lives in a status dock pinned above `AgentComposer`" … "The inline `TurnActivity` keeps tool history/failures/duration but no longer animates, so there's never two loaders."
6. **6 Dec 2026, `5bd109b6`, Devin AI for tong0x, "Remove the finished-turn summary card" (PR #311):**
   - **Change:** the summary card #294 added above the composer is removed.
   - **Reason:** none given.
7. **6 Dec 2026, `0229aa5d`, Devin AI for tong0x (PR #306):**
   - **Change:** the row is memoized.
   - **Reason (PR #306):** "No UI or UX change."
8. **7 Dec 2026, `22c2161d`, pier0x, "fix: batch 2026-12-07" (PR #320):**
   - **Change:** inside the opened row, each run of 2+ calls shows again as "Ran 6 commands and edited 2 files" and opens to its calls.
   - **Replaced:** the opened row listing every call at once.
   - **Reason (commit body):** "Since 0.20.11, opening a turn's activity listed every call at once, so a turn that ran dozens of commands filled the chat with "Ran cd ..." rows (Tong, Claude Code 2.1.337). Each run of steps between two messages now shows as one line again".
9. **9 Dec 2026, dekid-beep, the core UX round. On this branch only; not in any pull request.**
   - **`8ed3502d` "Label the activity row with its steps while a turn runs":**
     - "N steps" replaces "Activity" while running.
     - A turn under a second keeps its count instead of "Worked for 0s".
     - The "·" before the failure label is gone.
     - **Reasons** (round log and setup notes): "Thinking counts as a step. Otherwise a header over thinking-only rows would vanish and leave them unreachable." and "Failed or interrupted turns never get a "Worked for" time, because the daemon only reports one for completed turns." The log marks these as defaults "for the team to confirm".
   - **`c70d2d27` "Don't show Worked for 0s under a reply":**
     - **Reason** (code comment): "A turn under a second has no time worth showing".
   - **`8888a2e4` "Count only the steps an activity row opens to":**
     - **Reason** (round log): "the row reads "3 steps", but opening it shows only one step".
   - **`e024dbf2` "Don't show Worked for 0s on an empty turn":**
     - **Reason** (code comment): "With nowhere else to go, a turn under a second would read "Worked for 0s" on a line of its own."
   - **`acc65a46` "Count the actions inside an activity row":**
     - The count becomes actions. Ten commands read "10 steps".
     - **Reason:** the brief for that fix, which is not in the repo. The log states the rule and that "a running turn only adds actions to its row".
10. **The summing line has had three lives:** added in the timeline on 23 Nov (#241), deleted when the row was born on 2 Dec (#278), and added back inside the row on 7 Dec (#320) after a user report.
11. **Stale doc:** `docs/agent-interface.md` still says "Open **Working…** or **Worked for**". The row has not said "Working…" since 4 Dec.

## 3. Every state, with screenshots

The exact words are what the row showed, read from the page. "Live line" is the line above the composer; its opening words come from a rotating list ("Rolling up my sleeves…", "Working through it…", "Thinking it over…"), so they differ from run to run.

| #    | State                                                                                | Row, closed                                                                                                        | Row, opened (and nested)                                                                                                                                                                                                               | Around it                                                                                                                                                                                                            | Shots                                  |
| ---- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 3.1  | Before the first action                                                              | (no row)                                                                                                           | —                                                                                                                                                                                                                                      | Live line "Rolling up my sleeves… 0s"                                                                                                                                                                                | `01-before-first-action`               |
| 3.2  | One action, running                                                                  | "1 step"                                                                                                           | "Ran ls src/agents"; nested shows its output                                                                                                                                                                                           | Live line with the turn's timer                                                                                                                                                                                      | `02-one-action-{closed,opened,nested}` |
| 3.3  | Several actions, running                                                             | "6 steps"                                                                                                          | "Ran 3 commands, read 1 file and 2 more"; nested lists "Ran ls src/agents", "Read src/agents/turn-activity.tsx", "Searched for Worked for", "Edited src/agents/turn-activity.tsx +1 −1", "Ran pnpm test", "Ran pnpm lint", each opened | Live line                                                                                                                                                                                                            | `03-several-actions-*`                 |
| 3.4  | The same, finished under a second on the daemon                                      | "6 steps"                                                                                                          | as above                                                                                                                                                                                                                               | No live line, no time                                                                                                                                                                                                | `04-several-actions-finished-*`        |
| 3.5  | Thinking only, running                                                               | "1 step"                                                                                                           | "Thought Each call and thought counts as one step." (two thoughts merged into one row); nested shows both headings and texts                                                                                                           | Live line "Working through it… 1s"                                                                                                                                                                                   | `05-thinking-only-*`                   |
| 3.6  | Thinking only, finished                                                              | "1 step"                                                                                                           | same                                                                                                                                                                                                                                   | —                                                                                                                                                                                                                    | `06-thinking-only-finished-*`          |
| 3.7  | Waiting on a permission                                                              | "1 step"                                                                                                           | "Running pnpm test" (folded, still "Running"); nested repeats the command                                                                                                                                                              | Card "Allow command execution? pnpm test" with Allow once, Decline, Cancel turn; live line "Waiting for your approval", no timer                                                                                     | `07-waiting-on-permission-*`           |
| 3.8  | The same, answered and finished                                                      | "Worked for 5s"                                                                                                    | "Ran echo test Allowed once"; nested shows `{"decision":"accept",…}`                                                                                                                                                                   | —                                                                                                                                                                                                                    | `08-permission-answered-*`             |
| 3.9  | A reply in the middle (split), running                                               | "2 steps"                                                                                                          | "Ran rg --files", then the reply's sections ("Workspace layout" …) stay in view, then "Running pnpm test" further down                                                                                                                 | Task list "1 of 3 tasks" in the chat and again pinned above the composer; live line "Running pnpm test 3s"                                                                                                           | `09-split-by-a-reply-*`                |
| 3.10 | Finished                                                                             | "Worked for 7s"                                                                                                    | "Ran rg --files", the reply, then "Ran 2 commands"                                                                                                                                                                                     | Task list in the chat                                                                                                                                                                                                | `10-finished-*`                        |
| 3.11 | Finished in under a second                                                           | "1 step"                                                                                                           | "Read src/app.ts"; nested shows "export const previewWorks = true;"                                                                                                                                                                    | No time anywhere                                                                                                                                                                                                     | `11-finished-under-a-second-*`         |
| 3.12 | A failed command                                                                     | "1 step 1 command failed"                                                                                          | "Ran pnpm --filter @concors/desktop test src/agents/step-groups.test.ts Exit code 1" with "Error: expected 'Ran a command' to be 'Ran pnpm test'" under it; nested shows the folder, the output and the error                          | —                                                                                                                                                                                                                    | `12-failed-command-*`                  |
| 3.13 | A failure, a reply, then a retry waiting on a permission                             | "4 steps 1 command failed", with the reply "I found the issue and will retry the command." visible inside the span | "Ran 2 commands 1 command failed", the reply, "Ran 2 commands"; nested lists "git status --short", "pnpm test Exit code 103", "git diff --stat", "Running pnpm test --run"                                                             | Permission card; "Waiting for your approval"                                                                                                                                                                         | `13-failed-then-waiting-*`             |
| 3.14 | The same, finished                                                                   | "Worked for 6s 1 command failed"                                                                                   | same, the retry now "Ran"                                                                                                                                                                                                              | —                                                                                                                                                                                                                    | `14-failed-retried-finished-*`         |
| 3.15 | Interrupted                                                                          | "1 step"                                                                                                           | "Ran rg --files Stopped"                                                                                                                                                                                                               | Below the reply, a raw line "Interrupted: 0s"; the task list reads "0 of 3 tasks interrupted" in the chat and again above the composer                                                                               | `15-interrupted-*`                     |
| 3.16 | A sub-agent (Codex style), running                                                   | "3 steps"                                                                                                          | "Ran 1 command and edited 1 file"; nested: "Thinking Checking the implementation", "Running echo fixture" (output), "Edited example.ts +1 −1" (diff)                                                                                   | The sub-agent card "Sub-agent Check the test coverage 2 steps 6s Running a command" in the chat, and the same again pinned above the composer; task list in the chat and pinned; live line "Running echo fixture 6s" | `16-sub-agent-running-*`               |
| 3.17 | A sub-agent turn, finished (the test daemon's finished version has no other actions) | (no row)                                                                                                           | —                                                                                                                                                                                                                                      | The interrupted turn above it ends with a raw "Interrupted: 6s" line                                                                                                                                                 | `17-sub-agent-finished`                |
| 3.18 | A background sub-agent (Claude Code style), running                                  | (no row)                                                                                                           | —                                                                                                                                                                                                                                      | Card "Explore Check the test coverage 1 step", reply "Hello from Codex"                                                                                                                                              | `18-background-sub-agent-running`      |
| 3.19 | The same, done                                                                       | (no row)                                                                                                           | —                                                                                                                                                                                                                                      | Same card                                                                                                                                                                                                            | `19-background-sub-agent-done`         |
| 3.20 | A very long turn (260 calls), running                                                | "182 steps 1 command failed"                                                                                       | "Ran 182 commands 1 command failed"; nested lists from "Ran ls packages/part-21" on                                                                                                                                                    | Live line with timer                                                                                                                                                                                                 | `20-long-turn-running-*`               |
| 3.21 | The same, finished                                                                   | "182 steps 1 command failed"                                                                                       | same                                                                                                                                                                                                                                   | —                                                                                                                                                                                                                    | `21-long-turn-finished-*`              |

Findings from the states:

1. **Before the first action there is no row**, only the live line (3.1). The row appears with the first call or thought.
2. **Once a turn ends, "Worked for" only shows for completed turns of 1 s or more.**
   - Turns under a second, failed turns and interrupted turns keep showing the step count (3.4, 3.11, 3.12, 3.15).
   - An interrupted turn also gets a separate raw line, "Interrupted: 0s" (3.15) or "Interrupted: 6s" (3.17). This line is the daemon's `turn:` item, drawn as "title: text" because only "completed" items are read as a time.
3. **"1 step" can mean two thoughts:** consecutive thinking rows merge into one "Thought" row, which counts as one (3.5).
4. **The summing line leaves thinking out:** "Ran 1 command and edited 1 file" opens to three rows, one of them "Thinking …" (3.16).
5. **The word "step" means two things side by side:** the row's "3 steps" counts calls and thoughts, while a sub-agent card's "2 steps" counts the sub-agent's own steps (3.16, 3.18).
6. **A turn whose only action is a sub-agent has no row** (3.18, 3.19).
7. **A split turn's row stays open around the reply:** the reply between two runs is part of the row's span and always visible, so "2 steps" heads a block that contains the whole reply (3.9, 3.10).
8. **Very long turn:**
   - The chat keeps a window of 240 items (`HISTORY_WINDOW` in `conversation-history.ts`). With 260 calls the row counted the 182 that were loaded and started at "part-21" (3.20).
   - Harness caveat: when the window moved, the chat reloaded from the daemon, which brought in the test daemon's own failed command and reply. Those are not part of the 260 and explain "1 command failed" there.
9. **Test-harness caveat for 3.4, 3.6 and 3.21:** the test daemon had already finished those turns in under a second while the script held its messages back. They show the under-a-second form, not "Worked for".
10. **Phone:**
    - The phone loads the same chat code in its web view, and the words matched the desktop's in every state the phone reached. The exceptions were the times, and the long turn, which counted 184 of its 260 calls instead of 182, as the window fell differently.
    - The rows are larger and spaced further apart, with a wide gap between the header and the summing line (`phone-03-several-actions-opened-light`).
    - The phone's theme comes from its own setting, not the system's, so a theme has to be set in the phone app itself.
    - The floating header bar at the top covers the first rows of the chat.

## 4. Its neighbours

1. **Live line above the composer** (`TurnStatusDock` in `turn-status-dock.tsx`, `currentToolLabel` in `turn-status.ts`, `Elapsed` in `activity.tsx`):
   - While a turn runs, it shows a spinner, then the running call ("Running pnpm test"). With no call running, it shows a rotating phrase ("Thinking it over…").
   - It also shows the turn's elapsed time, which ticks every second.
   - When waiting, it reads "Waiting for your approval" (or input), with a clock icon and no timer.
   - It disappears when the turn ends.
2. **Pinned task list** (`PlanProgress docked`):
   - Shows "1 of 3 tasks" with the current task. The same list also appears as a card in the chat (`PlanProgress` in the timeline).
   - When no turn is running, the chat's latest task list, from whichever turn made it, stays above the composer in compact form (`latestPlan` in `chat.tsx`). So after an interrupted turn it reads "0 of 3 tasks interrupted" (3.15), and later turns that made no list still show an earlier "1 of 2 tasks" (3.17–3.19).
3. **Pinned sub-agent row** (`pinned-sub-agents.tsx`):
   - Shows each running sub-agent: "Sub-agent Check the test coverage 2 steps 6s Running a command". The same card is also in the chat (`sub-agent-card.tsx`).
   - The pinned row leaves when the sub-agent ends.
4. **Reply footer** (`timeline-item.tsx`): "Worked for 7s" under the turn's last reply, only when the turn has no activity row. It is hidden for 0 s.
5. **Bare turn line:** "Worked for 7s" on a line of its own when a turn has neither a row nor a reply. Interrupted and failed turns show the daemon's raw "Interrupted: 6s" or "Failed: <error>" here instead.
6. **Others that show progress:** the chat's tab and its sidebar entry show a spinner while working and a red dot when it needs attention. In Supervisor, a chat's finished turn shows as a "Finished" notice row.

| Information                 | Row header         | Opened row                                                                                                              | Live line                    | Pinned task list             | Task card in chat          | Pinned sub-agent row                           | Sub-agent card               | Reply footer / bare line                          |
| --------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ---------------------------- | -------------------------- | ---------------------------------------------- | ---------------------------- | ------------------------------------------------- |
| What the agent is doing now | —                  | the running step reads "Running …" (**twice**, with the live line)                                                      | **yes**                      | the current task, shimmering | the current task           | "Running a command" (**twice**, with the card) | "Running a command"          | —                                                 |
| How many actions            | "N steps"          | the summing line's counts                                                                                               | —                            | —                            | —                          | the sub-agent's "2 steps" (**twice**)          | "2 steps"                    | —                                                 |
| What kind                   | —                  | the summing line and each step's verb                                                                                   | the verb of the running call | —                            | —                          | the sub-agent's current verb                   | the same                     | —                                                 |
| How long, while running     | —                  | —                                                                                                                       | **yes**, ticking             | —                            | —                          | the sub-agent's time (**twice**)               | the same                     | —                                                 |
| How long, finished          | "Worked for 7s"    | —                                                                                                                       | —                            | —                            | —                          | —                                              | the sub-agent's final time   | "Worked for 7s" when there is no row (never both) |
| What failed                 | "1 command failed" | "1 command failed" again on the summing line (**twice** when opened), plus "Exit code 1" and the error line on the step | —                            | —                            | —                          | —                                              | failed steps inside the card | "Failed: <error>" for a failed turn               |
| Task progress               | —                  | —                                                                                                                       | —                            | "1 of 3 tasks"               | "1 of 3 tasks" (**twice**) | —                                              | —                            | —                                                 |

## 5. What the app knows

1. **About a turn:**
   - **Which turn is current:** the agent state has `turnId` and `status` (idle, starting, working, needs_input, done, failed, interrupted).
   - **When it started:** `turnStartedAt`, set when the message is accepted, before the agent's program starts. It exists only for the current turn; no start time is kept for past turns.
   - **When it ended:** a system item `turn:<turnId>` whose `createdAt` is the end time. Its text is the whole seconds (`"7s"`) for completed and interrupted turns, and the error message for failed turns.
2. **About each action** (`AgentItem`):
   - **What it is:** `kind`, `title` and `text`.
   - **Its type:** `presentation.type`, one of shell, files (read or edit; there is no "create"), search, mcp, thinking, sub_agent or plan.
   - **Details:** `status` (running, completed, failed, interrupted); for commands `command`, `cwd`, output and sometimes `exitCode`; for edits `files[]` with diffs.
   - **Sub-agents:** `children` and their last 40 steps.
   - **Time:** `createdAt` is the **only timestamp**: when the daemon first saw the item. There is no end time and no duration per action. Items loaded from an imported or resumed session all get the time they were loaded.
3. **Summaries:**
   - **Thinking:** text, streamed. Codex sends only short summaries, often empty.
   - **Task lists:** steps and their status.
   - **Sub-agents:** the last thing each one said.
   - **Tokens:** a context-window snapshot (used and limit), not per-turn usage.
   - **Dropped:** some timing the providers do send, Claude's turn `duration_ms` and OpenCode's part start and end times, is discarded by the daemon.
4. **Which action a permission is for is not known.** No provider's approval request sets `sourceItemId` on the pending request (only Codex's questions do, and those are not steps). Approvals are matched to calls by order. So the row's "waiting call" handling never triggers, and a waiting call reads "Running" inside the row (3.7).
5. **Labels possible with UI changes only:**
   - a live timer on the running turn's row (`turnStartedAt` and the existing `Elapsed`);
   - "Ran 1 command and read 2 files" as the row's own label (`stepSummary` over the row's rows);
   - failed, stopped and declined counts;
   - a time on interrupted turns ("Stopped after 7s"): the seconds are already in the `turn:` item, and only the "completed" check in `duration.ts` drops them;
   - the time each action started (`createdAt`), with the caveat for imported history;
   - time since the turn started, per action, for the live turn;
   - the number of sub-agents and their steps.
6. **Labels that need a daemon or protocol change:**
   - per-action durations ("Ran ls 3s") and "Thought for 5s": items have no end time;
   - a duration for failed turns: the error replaces the seconds;
   - exact or sub-second turn times, and times for past turns beyond the whole-second text;
   - per-turn tokens or cost;
   - marking which step waits on a permission (`sourceItemId`);
   - "Read N files" for Codex: Codex's reads and searches arrive as shell commands;
   - "Created N files" for providers other than Claude Code and Codex.

## 6. Differences between providers

The daemon turns every provider into the same item shapes (Codex's events, via `nativeToolItem` and `mapCodexItem`). There are six engines: Claude Code, Codex, OpenCode, Pi, OMP, and ACP. ACP serves about 40 presets, among them Antigravity, Copilot, Gemini, Cursor and Goose. The row's code is the same for all of them; what differs is what arrives.

1. **Thinking:**
   - **Claude Code** streams its thinking text, one row per block.
   - **Codex** sends only summaries, often empty, which the app hides. It sends many short items, which merge into one "Thought" row, so the count depends on how they merge.
   - **OpenCode and Pi** stream their reasoning text.
   - **ACP** puts a turn's whole thinking into one row placed at the first thought, which stays "Thinking" until the turn ends.
2. **Kinds of action:**
   - **Codex** reports reads, `rg` and `ls` as shell commands, so its turns read "Ran 14 commands" where Claude Code's read "Read 9 files, searched the code 3 times and ran 2 commands".
   - **ACP** shows fetch, delete, move and think as "Used N tools".
3. **New files:** "Created N files" exists only for Claude Code and Codex. Every other provider says "Edited".
4. **Exit codes:**
   - **Codex** reports them reliably.
   - **Claude Code** only inside error text, which the app parses.
   - **Most others** not at all.
5. **Sub-agents:**
   - **Claude Code** has Task sub-agents, including background ones that keep running after their turn ends (3.18–3.19), and can start a turn of its own when one reports back.
   - **Codex** has spawned agents with their own threads (3.16).
   - **OpenCode** has its task tool.
   - **ACP** has none.

   A sub-agent is never an action in the row, for any provider.

6. **Permissions:** every provider asks differently, but none says which call the request is for (5.4).
7. **History:** a resumed or imported session from any provider has no `turn:` items, so its turns never show "Worked for". Its actions all carry the load time.
