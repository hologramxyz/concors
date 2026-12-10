# Step 2: Overview and Supervisor to the target, then one version

Started 2026-12-09 21:00 on `feat/overview-board` (0decc953). Checks use Node 24. Screenshots are
local only, in `screens/<item>/`, at 1360 wide, light and dark, test data only.

## Items

### A1 needs-you-popup-both-views: done

- A List row's click, and "Answer" on a row, open the Needs you dialog, as a Board card does. The
  List no longer expands a row in place. Allow once, Decline, a question's short choices and Try
  again stay on the row and the card and answer there.
- The dialog: "Needs you N of M" with previous, next and close; the plain sentence as the title;
  the chat's name as a link, with "Waiting 5m"; the explanation; "My pick:"; the answers (a
  question's choices as full-width rows, the pick marked "Recommended"); "Show command" or "Show
  changes" closed. After an answer it moves to the next item still waiting, or the first one left
  before it, and closes when none are left.
- A reply box pinned under it, labelled "About: <title>", sends the words to the Supervisor with
  the chat mentioned, and opens the Supervisor on them.
- Specs updated: supervisor-overview (the List's expand test is now "a Needs you row in the List
  opens the same Needs you dialog as a Board card"), supervisor-status (the pick test reads the
  dialog).
- Checks: format, lint, type-check, unit tests (1135), supervisor-overview 13, supervisor,
  supervisor-status, supervisor-bots 36, mobile direct 39. All pass.

### A2 board-cards-match-target: done

- The four columns already shared the width equally (each at least 240px); below about 1000px of
  Board the page scrolls sideways. Kept.
- A card, top to bottom: the workspace (quiet, only when several are on screen) with "Ask
  Supervisor" in words at the top right; the chat's name (beside asking when there is no
  workspace line); the sentence in a quiet inset strip with the spinner at its right while
  Working; "N files changed" when the turn's brief has a count; a footer with the answers at the
  left and the age at the right. Ready for review keeps "Open chat". Done cards are one quiet
  block: name, workspace, and the day ("Today", "Yesterday", "Dec 7").
- Column headers are the status mark, name and count, with no fold control; empty ones stay at 0.
- The card's own group mark went: the column header carries it.
- Specs updated: supervisor-overview (card layout, column headers, files line, click targets),
  supervisor-bots (the Board question card's asking). New unit test: finished-day.
- Checks: format, lint, type-check, unit tests, supervisor-overview 13, supervisor-bots 8,
  supervisor and supervisor-status 28 (the dictation-shortcut test failed once in the full run and
  passed alone; it does not touch the Board), mobile e2e 80. All pass.

### A3 list-rows-match-target: done

- Each desktop List row is one line in fixed columns: the group mark, the chat's name (a column of
  its own width, the same on every row), the sentence (the spare width, then "N files changed"),
  the answers, "Ask Supervisor", the workspace (its own quiet column, only when several are on
  screen), and the age. The "Workspace / " prefix went.
- Group headers stay full-width bands. From 1280 wide nothing is cut with "…": the name, the
  sentence and the workspace wrap instead.
- Below a 720px List the workspace column moves under the chat's name, so the line still fits.
- Specs updated: supervisor-overview (row columns; the narrow-window checks now start at 860 wide,
  where a row holds two answers, asking, and the columns).
- Checks: format, lint, type-check, unit tests (1138), supervisor-overview 13, supervisor,
  supervisor-status and supervisor-bots 36 (the dictation-shortcut test again failed only in the
  full run and passed alone).

### A4 supervisor-in-sidebar-with-needs-you: done

- The sidebar has a "Supervisor" row with its avatar directly under Overview, a spinner while it
  works, and at its right "Needs you N" in the Needs you colour, hidden at 0. Overview's row no
  longer counts on a desktop (the phone keeps its count: it has no Supervisor row).
- The label opens the Needs you dialog on the first waiting item (from another page it brings up
  Overview first); the row opens the Supervisor's page.
- The page, in the main area: the avatar large at the top, its name, the same "Needs you N"
  label (which opens the dialog too); then its conversation in a centred column; the composer at
  the foot asks "Message Supervisor". Its message list and menu sit at the page's top right. Chat
  cards keep their answers and "Show command".
- The floating button and the quick-chat popup are gone on a desktop. Asking about a chat (a row's
  or card's "Ask Supervisor", the popup's reply box, a notification from the Supervisor) opens
  the page. The phone keeps its round button and sheet.
- App-only: a "supervisor" view in the app's navigation; the page reuses the Supervisor chat as
  the popup had it.
- Specs updated: supervisor, supervisor-status, supervisor-bots, supervisor-overview (popup steps
  now go through the sidebar rows). The spec helper that used to open the popup on landing now
  goes on to the Supervisor's page from its sidebar row unless a spec asks for Overview.
- Checks: format, lint, type-check, unit tests (1138); supervisor, supervisor-status,
  supervisor-bots, supervisor-overview, supervisor-mentions, chat-primitives, setup, chat,
  workspace, sidebar-nav, navigation, notifications: 65 pass (setup's one failure, two
  "Supervisor" headings, fixed and re-run); mobile direct 38 of 39, the provider-switch test
  passing alone.

### B1 copy-pass: done

- A working chat already says what it is doing in its chat's own live words, then its latest
  whole sentence, and "Working on it" only when there is neither (Step 1, item 3). Kept.
- "Wants to run a command" now says what the command is for when the item's written explanation
  opens by saying so ("It wants to run the test suite." gives "Wants to run the test suite"), on
  rows, cards and the dialog's title; never when that part names a command, a path or code.
