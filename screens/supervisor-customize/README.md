# Supervisor customization, ported from the prototype (feat/supervisor-customize)

Source of truth: `origin/prototype-bot-customize` at e2204033. Branch made from ship/ux-dec-10
after the fix round. Supervisor only: no Bots section, no other bots, no roles, no bot rows or
pages, no reply groups. The dormant multi-bot daemon code is left as it was.

## What was ported

- **The customize dialog** (`bot-dialog.tsx` and its pieces: `bot-character-preview.tsx`,
  `bot-character-glyph.tsx`, `bot-palette.ts`, `bot-look.ts`, `reduced-motion.ts`), Supervisor
  only. The live character on the left, the Name field under it, then Save; Body, Color, Material
  and Face on the right with the same tiles, order and sizes (12, 12, 3 and 9 options; 58 x 56
  tiles); the pending state while a new body builds; the phone sheet layout. Title "Customize
  Supervisor"; the main button is "Save", enabled only after a change to the name or the look.
- **The prototype's two component sizes** the dialog uses: Button `xl` and Input `xl`, with the
  phone's 44pt floor for the large field (`mobile.css`).
- **Saving as the prototype does it**: `supervisorAppearance` on the workspace record, the
  `update-supervisor` request and the `supervisor-look-v1` capability, plus the store and request
  handler in the daemon.
- **The character's animation**: `bot-turn-state.ts` (the prototype's state mapping and turn
  phases) and the page's character acting the Supervisor's own turn through
  `SupervisorTurnContext`, which the Supervisor's chat reports to.
- **The static and live marks** (`bot-character-mark.tsx`, Supervisor only): the sidebar row's
  still character at 36px, asking on every card and row at 16px, the live character at the top
  centre of the page at 78px.
- **The fallbacks**: the flat Supervisor mark where WebGL2 is missing, under 16px and while the
  character loads; nothing moves under Reduce Motion (the idle character is paused; acting states
  hold their pose); the GPU-only spec setup (`playwright.character-states.config.ts`,
  `e2e/character-states.gpu.ts`, `e2e/harness/character-states.tsx`,
  `e2e/harness/task-adapter.ts`).
- **Specs**: `e2e/supervisor-customize.spec.ts` (the dialog, the name everywhere, the marks, the
  turn's states), `e2e/supervisor-customize-phone.spec.ts` with `e2e/harness/supervisor-dialog-phone.tsx`
  (the phone sheet), unit tests for the look, the turn states, the protocol and the store.

## Side by side (Part 3)

`side-by-side-light.png` and `side-by-side-dark.png`: the prototype's Supervisor dialog at the
left, the port at the right, both rendered alone at 1360 x 850 from each branch's own code.
`prototype-dialog-*.png` and `port-dialog-*.png` are the full frames.

Measured in both (light and dark alike): the board 404 x 516 at the same place, the preview 200 x
200, the right column 404 x 516, the title's box, the four groups at the same places and sizes
(Body 371 x 140, Color 371 x 45, Material 371 x 91, Face 371 x 140), the first tile 58 x 56,
Save 280 x 40 at the same place. A pixel comparison of the right column differs only in the
title's words.

Visible differences, each on purpose:

- The title reads "Customize Supervisor" where the prototype's reads "Supervisor": the brief sets
  the title.
- The Name field sits under the character, 280 x 40, above Save: the prototype's Supervisor
  dialog has no Name field (it "cannot be renamed"); the brief asks for one. With it, the
  character sits 27px higher, centred in the room left above the field, as the prototype's bot
  dialog places it.
- The character's pose differs between the two shots: it is alive (idle blinks and glances), so
  the two frames catch different moments.

## Frame sequence (Part 3)

`frames/` and `turn-frames-light.png`, `turn-frames-dark.png`: the page's character through one
Supervisor turn, from the customize spec's turn test (the fixture's turn with a reasoning step, a
read and a search shown in place of its command, as the prototype's spec does): idle, attentive,
thinking, reading, searching, working, needs input (waiting for approval), success, idle; then
error from a failed turn.

## The GPU-only spec

`pnpm exec playwright test --config playwright.character-states.config.ts`, in full Chromium:
9 passed, 4 failed (7.4 minutes). The prototype's own spec on its own branch (its sixteen-bot
tests left out) gives the same result, the same 4 failing and the same 9 passing:

- "every state draws, reports itself, differs from idle and keeps moving"
- "changing the look mid-state does not restart it" (Success lands later than 100ms after a body
  change)
