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

## DECISIONS

- DECISION: The popup's reply box sends at once when the Supervisor is idle. While it is busy, the
  words go into its composer with the chat mentioned (the existing "Ask Supervisor" path) and the
  Supervisor opens, so nothing is queued behind a turn without the person seeing it.
- DECISION: The dialog's own "Ask Supervisor" button and its "quote the selected words" went; the
  reply box replaces them. Rows and cards keep their "Ask Supervisor" button, which still fills
  the Supervisor's composer.
- DECISION: "N files changed" on a Working card shows only once the daemon's brief for the turn
  has a count; the app does not count files itself (that would need a daemon change).
- DECISION: Below a 720px List the workspace shows under the chat's name rather than in its own
  column; a separate column does not fit beside two answers and asking at that width.
- DECISION: The supervisor.spec "Escape stops the Supervisor's running turn and the dictation
  shortcut" test fails when run after the other Supervisor specs and passes alone, on A2 and A3
  alike. It does not touch Overview; logged, not fixed.
- DECISION: A Done card shows no failed mark and no sentence, as the target asks ("name,
  workspace, day"). A failure still waiting on the person is in Needs you.