- An item with several questions shows the first and "and 1 more question" ("and 2 more
  questions"), everywhere its sentence shows.
- No workspace prefixes: a phone row puts the workspace after the chat's name, quiet; a
  Supervisor chat card with a name another card shares shows its workspace after the name, muted,
  with no slash; tooltips name the chat alone. No "·" anywhere on Overview, the dialog or the
  cards (checked).
- New unit tests in plain-status.test.ts. Spec updated: supervisor-status (same-name cards).
- Checks: format, lint, type-check, unit tests (1141), the four Supervisor specs 48 of 49 (the
  flaky dictation-shortcut test).

### B2 loading-and-empty-states: done

- An empty group or column says so on a line of its own: "Nothing needs you", "No chat is
  working", "Nothing to review", "Nothing finished yet"; with no chats at all, Needs you says "No
  chats yet". In the List, the line sits in the rows' text column; on the Board, in a quiet
  dashed outline where the cards would be.
- While Overview loads, the Board shows a quiet placeholder card in each column (the List keeps
  its "Loading Overview…" line, as its spec asks: no groups at 0 while it loads).
- The Needs you dialog, while its explanation is written, shows two quiet lines as tall as a
  two-line explanation, and the explanation keeps at least that height, so nothing under it moves.
- The Supervisor's page, while its chat opens, shows the app's spinner and "Opening Supervisor…"
  in its middle; before its first message its welcome and quick starts show, as before.
- Spec updated: supervisor-status (no chats at all).
- Checks: format, lint, type-check, unit tests, supervisor-overview, supervisor-status,
  supervisor-bots 33 (the one failure fixed and re-run), mobile direct Supervisor specs 7.

### B3 spacing-and-type: done

- Two text sizes on Overview, the dialog and the Supervisor's page: the body size for names,
  sentences, the dialog's heading, title, explanation and a question's choices, and the small
  size for the rest. The dialog had used three (its title was larger, its body a step bigger
  than the List's). The "Needs you N" label keeps the Needs you count pill's own size, as the
  List's and Board's counts have it.
- Edges: the toolbar, the List's bands and the Board's columns already share the page's side
  padding (their specs check it); the Supervisor's header and its chat share one centred column.
- Fixed on the way: a missing space that joined two class names on the dialog's message.
- Checks: format, lint, type-check, unit tests (1141), the four Supervisor specs. The "empty
  Supervisor's welcome" test failed every time in the full status spec when the label was moved
  to the small size, and passes with the count pill's size; that change was undone in this
  commit (found while checking C1).

### C1 popup-motion: done

- The Needs you dialog opens and closes as the app's other dialogs do: the shared dialog fades and
  zooms in and out, and skips it under Reduce Motion. Kept.
- Stepping to the next item slides its content in from below, to the previous one from above,
  under a header that holds still; moving on after an answer slides in as Next does. Nothing
  moves under Reduce Motion (motion-safe only); existing motion settings, no new dependency.
- New spec: "the Needs you dialog zooms in like other dialogs and slides between items, but not
  under Reduce Motion".
- Checks: format, lint, type-check, unit tests (1141), supervisor-overview 14, supervisor-status 12.

### D1 customizable-supervisor: done

- A customize dialog for the one Supervisor, ported from origin/prototype-bot-customize: a live
  preview of its character with a Name field under it, a character picker (Body and Colour, from
  the character package), and Cancel and Save. Save waits for a change and a name.
- Opened from the Supervisor row's menu (Customize) and from its avatar at the top of its page.
- The name and character show wherever the Supervisor appears: its sidebar row (a still mark of
  the character), its page (the character large and alive, its name under it), its composer
  ("Message <name>"), "Ask <name>" on rows and cards, the Needs you dialog's reply box ("Message
  <name>", "Send to <name>"), its own item on Overview, and its question in its own chat ("<name>
  needs your input").
- Look only: no prompt, permission, model or behaviour setting; the dormant multi-bot daemon code
  is untouched. Saved on this device with the app's other preferences (localStorage, through the
  same helpers Overview's view and filter use); no daemon or protocol change.
- Characters load lazily: nothing from the character package loads until a character is chosen
  or the dialog opens (React lazy, with the Supervisor's own avatar while it loads). Where WebGL is
  missing the live character falls back to its still mark, and an unreadable saved look to the
  Supervisor's own avatar.
- New dependency (the only one, already added on origin/prototype-bot-customize):
  `@concors/supervisor-character` 0.1.0, vendored as `apps/desktop/vendor/concors-supervisor-character-0.1.0.tgz`
  (288 KB packed, 1.1 MB unpacked). Its own dependencies, installed with it (on disk in
  node_modules): three 0.187.0 (23 MB), @types/three 0.187.0 (4.7 MB), @dimforge/rapier3d-compat
  0.12.0 (7.3 MB), fflate 0.8.3 (828 KB), meshoptimizer 1.1.1 (304 KB), @tweenjs/tween.js 23.1.3
  (168 KB), @types/webxr 0.5.24 (56 KB), @types/stats.js 0.17.4 (16 KB). Installed offline from
  the local store; the lockfile gains the same 65 lines as on the prototype branch.
- New spec: supervisor-customize. New unit test: supervisor-identity.
- Also: the Supervisor's page fades its chat in under its header, as the popup did.
- Checks: format, lint, type-check, unit tests (1143); supervisor-customize, supervisor-overview,
  supervisor-status, supervisor-bots, supervisor, supervisor-mentions, setup: 56 of 57 (the
  flaky dictation-shortcut test); mobile direct Supervisor specs 7.

### C2 view-and-column-motion: done

- Switching List and Board: the view that comes in fades in (150ms), with the app's own animation
  utilities. Screenshots are stills of each view, since the motion itself is short.
- A card (or a List row) that changes group fades into its new column or group, and the cards
  around where it was and where it lands slide to their new places, closing the gap; a new chat
  fades in. Done with the browser's own animation API in a small hook (`card-motion.ts`): no new
  dependency. Nothing moves on first draw or under Reduce Motion.
- New spec: "switching List and Board fades the view in, and a card that changes column fades into
  the new one".
- Checks: format, lint, type-check, unit tests (1143); supervisor-customize, supervisor-overview,
  supervisor-status, supervisor-bots, supervisor: 52 pass; mobile direct Supervisor specs 7.

## Part E: one version (ship/ux-dec-10)

1. feat/overview-board pushed at 980d2052.
2. ship/ux-dec-10 created from it.
3. Merged origin/feat/native-open-folder-clean with a merge commit (3a741d68). Merging
   origin/polish/steady-controls after it said "Already up to date": the Open folder branch
   already holds it (its f70fbb10 merges it). No rebase.
   Conflicts, each settled by the rules:
   - `apps/desktop/src/App.tsx` (imports, one file holding both): this branch's Overview page and
     no Supervisor popup imports; the Open folder side's `LoaderCircle`, which its progress uses.
   - `apps/desktop/src/agents/chat.tsx` (one file holding both): the timeline keeps this branch's
     `LatestAnswerContext` around it and takes the Activity row's new `interrupted` prop; the row
     renderer's dependencies take the polish side's fork flags and keep this branch's `tight`.
   - `apps/desktop/src/mobile/shell.tsx` (imports): both sides' imports, `steady-save` and
     `ChevronDown`.
     Everything else merged on its own. The merge brings `@tauri-apps/plugin-dialog` 2.7.3 (the Open
     folder branch's dependency, fetched from the registry with the merged lockfile) and Rust
     changes for the system folder window.
4. Checks on the merged version: format, lint (0 errors), type-check, all unit tests (desktop
   1178, daemon 887, mobile 251, client-core 93, protocol 78, daemon-client 56, api-client 76),
   cargo fmt and clippy (-D warnings): pass. Desktop specs (supervisor, supervisor-status,
   supervisor-bots, supervisor-overview, supervisor-customize, supervisor-mentions, setup, chat and
   every chat-* spec, workspace and every workspace-* spec, pane-drag, pane-resize, pane-fork,
   agent-composer and every composer-* spec, folder-workspaces, projects, project-dialog-focus,
   sidebar-nav, corner-style): 134 of 136; the two failures (sidebar-nav's schedules test, the
   dictation-shortcut test) pass alone. Mobile direct 39 of 39.
   Mobile e2e 80 of 80.
5. Hand check on the merged build with the test daemons, light and dark (screenshots
   `screens/ship-ux-dec-10/NN-*-light.png` and `-dark.png`, local):
   - Cold launch lands on Overview, first in the sidebar, with the Supervisor row under it.
   - List and Board render with work in every group.
   - The dialog from a Board card ("Needs you 2 of 3"): Allow once answered it and the dialog
     moved on ("Needs you 2 of 2", "Which color?"). From a List row: answered, and it moved on
     to the question.
   - The Supervisor row read "Supervisor" with "Needs you 1"; its label opened "Needs you 1 of
     1"; the row opened its page (avatar, name, label, conversation, composer).
   - Customize from the page's avatar: named "Ada" with another body and colour, saved; the row
     read "Ada" with its character, the page its character and name, and the List "Ask Ada" on
     every row.
   - A chat turn (Game QA, after its approval): its Activity row reads "Worked for 11s"; opened,
     it lists the command it ran and "Allowed once". That is the polish side's design for a
     finished turn; while running it counts what it does ("Ran 1 command").
   - A split's divider dragged and released held one value for the next 900ms: nothing flashed.
   - Open folder: the dialog opened, a typed sandbox path listed its one folder, and the button
     named it. Only a temp path shows, no real folders or username.
     What did not work: nothing in these steps. Not checked: the system folder window itself
     (Tauri only; the web build uses the in-app dialog), and real models.
6. Trial merge into origin/main in a scratch checkout (09790982, not pushed): no conflicts; its
   type-check, lint and the desktop (1181) and daemon (892) unit tests pass. Scratch checkout
   removed.

7. ship/ux-dec-10 pushed. Everything started was stopped: test daemons, dev servers, browsers;
   the scratch checkout removed. Temporary spec files lived in the scratchpad and were copied in
   only while running.

## Part 1 of the fix round (ship/ux-dec-10)

### F5 take-rebuild-out: done

- `git revert ecda627b`. The revert removes the character package, its vendored file, the
  identity store, the look components and the customize spec; the lockfile goes back to its
  state before D1. The README conflict kept this log as it was (the D1 entry stays as history).
- The name is "Supervisor" everywhere and the avatar is the default Supervisor mark.

### F1 supervisor-row-name-not-cut: done

- The row is two lines when anything waits: the avatar and the name (wrapping, never cut), then
  "Needs you N" starting at the name's left edge. With nothing waiting it is one line (31px).
- Measured at 0, 1 and 3 waiting and with a long name set in place: name and label both start
  at x=36, the label under the name, nothing cut. Screenshots in
  `screens/supervisor-row-name-not-cut/`.
- Checks: format, lint, type-check; supervisor-status and supervisor-bots specs 20 of 20.

### F2 list-ready-rows-open-chat: done

- A Ready for review List row has "Open chat" in the answers column, just before asking, as its
  Board card has. One `openChat` element now serves both.
- The phone's List keeps its rows as they were: the fix names the List's answers column, which
  only the desktop List has.
- Spec: supervisor-overview checks the button in the row's answers column; 15 of 15. Screenshots
  in `screens/list-ready-rows-open-chat/`.

### F3 supervisor-page-avatar: done

- The page's avatar is twice its size (`size-24`, 78px here, was 39px), with the name and the
  "Needs you N" label centred under it: measured centres 785, 785, 785. Screenshots in
  `screens/supervisor-page-avatar/`.
- The off-centre welcome (about 10 minutes of the 20): it does not reproduce on this branch. With
  3 waiting and the label at 11px, at 12px (`text-xs`) and set in place at 13px and 14px, the
  welcome's gap above and below is equal (108.97px each); the "empty Supervisor's welcome" test
  passes alone at 11px and 12px and in the whole supervisor-status file (12 of 12) at 12px with
  both the 39px and the 78px avatar. The label's height is set by `leading-5`, so its font size
  never changes the header's height. The failure in Step 2 happened while B3 was in progress,
  with code that is no longer the same; the likely cause then was the Supervisor's own answer
  arriving during the measurement and replacing the welcome (the same thing happened to the
  13px check here, where the welcome had gone by the time it was measured), not the label. The
  label stays 11px, the size of the other Needs you pill.

### F4 ask-button-avatar: done

- Asking on every Board card and List row (and the phone's rows, which share the button) is the
  Supervisor's small mark followed by "Ask"; the chat icon is gone. Same button, size and place.
  On a List narrower than 768px it is the mark alone, as the icon was alone before.
- Its accessible name and tooltip are "Ask Supervisor" everywhere; a Board card's button, which
  showed its words and had no tooltip, now has the tooltip too.
- Specs: supervisor-overview and supervisor-bots now look for "Ask" and the mark and find the
  button by its name; supervisor-status, supervisor-mentions, supervisor-overview and
  supervisor-bots 36 of 36. Screenshots in `screens/ask-button-avatar/`.

### F6 merge-main: done

- `git merge origin/main` (e5f6d20a, desktop 0.20.14) with a merge commit, 60da0eda. No conflicts.
- Main's two commits touch the composer and the daemon's Claude provider. Read on both sides:
  the composer keeps main's billing badge (`BillingBadge`, `billingView`) beside this branch's
  page placeholder and the rest of its changes; the Claude provider keeps main's billing control
  (`claudeBilling` at start and per turn) beside this branch's tool-refusal hook. Nothing to
  choose.

### Fix round checks (merged build)

- Format, lint (0 errors), type-check: pass. Unit tests: desktop 1179, daemon 892, mobile 251,
  client-core 93, protocol 78, daemon-client 56, api-client 76, all pass. cargo fmt and clippy
  pass.
- Desktop specs (supervisor, overview, chat, workspaces, pane-drag, timeline, composer, Open
  folder, sidebar): 137 of 139. The two failures pass alone (2 of 2): sidebar-nav "no count of
  active schedules" and supervisor "Escape stops the Supervisor's running turn", the same two as
  in Step 2.
- Mobile direct 38 of 39; the provider switch failed in the long run and passes alone (2 of 2).
  Mobile e2e 80 of 80.

### Fix round hand check (merged build, light and dark)

- Sidebar row at 0, 1 and 3 waiting and with a long name: one line at 0 (31px), the label under
  the name at the name's left edge otherwise, nothing cut.
- Asking on a Board card and a List row: the Supervisor's mark and "Ask", tooltip "Ask
  Supervisor"; on the row it opened the Supervisor with "@Color picker " in its composer.
- A List Ready for review row's "Open chat" opened the Release editor chat.
- The Supervisor page: the 78px avatar, the name and "Needs you 3" centred under it; the label
  opened "Needs you 1 of 3".
- Screenshots in `screens/fix-round-handcheck/`.

## Round of Dec 10: the count circle and the floating avatar (ship/ux-dec-10)

### 1 supervisor-row-count-circle: done (f095bafb)

- The Supervisor's sidebar row is one line again: its mark, its name, the spinner while it works,
  and at the right end the count in the circle that sits beside Overview's "Needs you" group
  header (the same `NeedsYouCount`: Needs you colour, 11px, round). Left out at 0.
- The circle is its own button beside the row's button: it opens the Needs you dialog on the
  first waiting item; the rest of the row opens the Supervisor's page. Its accessible name and
  tooltip read "Needs you 3".
- The name wraps and is never cut: measured at 0, 1 and 3 waiting (31px, one line, circle level
  with the name's first line, 7px from the row's right edge) and with a long name set in place
  (49px, two lines, circle on the first line). Screenshots in
  `screens/supervisor-row-count-circle/`.
- Specs: the shared `needsYouCount` reads the circle; the sidebar specs look for the circle, its
  name, its tooltip and that it sits on the name's line.

### 2 supervisor-avatar-prototype-position: done (3aa9a39b)

- Ported from origin/prototype-bot-customize (e2204033), `bot-header.tsx` and its App change
  "Supervisor chat without the header bar": the avatar floats centred at the top of the chat,
  40px, 6px from the top of the page, with the prototype's name card under it (bordered
  `bg-popover/60`, shadow, backdrop blur), the timeline leaving the header's height at its top,
  and the prototype's fade over the chat's column: 56px tall, 768px wide,
  `bg-linear-to-b from-background to-transparent`. The page's title bar floats over the chat, as
  in the prototype, so the chat runs to the top of the page.
- This replaces the 78px avatar block from "Supervisor page: a larger avatar, centred with its
  label". No commit "Supervisor page: fade chat text under the header" exists on either branch,
  so there was no earlier fade to replace.
- The "Needs you N" label sits under the name card, hidden at 0, and opens the Needs you dialog.
- On this branch the avatar is the default Supervisor mark (it blinks, and glances while the
  Supervisor works, as before).
- Measured against the prototype at 1360x850, light and dark: avatar 40x40 at (765, 14), name
  card 71x20 at (749, 63), fade 768x56 at (401, 8), timeline top padding 89.6px: identical.
  Screenshots in `screens/supervisor-avatar-prototype-position/ship/`.

### Checks (ship/ux-dec-10 at 3aa9a39b)

- Format, type-check: pass. Lint: 0 errors (the 2 warnings are the existing console lines in
  `apps/desktop/scripts/release-highlights.ts`).
- Unit tests: desktop 1179, daemon 892, mobile 251, client-core 93, protocol 78, daemon-client 56,
  api-client 76, all pass.
- Specs: supervisor, supervisor-bots and supervisor-status 35 of 36; the one failure is the
  "Escape stops the Supervisor's running turn and the dictation shortcut" test already logged
  below, which then passed 1 of 2 alone. supervisor-overview and supervisor-mentions 16 of 16.

### Hand check (light and dark)

- Sidebar row at 0, 1 and 3 waiting: one line each; the circle shows "1" and "3", tooltip "Needs
  you 3"; the circle opened "Needs you 1 of 3"; the rest of the row opened the Supervisor page.
- The Supervisor page scrolled: chat text passes under the avatar and fades out over the top
  56px; the name card and "Needs you 3" stay readable over it; the label opened "Needs you 1 of
  3"; the page's menu at the top right still opens over the floating title bar.

### On feat/supervisor-customize (merge d6e4ef44)

- ship/ux-dec-10 merged into feat/supervisor-customize with a merge commit; no rebase. Conflicts in
  `nav.tsx` and `overview-page.tsx` only, both resolved in the merge, which is where each change
  is finished on this branch:
  - The row keeps this branch's 36px still character, its whole-row button named by the saved
    name and its Customize menu; the count circle sits at the right end of the name's line, before
    the menu's 24px slot (the menu, shown on hover or focus, is now centred on the row's height
    rather than at its top, so the two stay on one line).
  - The page's avatar is the live character following the Supervisor's own turn, at the
    prototype's 40px (was 78px), still the button that opens Customize where the daemon can save
    the look. The name card shows the saved name.
- Specs: supervisor-customize looks for the 40px character and opens the popup from the row's
  circle.
- Measured against the prototype at 1360x850, light and dark: avatar 40x40 at (765, 14), name
  card 71x20 at (749, 63), fade 768x56 at (401, 8) with the same gradient, timeline top padding
  89.6px: identical. Side by side in `screens/supervisor-avatar-prototype-position/`.
- Row at 0, 1 and 3 waiting: one line (49px with the 36px character), circle "1" and "3" level
  with the name, tooltip "Needs you 3", the circle opened "Needs you 1 of 3", the row opened the
  page; a long name wraps to three lines and is not cut. Page scrolled: text fades under the live
  character, "Needs you 3" under the name card opened "Needs you 1 of 3".
- Checks at d6e4ef44: format, type-check pass; lint 0 errors (the same 2 warnings); unit tests
  desktop 1196, daemon 894, protocol 82, mobile 251, client-core 93, daemon-client 56, api-client
  76, all pass. Specs: supervisor, supervisor-bots, supervisor-status and supervisor-mentions 37
  of 37; supervisor-overview 15 of 15; supervisor-customize and its phone spec 6 of 6. In an
  earlier mixed run, "Supervisor uses the unified chat" failed when run right after the customize
  spec (a third "Hello from Codex") and passed alone.

## Follow-ups of Dec 10: scroll bar and sidebar groups (ship/ux-dec-10)

### 1 supervisor-page-no-scroll-bar: done (da56d564)

- The browser's own bar was already hidden on the Supervisor's chat, as on every chat
  (`HIDE_NATIVE_SCROLLBAR`). The bar that showed is the chat's floating thumb
  (`OverlayScrollbar`): on this page it sits down the right side of the 760px column, in the
  middle of the window, and comes out while scrolling and whenever the pointer passes within
  12px of that edge. The Supervisor's page now leaves the thumb out; ordinary chats keep it.
- Scrolling is unchanged: wheel, trackpad and keys scroll the same element, and "Latest" still
  brings the chat to its end. Only dragging the thumb is gone, with the thumb.
- Spec: supervisor.spec checks no thumb and no native bar's width, then wheel, Latest, Page Up
  and End. Screenshots after a wheel scroll with the pointer at the column's edge, in
  `screens/supervisor-page-no-scroll-bar/`.

### 2 sidebar-rows-grouped: done (bc043143)

- Overview and Supervisor, then Schedules, Webhooks and Pull requests, then Workspaces and
  Previews. The groups are apart by the sidebar's own gap above Workspaces (the column's
  `space-y-4`); rows within a group keep their 2px. No headers, labels or lines.
- Spec: sidebar-nav measures the gap between the groups against the gap above Workspaces.
  Screenshots at 0 and 3 waiting in `screens/sidebar-rows-grouped/`.

### Checks (ship/ux-dec-10 at bc043143)

- Format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests: desktop 1179,
  daemon 892, mobile 251, client-core 93, protocol 78, daemon-client 56, api-client 76.
- Specs: supervisor, supervisor-bots, supervisor-status, supervisor-mentions 37 of 38 (the
  dictation-shortcut test again; 2 of 2 alone); supervisor-overview 15 of 15; sidebar-nav,
  sidebar-folding, sidebar-polish, sidebar-rail, sidebar-search and composer-menus-sidebar 27
  of 27.
- Hand check, light and dark: the sidebar at 0 and 3 waiting in its two groups; the Supervisor
  page scrolled by the wheel with the pointer at the column's edge: no bar, Latest shown.

### Measured, not changed: a normal sidebar row

- At 1360 wide (root font 13px): Schedules, Webhooks and Pull requests rows are 31px tall; their
  text is 13px (18.2px line height), weight 400; their icon is 13x13px; the text starts at x=33.

### On feat/supervisor-customize (merge aefd7aba, then 172a661b)

- ship/ux-dec-10 merged with a merge commit; the only conflict was this README (both sides added
  notes; both kept). The scroll bar and the sidebar groups came in unchanged.

### 3 supervisor-row-same-size: done (172a661b)

- The Supervisor's row is built as the other rows: their padding, gap and text (13px, weight 400,
  muted until it is the open page). Its character is drawn still at 13px, the other rows' icon
  size (`size-4`), in their icon column, so "Supervisor" starts at x=33 as "Overview" and
  "Schedules" do. Measured at 0 and 3 waiting, light and dark: 31px tall, as every other row; mark
  13x13 at x=13. The count circle and the Customize menu stay.
- The character's floor moves from 16px to 13px (`CHARACTER_MIN`), so the row shows the saved look
  rather than the flat avatar. The flat avatar, which stands in while the character loads or
  where WebGL2 is missing, keeps its own 16px floor; the icon column stays 13px wide around it, so
  the name does not move.
- No other row changed size. Specs: sidebar-nav compares the Supervisor's row with Schedules,
  Webhooks and Pull requests (height, text start, text size, weight and colour, icon box);
  supervisor-customize looks for the 13px mark. Screenshots in `screens/supervisor-row-same-size/`.

### Checks (feat/supervisor-customize at 172a661b)

- Format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests: desktop 1196, daemon
  894, protocol 82, mobile 251, client-core 93, daemon-client 56, api-client 76.
- Specs: supervisor, supervisor-bots, supervisor-status, supervisor-mentions 38 of 38;
  supervisor-overview 15 of 15; the six sidebar specs 28 of 28; supervisor-customize and its
  phone spec 6 of 6.
- Hand check, light and dark: the sidebar at 0 and 3 waiting (two groups, the Supervisor's row
  the size of the others); the Supervisor page scrolled by the wheel: no bar, Latest shown.

## Needs you popup: lighter, plain, with the Supervisor's avatar (ship/ux-dec-10)

Reused, restyled in place: `OverviewReview`, `QuickApproval`, `TryAgain` and the question
`PendingInput` draws in the dialog (`plain`). The phone has no Needs you dialog and keeps its
behaviour; rows and Supervisor updates keep theirs. Before and after, light and dark, in
`screens/needs-you-popup-lighter/`.

### 1 popup-fewer-lines: done (a82d223d)

- One outer border. No divider above the buttons or the reply box, no box around the choices, no
  border on a choice, no group header ("PUN TOPIC"); the parts are apart by spacing only.
- Choices are plain rows: a letter key (A, B, C...), the label, "Recommended" muted on the pick,
  its description one muted line under it. The chosen row is filled. "Something else" is the
  last row with its own letter and turns into a text field when chosen.
- Up and Down move the choice (from the rows or from anywhere in the dialog but a text field), a
  letter picks its row, Enter on a row confirms.
- Buttons at the bottom right: a question's "Confirm"; an approval's "Decline" then "Allow once"
  (primary); a failure's "Try again".

### 2 popup-title-and-label: done (c5beb5f8)

- "Needs you" in the dialog title's size and weight, the count beside it muted.
- The title is one short line (`reviewTitle`): a question's question sentence, the rest of its
  words leading the body; an approval "Wants to save a new file", "Wants to edit a file", "Wants
  to run a command" or "Wants to use a tool". No path, command or file name.
- Under it, on one line: the chat's name as a link and how long it has waited.
- The body is the written explanation; the separate "My pick:" line is gone. When a choice is
  marked "Recommended" there is no pick sentence; otherwise "My pick: ..." is the body's last
  sentence.

### 3 popup-no-raw-data: done (b302199a)

- No diff, command, path, "+" line or monospace block in the main view. A "..." menu in the
  header, beside previous, next and close, holds "Show changes", "Show command" or "Show
  details" and "Open chat". Chosen, the raw block opens under the body (the item then says
  "Hide ..."); it is closed again for the next item and the next time the popup opens.