- "a one-shot played again reports itself again" (a second Success reads idle, a second
  Surprised or Recovering reads working)
- "with reduced motion each state holds one still pose and one-shots still land"

These are the character package's own behaviour (0.1.0, unchanged here), not the port's. The app
does not rely on the package's own state attribute: the page's character keeps what it was asked
to act in `data-character-state`, as the prototype does for the same reason.

## Checks (feat/supervisor-customize)

- Format, lint (0 errors), type-check: pass. One committed test file needed formatting; it has a
  commit of its own, as commits are not rewritten.
- Unit tests: desktop 1196, daemon 894, protocol 82, mobile 251, client-core 93, daemon-client
  56, api-client 76, all pass. cargo fmt and clippy pass.
- Desktop specs (customize, customize phone, overview, status, bots, mentions, supervisor,
  sidebar): 61 of 61 on the last run. Two earlier runs found failures, fixed in their own commits:
  three older specs looked for the flat avatar on the page and for the row's words (now its
  label), and the customize turn test needed a settled Supervisor conversation of its own (an
  earlier spec can leave it waiting on approval, and `/clear` starts a new session).
- Mobile direct 39 of 39, mobile e2e 80 of 80.
- GPU-only spec: as above, the same 9 and 4 as the prototype's own.
- Trial merge into origin/main (e5f6d20a) in a scratch checkout, not pushed: no conflicts;
  type-check, lint (0 errors) and every package's unit tests pass on it.
- In-app screenshots of the port, light and dark: `app/` (the sidebar row at 0, 1 and 3 waiting
  and with a long name, the List and Board with asking, the Supervisor page).

## Noticed, not changed

- On the Supervisor page, chat text scrolls up to the header with a hard edge. Step 2's D1 had
  added a fade under the header; it went out with the F5 revert. The same on ship/ux-dec-10.

## Decisions

- DECISION: The Name field and a saved name. The prototype's Supervisor dialog has no Name field
  and its save request takes no name ("It has no name to change"). The brief asks for the Name
  field and for the saved name everywhere, so the port saves it the prototype's way, beside the
  look: an optional `supervisorName` on the workspace record and an optional `name` on
  `update-supervisor`, under the same `supervisor-look-v1` capability. No other daemon or
  protocol piece was added. Without a saved name the app says "Supervisor".
- DECISION: No name picks. The prototype shows none when editing the Supervisor (only the bot
  role words, for bots), so the picks are left out.
- DECISION: The page's live character is 78px, not the prototype's 40px: the fix round (F3) made
  the page's avatar twice its size just before this port, and the brief sets no size for the
  live character. The static marks use the prototype's sizes (36px sidebar row, 16px on cards and
  rows).
- DECISION: The popup and chat cards show the Supervisor only by name on this branch ("Message
  <name>" and "Send to <name>" in the popup's reply box; the asker on a question the Supervisor's
  own chat raises). They had no Supervisor mark to swap for the character, so none was added; the
  name is there.
- DECISION: The phone keeps its flat Supervisor marks (its sheet's header and floating button) and
  shows the saved name. The phone has no way into the dialog, as in the prototype; its sheet is
  checked on a test page as the prototype does.
- DECISION: "Loaded only when needed". The prototype imports the package at startup. The port
  loads it through `React.lazy` (`supervisor-look.tsx` and `character-views.tsx`) the first time
  a character is drawn or the dialog opens, and never where WebGL2 is missing. The web build's
  first-load bundle grows by about 5 KB; the package and three.js are a separate 661 KB chunk
  (180 KB gzipped).
- DECISION: The app learns the saved name and look from a small store the app shell publishes the
  workspace's to (`usePublishSupervisorIdentity`), rather than a context provider around the
  whole app, which would have re-indented about 2,000 lines of App.tsx and the phone shell.
- DECISION: The sidebar row is one click target behind the character, the name and the "Needs you
  N" label, as Overview's cards are, so the 36px character can sit centred on the row with the
  name and the label stacked beside it. The label still sits under the name, at its left edge.
- DECISION: The GPU-only spec keeps the prototype's 12 looks (the Supervisor can be given any of
  them) and drops its bot-only checks (sixteen bots at once) and the bot page's header size; its
  sizes are this branch's (36px row, 16px asking, 78px page). Its harness labels the character
  "Supervisor". Its captions join with commas, not "·".
- DECISION: The prototype's components that its dialog needs (`Button` and `Input` size `xl`)
  came with it. They are the prototype's own design-system additions, not new styles made here.
