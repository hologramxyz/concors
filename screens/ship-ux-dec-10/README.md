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

## DECISIONS

- DECISION: The popup's reply box sends at once when the Supervisor is idle. While it is busy, the
  words go into its composer with the chat mentioned (the existing "Ask Supervisor" path) and the
  Supervisor opens, so nothing is queued behind a turn without the person seeing it.
- DECISION: The dialog's own "Ask Supervisor" button and its "quote the selected words" went; the
  reply box replaces them. Rows and cards keep their "Ask Supervisor" button, which still fills
  the Supervisor's composer.