### 4 popup-reply-composer: done (43edf2be)

- The "About: ..." box is gone. Under the popup, its own rounded surface in the chat composer's
  style (`rounded-2xl border bg-background p-2 shadow-sm`, the same send button): the
  Supervisor's mark, "Ask Supervisor about this", send. It sends to the Supervisor with the item
  mentioned, as before.
- The Supervisor's mark (40px) sits above the popup, centred on its top edge.

### Checks (ship/ux-dec-10 at 0f44e5ad)

- Format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests: desktop 1181 (2 new
  for the title), daemon 892, mobile 251, client-core 93, protocol 78, daemon-client 56,
  api-client 76.
- Specs: supervisor-overview 15 of 15; supervisor-status and supervisor-bots 20 of 20;
  supervisor and supervisor-mentions 17 of 18. The failure is the "Escape stops the
  Supervisor's running turn and the dictation shortcut" test; it fails 2 of 3 alone on the base
  commit 15d970de too. One spec fix landed after the four changes, in its own commit (0f44e5ad):
  an explanation check that now ends with the pick sentence.
- Hand check, light and dark: a question with four choices (C picks Space, Up and Down move,
  E opens the field, Up from the field returns, B then Enter answered it), an approval to write a
  file (no raw lines in the main view; the menu holds "Show changes" and "Open chat"; shown, the
  diff opens under the body; reopened, it is closed), an approval to run a command and a failure.

### Needs you popup on feat/supervisor-customize (merge 83d05f0f, then 1a3d7a7c)

- ship/ux-dec-10 merged with a merge commit; the only conflict was this README (both kept). The
  four changes came in unchanged.
- 1a3d7a7c: the popup's avatar on its top edge is the character's still mark (40px), and the
  composer's is the still mark at 16px, the size it has on Ask; the placeholder uses the saved
  name ("Ask Ada about this"), as the send button's name does. supervisor-customize checks both
  marks and the placeholder with a saved name.
- Checks at 1a3d7a7c: format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests:
  desktop 1198, daemon 894, protocol 82, mobile 251, client-core 93, daemon-client 56,
  api-client 76. Specs: supervisor-overview 15 of 15; supervisor-status and supervisor-bots 20 of
  20; supervisor and supervisor-mentions 18 of 18; supervisor-customize and its phone spec 6 of 6.
- Hand check, light and dark, the same four items and keys as on ship: all as there, with the
  character on the popup and in the composer. Screenshots in
  `screens/needs-you-popup-lighter/feat/`.

## Needs you popup: text hierarchy, spacing, no avatar on top (ship/ux-dec-10)

The same reused parts (`OverviewReview`, `QuickApproval`, `TryAgain`, the question in
`PendingInput` drawn `plain`), restyled in place. The phone keeps its behaviour. Before beside
after, light and dark, in `screens/needs-you-popup-hierarchy/`.

### 1 popup-no-top-avatar: done (66edafaf)

- The Supervisor's mark on the popup's top edge is gone; the mark in the composer under the popup
  stays. The popup's top padding, which made room for it, is now its side padding.

### 2 popup-text-hierarchy: done (4253b219)

- Title (the question sentence or the fixed approval phrase): the dialog title's size (16px),
  semibold, full ink: the largest text in the popup.
- "Needs you 1 of 4": the body size (13px), medium; "Needs you" in full ink, the count muted.
- The line under the title: 12px, muted. Body: 13px, regular, full ink.
- A choice's label: 13px, medium; its description and "Recommended": 12px, muted. Letter keys:
  12px, muted, in their chip (they were 11px).
- Three text sizes in the popup: 16px, 13px and 12px (checked in supervisor-overview).

### 3 popup-spacing: done (c016c58b)

- On the app's 0.25rem scale: the smallest step 1, a small step 2, a medium step 4, the popup's
  padding 5 on all four sides (with the 13px root these are 3.25, 6.5, 13 and 16.25px).
- Header to title: medium. Title to its line: smallest. That block to the body, body to the
  choices, choices to the buttons: medium. Body paragraphs (the agent's own words too): small.
- The large gap over the choices came from the explanation's two-line minimum height and the
  space kept for the question's hidden legend; both are gone in the popup.
- Choice rows: one full-width hit area each, even padding (step 2), the letter key on the
  label's first line, a small step between rows; the selected fill reaches the text's left and
  right edges.
- The buttons' right edge is the close button's; the space under them is the side padding.
- The composer: as wide as the popup, a small step under it, its mark on the popup's text edge.

### 4 popup-body-no-filler: done (a5304e9e)

- In the popup, the explanation drops the generic sentences any item could have ("It has a
  question for you.", "It wants your OK before it goes on.", "Once you answer, it carries on.")
  when the item has words of its own: the rest of its question, the explanation's other
  sentences, or the agent's message, which then shows in their place. With nothing else to say,
  the generic sentences stay.

### 5 popup-pick-preselected: done (5857a766)

- A choice marked "Recommended" is selected when the popup opens, so "Confirm" is enabled at
  once; a pick written after the popup opened selects it then, unless the person chose already.
  With no recommended choice nothing is selected and "Confirm" stays disabled.

### Checks (ship/ux-dec-10 at a0a6b230)

- Format and type-check pass; lint 0 errors (the same 2 warnings). Unit tests: desktop 1182 (1
  new for the filler), daemon 892, mobile 251, client-core 93, protocol 78, daemon-client 56,
  api-client 76.
- Specs: supervisor-overview, supervisor-status and supervisor-bots 35 of 35; supervisor and
  supervisor-mentions 17 of 18 (the same "Escape stops the Supervisor's running turn and the
  dictation shortcut" test, failing on the base commit too). One lint fix to the spacing check
  landed after the five changes, in its own commit (a0a6b230).
- Hand check, light and dark: the four-choice question opens with its recommended choice
  selected and "Confirm" enabled, its body only the question's own sentence; letters, Up and
  Down, "Something else" and Enter work. The write approval, the command approval and the failure
  (no other words) keep their one generic sentence. No mark on the popup's edge. Measured: equal
  padding, the steps above, buttons under the close button, composer as wide as the popup.

### Text hierarchy and spacing on feat/supervisor-customize (merge 27b6a106, then 536de949)

- ship/ux-dec-10 merged with a merge commit. Conflicts: the popup (the avatar block went, as on
  ship; the composer takes ship's spacing and keeps this branch's character mark, still, at
  16px) and this README (both kept). The five changes came in otherwise unchanged.
- 536de949: supervisor-customize no longer looks for the character on the popup's top edge; it
  checks the composer's still mark and that it is the popup's only one.
- Checks at 536de949: format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests:
  desktop 1199, daemon 894, protocol 82, mobile 251, client-core 93, daemon-client 56,
  api-client 76. Specs: supervisor-overview, supervisor-status and supervisor-bots 35 of 35;
  supervisor and supervisor-mentions 18 of 18; supervisor-customize and its phone spec 6 of 6.
- Hand check, light and dark, the same four items, keys and measurements as on ship: all as
  there, the character only in the composer. Screenshots in
  `screens/needs-you-popup-hierarchy/feat/`.

## Needs you popup: two details (ship/ux-dec-10)

Before beside after, light and dark, in `screens/needs-you-popup-details/`.

### 1 popup-selected-choice-contrast: done (3f36584d)

- The selected row's letter key is filled with the primary colour (black in light, white in
  dark) and its letter is in the primary foreground. The row keeps its quiet fill; its label is
  in full ink, its description and "Recommended" stay muted. Unselected rows are unchanged.
- Keyboard focus is still the row's ring, apart from the selection's key and fill.
- supervisor-overview checks the selected key has the colours "Confirm" has, and the others not.

### 2 popup-composer-same-corners: done (8f677e71)

- The composer under the popup has the popup's radius (`rounded-xl`, was `rounded-2xl`), in both
  themes; supervisor-overview checks the two radii are equal.

### Checks (ship/ux-dec-10 at 8f677e71)

- Format and type-check pass; lint 0 errors (the same 2 warnings); unit tests pass (desktop
  1182). Specs: supervisor-overview and supervisor 32 of 32.
- Hand check, light and dark: the four-choice question opens with Cats (recommended) selected,
  its key filled; C picks Space, whose key takes the fill and whose row shows the focus ring;
  Down moves the selection to Bread.

### Two details on feat/supervisor-customize (merge 740c2a89)

- ship/ux-dec-10 merged with a merge commit. Conflicts: the composer (ship's `rounded-xl` with
  this branch's character mark) and this README (both kept).
- Checks at 740c2a89: format, type-check pass; lint 0 errors (the same 2 warnings); unit tests
  pass (desktop 1199). Specs: supervisor-overview and supervisor 32 of 32.
- Hand check, light and dark, the same question and keys as on ship: all as there. Screenshots in
  `screens/needs-you-popup-details/feat/`.

## Fixes from the hand walkthrough (ship/ux-dec-10)

Before beside after, light and dark, in `screens/walkthrough-fixes/` (the Board and the List at
1000px, the popup on a three-choice question with long labels and on a write approval, and the
Supervisor's page scrolled under its avatar).

### 1 card-question-no-overflow: done (dd324c5c)

- On a desktop's Board card and List row, a question's choices show only when every one fits on
  one line where the answers go (a card: its footer beside the age; a row: the answers' room plus
  what the sentence can give up above its least width). Otherwise one "Answer" opens the popup.
  An unseen copy of the choices, clipped to the item, is measured as the item resizes.
- The Board's columns share the width down to 160px each (was 240px), so at 1000px wide (the
  default sidebar) the Board has no sideways scroll bar; narrower, it scrolls as before.
- With the narrower columns, a card's footer wraps (the age goes under the answers) rather than
  running past the card, as "Allow once", "Decline" and the age did at 1000px.

### 2 recommended-once: done (2fe949d2)

- Where the app marks a choice "Recommended" (the popup, and an open question under a Supervisor
  update or chat card), a trailing "(Recommended)" or "(recommended)" goes from its label.

### 3 popup-descriptions-wrap: done (6c9cf785)

- A choice's description wraps onto as many lines as it needs. Nothing else in the popup is cut
  with "…" either: the title is whole, the line under it wraps, the agent's message is whole (it
  was four lines at most).

### 4 supervisor-page-text-clear-of-avatar: done (fa3c96ae)

- Across the chat's column, the avatar's area has a solid backing in the page's colour from the
  top to below the lowest of the avatar, its name card and the Needs you label, then a short fade.
  The chat's first message starts under the fade. The avatar's position and size are unchanged;
  the page's message-list button and menu sit above the backing.

### 5 needs-you-card-opens-popup: done (903104e0)

- On a Needs you card and a Needs you List row, a click anywhere but a button, the chat's name
  included, opens the popup; the chat's name is plain text there, and the chat is the popup's
  link. Cards and rows in the other groups still open the chat.

### 6 no-file-count-before-approval: done (b5bb5e71)

- "N files changed" leaves out the files a write or an edit still waiting for approval would
  change; with none made yet, there is no count.

### 7 popup-steady-position: done (03aec438)

- The popup opens centred; from then on its top edge stays where it is, while stepping between
  items and while raw details open, and only its height changes (at most to 1rem above the
  window's foot, its body scrolling inside).

### Checks (ship/ux-dec-10 at 03aec438)

- Format and type-check pass; lint 0 errors (the same 2 warnings). Unit tests: desktop 1186 (4
  new), daemon 892, mobile 251, client-core 93, protocol 78, daemon-client 56, api-client 76.
- Specs: supervisor-overview, supervisor-status and supervisor-bots 35 of 35; supervisor and
  supervisor-mentions 17 of 18 (the "Escape stops the Supervisor's running turn and the
  dictation shortcut" test, which then passed alone, as in earlier rounds).
- Hand check, light and dark, at 1000px: the three-choice question's card and row show "Answer"
  and the Board does not scroll sideways; in the popup "Keep it" is marked "Recommended" once and
  every description is whole; the popup's top stayed at the same place stepping to the write
  approval and back; a click on a Needs you row's chat name opened the popup; on the Supervisor's
  page no message reads behind the avatar, its name or the label.

### The walkthrough fixes on feat/supervisor-customize (merge 0400b603)

- ship/ux-dec-10 merged with a merge commit. Conflicts: the imports of the popup and of the
  Overview card (both sides kept: this branch's saved name, ship's measuring and anchoring) and
  this README (both kept). The seven fixes came in otherwise unchanged; the card's chat name, now
  plain text, keeps the saved name for the Supervisor's own item.
- Checks at 0400b603: format, type-check pass; lint 0 errors (the same 2 warnings). Unit tests:
  desktop 1203, daemon 894, protocol 82, mobile 251, client-core 93, daemon-client 56,
  api-client 76. Specs: supervisor-overview, supervisor-status and supervisor-bots 35 of 35;
  supervisor and supervisor-mentions 18 of 18; supervisor-customize and its phone spec 6 of 6.
- Hand check, light and dark, the same cases as on ship: all as there, with the character on the
  Supervisor's page over its solid backing. Screenshots in `screens/walkthrough-fixes/feat/`.

## DECISIONS

- DECISION: The popup's reply box sends at once when the Supervisor is idle. While it is busy, the
  words go into its composer with the chat mentioned (the existing "Ask Supervisor" path) and the
  Supervisor opens, so nothing is queued behind a turn without the person seeing it.
- DECISION: The dialog's own "Ask Supervisor" button and its "quote the selected words" went; the
  reply box replaces them. Rows and cards keep their "Ask Supervisor" button, which still fills
  the Supervisor's composer.
- DECISION: "N files changed" on a Working card shows only once the daemon's brief for the turn
  has a count; the app does not count files itself (that would need a daemon change).
- DECISION: The Supervisor's page stays mounted (hidden) while Overview shows, as the popup did.
  Remounting it reloads its chat from history, and then some answered-request rows come back in
  the daemon's raw wording instead of one line, and its folds close again. Keeping it mounted
  also keeps a draft and scroll place. The raw-wording-on-reload difference is older than this
  step and is worth a look (it needs no daemon change to see: reload the app on the Supervisor's
  page after answering a request).
- DECISION: The Needs you label on another page (Schedules, a workspace) first brings up
  Overview, then opens the dialog, since the dialog lives with Overview.
- DECISION: Live words for a working chat only cover steps that start after the app opens:
  the daemon gives no "current step" for a chat, and loading each working chat's history just to
  word its row is a request per chat. "Working on it" remains the last fallback.
- DECISION: The Supervisor's own update rows (not its chat cards) still name a chat as
  "Workspace / Chat" when two chats share a name; the item's scope was Overview, the dialog and
  the chat cards.
- DECISION: Worth a look by an engineer: on the Supervisor's page, after "/clear" with chats
  waiting, the empty chat's welcome stops sitting in the middle when the header's "Needs you N"
  label is 12px instead of 11px (the "empty Supervisor's welcome" spec catches it). The label
  keeps 11px; the cause, likely in how the start screen measures its room, was not found.
- DECISION: The customize dialog keeps the prototype's Body and Colour groups as "a character
  picker" and leaves out its Material and Face groups and its name picks (bot role words), to keep
  to "a name field, a character picker, Cancel and Save". The colour swatches and the character
  are drawn in the character package's own palette colours: they are the character's look, not
  app colours.
- DECISION: The customized name and look are per device (the app's preference store), not
  shared across machines or with the phone: sharing them would need the daemon to keep them,
  which the prototype did with a protocol change. The phone keeps its own avatar and "Supervisor".
- DECISION: The sidebar row's small mark is the character drawn still, as SVG; only the page's
  large avatar and the dialog's preview run the live 3D character, so a page never starts more
  than two WebGL views for it. The mention mark in the composer and the Supervisor's avatar on
  the phone keep its own avatar: not done in this step.
- DECISION: The view switch fades the new view in rather than cross-fading both: keeping the old
  view mounted while it fades out would keep two copies of Overview live at once. The old view
  goes at once and the new one fades in over 150ms.
- DECISION: Merging polish/steady-controls after the Open folder branch was a no-op ("Already
  up to date"), so ship/ux-dec-10 has one merge commit, not two.
- DECISION: The merge fetched `@tauri-apps/plugin-dialog` 2.7.3 from the public registry: it is the
  Open folder branch's own dependency, pinned by its lockfile, and the merged app does not build
  without it.
- DECISION: Below a 720px List the workspace shows under the chat's name rather than in its own
  column; a separate column does not fit beside two answers and asking at that width.
- DECISION: The supervisor.spec "Escape stops the Supervisor's running turn and the dictation
  shortcut" test fails when run after the other Supervisor specs and passes alone, on A2 and A3
  alike. It does not touch Overview; logged, not fixed.
- DECISION: A Done card shows no failed mark and no sentence, as the target asks ("name,
  workspace, day"). A failure still waiting on the person is in Needs you.
- DECISION (fix round): F5 (the revert) went first, before F1 to F4, so the revert is a clean
  `git revert` with no code conflicts and F1 to F4 are built on the code that ships. The commits
  are in the order F5, F1, F2, F3, F4, F6.
- DECISION (Dec 10): The brief says the name shows "as in the prototype (on hover)". The
  prototype at e2204033 shows the name all the time, in a small card under the avatar, with no
  hover state (checked in its running page, light and dark). The port follows the prototype: the
  name card always shows, and the "Needs you N" label sits directly under that card rather than
  between the avatar and the name, so the prototype's avatar and name stay as they are.
- DECISION (Dec 10): To put the avatar where the prototype has it, the port also takes the
  prototype's floating title bar on the Supervisor's page (its "Supervisor chat without the
  header bar" change to `App.tsx`). Without it the whole page sits 30px lower than the
  prototype's. The page's message-list button and menu move above the floating bar (z-30) so they
  still take clicks.
- DECISION (Dec 10): Not changed: this branch's Supervisor chat column is narrower than the
  prototype's (664px of text in a 760px column, against 768px) and its chat text is smaller, so
  the fade (768px, as in the prototype) is a little wider than the text it covers. Both were so
  before this round; the brief asked for the avatar's position, size and gradient only.
- DECISION (Dec 10, feat/supervisor-customize): Both changes are finished in the merge commit
  itself, since the conflicts had to be resolved there and the resolution is the change on this
  branch; no extra commit repeats them.
- DECISION (Dec 10, side by side): The visible differences from the prototype's Supervisor chat
  that remain are outside the avatar: the prototype's header has the Chat and Kanban switch
  (bots and Kanban are out of this branch); its chat column is wider with larger text, and its
  replies show "Worked for 0s", both this branch's chat as it was. The character's pose differs by
  the moment each was captured. Position, size and gradient match.
- DECISION (Dec 10 follow-ups): The "scroll bar" on the Supervisor page is the chat's floating
  thumb, not the browser's bar (that one was already hidden there, as on every chat). It is left
  out on that page only; ordinary chats keep theirs, since the brief asked for no new treatment.
- DECISION (Dec 10 follow-ups, feat): The Supervisor's row draws its character at 13px, below the
  16px the prototype kept for the original Supervisor (the prototype draws bots' characters at any
  size). The brief asks for the mark at the other rows' icon size, and the flat avatar would not
  show the saved look.
- DECISION (popup): The four-choice question in the screenshots comes from a temporary test
  fixture added to the scratch checkout for the shots only and never committed: the test provider
  has no question with four choices, and the brief allows no daemon change.
- DECISION (popup): The dialog no longer emphasises the pick on its buttons ("Allow once" is
  always the primary one, as the brief lays them out); the pick is said in the body. Rows and
  Supervisor updates keep their emphasis.
- DECISION (popup): An approval that is a plan or a change of permissions (no quick answers)
  keeps its "Open chat" button at the bottom right, its only way to be answered; "Open chat" is
  also in the "..." menu. A plan approval's title is "Wants your OK to carry on", the existing
  wording, as none of the four phrases fits it.
- DECISION (popup): When chats from more than one workspace wait, the workspace's name stays
  before the chat's name on the line under the title, as on the rows, so two chats of the same
  name can be told apart.
- DECISION (popup): A letter key or Up and Down pressed while focus is on the page itself (after
  the button it was on went with an answered item) still reaches the dialog's rows.
- DECISION (popup hierarchy): The popup's padding is step 5 (its earlier side padding) rather
  than the medium step, so the popup keeps its width of text; every gap inside it is one of the
  steps 1, 2 and 4.
- DECISION (popup hierarchy): "Its text starting on the same left edge as the popup's text" is
  read as the composer's content: its mark sits on the popup's text edge. The field's words can
  not, with the mark before them. To land on a whole step, the composer's border became a ring
  (as the popup's own edge is), which takes no room.
- DECISION (popup hierarchy): The generic sentences are not written by the app; they are what an
  explanation can say about any item (the test model writes exactly these). The popup leaves them
  out by matching those three sentences, and keeps them when they are all there is to say.
  The specs that look for them keep passing for items with nothing else to say; the explanations
  spec now also has a question whose chat said something, which shows that instead.
- DECISION (popup hierarchy): Only the first question's recommended choice is preselected, the
  one the Supervisor's pick is about; a question with a default answer typed in keeps it.
- DECISION (walkthrough): The three-choice question with long labels and its "(Recommended)" are a
  temporary test fixture in the scratch checkout, for the hand check only, never committed (the
  test provider has none, and the brief allows no daemon change). For it, the test model's pick
  was also read whole when a label has brackets.
- DECISION (walkthrough): "Answer" on cards and rows needs columns narrower than before at 1000px
  for the Board to fit, so the columns' least width went from 240px to 160px. With a sidebar
  dragged wider than its default, 1000px can be short of room again, and the Board then scrolls as
  it did below that width before.
- DECISION (walkthrough): "Recommended" is said by the app only where it marks a choice itself;
  cards and rows on a desktop show the choices without that mark, so their labels keep the
  agent's own "(Recommended)", which is then said once there too.
- DECISION (walkthrough): The agent's message in the popup shows whole. A message longer than the
  brief carries (1200 characters) still ends in "…": the rest never reaches the app without a
  daemon change, so that cut is left as it is and the whole message is in the chat.
- DECISION (walkthrough): The daemon's brief gives only a count of changed files, not which. The
  app takes off the files the waiting change would change; a file the turn already changed and
  the waiting change would change again is then left out too. An exact count needs a daemon
  change, left out as the brief asks. The fixture's briefs carry no count, so this was checked by
  unit tests rather than by hand.
- DECISION (walkthrough): The popup's top edge also stays put while its raw details open, not only
  between items, so nothing under the pointer moves; the specs that checked it was centred now
  check it is centred across and inside the window.
- DECISION (workspace / chat): The List's name column is as wide as the widest "Workspace / Chat"
  on the List needs, never narrower than before and at most about a third of the List, so the
  column still lines up down the List. Below 1280 wide, short of room, the workspace is cut at
  its end first and the chat's name wraps to a second line. From 1280 wide up nothing is cut: a
  name longer than the column (checked with a 50-character workspace) wraps, the chat's name
  kept whole on its own line.
- DECISION (workspace / chat): Phone rows use the same "Workspace / Chat" line, so a chat reads
  the same everywhere.
- DECISION (workspace / chat): The popup names the workspace when items from more than one are
  on screen, counting the page behind it and the popup's own items: filtered to one workspace,
  an item from another one stepped to in the popup still names its workspace.
- DECISION (workspace / chat): The Board already named the workspace only when cards from more
  than one are on screen; unchanged.
- DECISION (quiet Ask): The Board card's Ask was already plain words; it now uses the same ghost
  button as the List, so it looks the same at rest and takes the ghost button's fill on hover and
  keyboard focus. On a phone, Ask stays as it was: it already has no edge or fill, and a phone
  has no hover.
- DECISION (quiet Ask): On a List row, Ask sits about 10px further from the last answer than the
  answers are from each other (about 15px in all at rest).
- CHECKS (workspace / chat and quiet Ask, ship/ux-dec-10): format, lint, type-check and unit
  tests pass; the overview and supervisor specs pass but one: "the Supervisor's sidebar row opens
  its page, and its count circle opens the review" fails at its composer placeholder ("Allow the
  safe request" where "Message Supervisor" is expected), the same on 251275ec before these
  changes, so it is left as it is. Screens before beside after, light and dark, in
  screens/workspace-chat-and-ask/.
- MERGE (workspace / chat and quiet Ask, feat/supervisor-customize): Ask keeps this branch's
  saved Supervisor name for its label and tooltip and the Supervisor's own still character for its
  avatar, now in the ghost button; the Needs you dialog keeps reading the saved name itself and
  takes the new on-screen workspace rule. Format, lint, type-check, unit tests and all 32
  overview and supervisor specs pass here, the composer placeholder spec that fails on
  ship/ux-dec-10 included.
