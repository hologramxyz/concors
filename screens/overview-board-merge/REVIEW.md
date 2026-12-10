# Reviewing feat/overview-board

For the engineer reviewing this branch. It is draft PR #298 (prototype-overview-first) with main
merged in, prototype leftovers taken out and six must-fix items done. The step-by-step log, with
every conflict and decision, is [README.md](README.md).

## What the branch adds

1. Overview is the app's first screen and first sidebar item: every chat grouped as Needs you,
   Working, Ready for review and Done, as a List or a Board, with a workspace filter.
2. Each row or card says, in one plain sentence, what the chat needs or is doing, and a Needs you
   item carries its answers (Allow once, Decline, a question's choices, Try again, Review queue).
3. A Needs you item opens a review (inline under a List row, a dialog from the Board) with a
   written explanation, the Supervisor's pick, and the raw request behind "Show command",
   "Show changes" or "Show details".
4. The Supervisor is one floating quick chat over Overview (a sheet on the phone). It posts a
   status message when opened, answers in plain words with chat cards, folds its update rows, and
   offers one suggested reply (Tab fills it); "Allow the N safe requests" answers only the
   approvals its rules call safe.
5. New chats get a short generated title from their first message.

## Changes outside apps/desktop/src

### Protocol (packages/protocol)

| File                       | What changed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Why                                                                                         |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| src/supervisor.ts          | New Supervisor operations: `opened`, `allow-all`, `decline-item`, `suggest`, `retry`; status message schemas (`SupervisorStatusSchema`, items, `allowAllItems`, `supervisorStatusGroups`); `pick`, `risk`, `why` on an explanation result; `files` on a brief; capabilities `supervisor-status-v1`, `supervisor-quick-v2`. Still present from the prototype: `create-bot`, `update-bot`, `delete-bot`, `open` with `botId`, hand-off schemas, `watches`/`latest`/`owners`/`handoffs` on results, `supervisor-bots-v1` (see "Not yet removed" below). | The Supervisor's status message, Allow all, suggestion, Try again and the Overview's picks. |
| src/workspace.ts           | Optional `bots` on the workspace snapshot, `supervisorProjects`, `isSupervisorProject`, bot shapes.                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Prototype multi-bot data; the app reads only the one Supervisor.                            |
| src/quick-choices.ts (new) | The allow and decline choices of an approval, shared by app and daemon.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Allow all and the row answers must pick the same choice the chat's own buttons would.       |
| src/agents.ts              | Optional `description` on a tool item's presentation (what the agent says a command is for).                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Plain wording of a request ("Wants to run the test suite").                                 |
| src/index.ts               | Exports quick-choices.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |                                                                                             |

### Daemon (packages/daemon)

| File                                                  | What changed                                                                                                                                                                                                                                                                                                                                                       | Why                                                                                                           |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| src/supervisor/manager.ts                             | Status message on open or when asked ("what's going on?"), Allow all, Decline one item, suggestions, Try again, short chat titles, the "Current Overview" sent with each Supervisor message, the rules-plus-model pick for each waiting request, a one-time move of the Supervisor to a fresh conversation. Also still carries the prototype's bots and hand-offs. | All of the Supervisor features above.                                                                         |
| src/supervisor/risk.ts (new)                          | Fixed rules for safe or risky: tests, linters, type-checks and builds in the workspace, reads and in-workspace edits are safe; deletes, anything outside the workspace, network and installs, git merge/push/reset/branch deletion, credentials and permission changes, and anything unreadable are risky. "When in doubt, risky."                                 | Allow all only ever answers what these rules call safe; the model's pick can never turn a risky request safe. |
| src/supervisor/explain.ts                             | Main's explanations, plus a PICK and RISK line asked of the same small model for approvals and questions (`pickRules`, `pickLines`), a one-shot `ask()` for suggestions and titles (sharing the two-at-a-time limit), `EXPLANATION_VERSION` 9.                                                                                                                     | The pick and the safe/risky judgement shown on cards and used by Allow all.                                   |
| src/supervisor/answer.ts, status.ts, suggest.ts (new) | Plain-language answer text built from the daemon's own facts, the status items and the Current Overview text, the suggestion prompt and parser.                                                                                                                                                                                                                    | Status messages and suggestions.                                                                              |
| src/supervisor/tools.ts                               | Supervisor instructions (see next section); a refusal of file writes into a workspace from the Supervisor's own conversation.                                                                                                                                                                                                                                      |                                                                                                               |
| src/supervisor/watch.ts                               | Answered notices keep the request they answered; per-chat notice keys; bot-era routing.                                                                                                                                                                                                                                                                            | Answered rows and folds in the Supervisor chat.                                                               |
| src/agents/title.ts (new), agents/manager.ts          | Short chat titles (prompt, parser, fallback); `retitle`; `freshConversation`; the Current Overview appended to the Supervisor's tools block each turn; `isSupervisorProject` for bots.                                                                                                                                                                             | Titles on rows and cards; the Supervisor reads the current state.                                             |
| src/agents/providers/claude.ts, providers/index.ts    | `refuse`: a PreToolUse hook that denies a tool call in any permission mode, even bypass; `turnContext`.                                                                                                                                                                                                                                                            | The workspace-write refusal above. Codex has no equivalent hook, so the refusal is Claude Code only.          |
| src/agents/providers/tool-items.ts, codex/items.ts    | Carry the agent's own `description` of a command.                                                                                                                                                                                                                                                                                                                  | Plain request wording.                                                                                        |
| src/workspace/store.ts                                | Bots kept in the snapshot (create, update, delete, keep shapes).                                                                                                                                                                                                                                                                                                   | Prototype; see below.                                                                                         |
| src/ws/protocol-endpoint.ts                           | Routes the new Supervisor operations; runs the fresh-conversation move once at start.                                                                                                                                                                                                                                                                              |                                                                                                               |
| src/state.ts                                          | Advertises the new capabilities.                                                                                                                                                                                                                                                                                                                                   |                                                                                                               |
| src/agents/testing/provider.ts                        | Fixture turns for the specs.                                                                                                                                                                                                                                                                                                                                       | Tests only.                                                                                                   |

## What changes what a model is told or allowed to do

- Supervisor instructions now say it "plans and coordinates" (main: "can do ordinary agent work"),
  that workspace work happens in a chat it starts there, never in its own conversation, a reply
  style (short, plain, no paths or code unless asked), and, for the one Supervisor, that the
  Current Overview sent with each message is its only source of truth and that it cannot allow,
  decline or answer requests itself. Main's thinking effort and Codex approval-mode text is kept.
- Every Supervisor turn gets the Current Overview (what waits, each item's plain sentence, safe or
  risky and the pick) inside its tools block. It is not saved in the conversation.
- The Supervisor's own conversation is refused file writes (Write, Edit, MultiEdit, NotebookEdit)
  into an open workspace's folder, in every permission mode; it is told to start a chat there.
  Claude Code only.
- The small explanation model is now also asked for a PICK and a RISK line, with the risky list
  spelled out. The daemon's fixed rules decide safe or risky; the model's answer can only make an
  item riskier or supply the pick; with no model answer (none configured, failed or late), every
  request is risky and has no pick. Allow all answers only items listed under "needs you", picked
  "allow" and safe by the rules, as listed when the status message was posted, never anything
  that arrived later.
- The same small model writes chat titles (2 to 5 words) from each new chat's first message. That
  is one more small-model call per new chat, on the chat's own provider.
- Explanations saved before this branch (main's version 2, the prototype's 8) are written again.

## Stored data and messages between app and daemon

- Workspace snapshot: optional `bots`. An older app's schema drops unknown keys, so it still loads.
  A machine that never made a bot has none.
- Supervisor records: `title:<session>`, `migration:fresh-conversation`, `migration:handoff-dedupe`,
  hand-off records, status-message bookkeeping, explanation records with `pick`/`risk`/`why`.
  Older daemons ignore them.
- Chat names: new chats are renamed once to their generated title (only while still called by
  their first words).
- One-time move: on first start, if the Supervisor's conversation has messages and nothing is
  running or waiting, the daemon moves it to a fresh conversation (the old one stays in Resume a
  chat). This affects every existing user with a Supervisor history. See DECISION in README.md.
- New operations are gated by capabilities (`supervisor-status-v1`, `supervisor-quick-v2`,
  `supervisor-explain-v1`): the app only calls them on a daemon that lists them, so a newer app on
  an older daemon gets no status message or suggestion but otherwise works. An older app on this
  daemon never calls them; extra result fields are dropped by its schema.
- Removed in this branch: the optional `source` on a respond operation (prototype logging). No
  released client sends it.

## Not yet removed (prototype multi-bot code)

Bots and hand-offs still exist in the protocol, the store and the daemon's Supervisor manager and
tools, with their tests and an e2e fixture route. The app shows one Supervisor and never creates a
bot, but the daemon still answers `create-bot` and friends. Removing it touches stored data and
several hundred lines of daemon code, so it is listed for its own change; see README.md.

## The must-fix items (app only; no daemon or protocol change)

Six items on top of the merge, all in apps/desktop/src/supervisor: the List always shows its four
groups; rows and cards read title, a plain sentence (live words while a chat works, from the step
events every client already gets), files changed, then answers, and wrap rather than cut; a
question with a few short choices is answered from its row, other requests open their review or
their chat, and raw commands and changes sit behind "Show command" / "Show changes"; "Ask
Supervisor" shows its words on wide Lists; Board cards have a quiet edge and a focus ring.

## Tested

- format, lint (0 errors), type-check, and every package's unit tests pass.
- Browser specs: supervisor, overview, status, mentions, bots, chat and workspace (80), mobile
  direct (39) and mobile e2e (80) pass. `cargo fmt --check` and `cargo clippy -D warnings` pass.
- A trial merge into origin/main (fae6f010) has no conflicts.
- A hand check of the merged build against the test daemons: a chat turn, Overview List and Board,
  an approval answered from the Overview, the Supervisor asked something, a reload. All worked.
- Not tested: real Claude Code or Codex models (the specs use fixture providers), the iOS and
  Android apps on devices, Windows and Linux, the Board at widths between 768px and about 1000px
  by screenshot, and a List row whose words wrap by e2e (unit-tested wording only).

## Step 2 (to the target) and ship/ux-dec-10: read before merging

Ten app-only items on feat/overview-board (023adef4 to 980d2052), then ship/ux-dec-10, which adds
origin/feat/native-open-folder-clean (it already holds origin/polish/steady-controls). The full log
is screens/ship-ux-dec-10/README.md. No daemon or protocol change in Step 2.

- **The Supervisor is now a page, not a floating popup, on a desktop.** A new "supervisor" view
  in `navigation.ts`, a sidebar row under Overview with a "Needs you N" label, and the page
  inside `OverviewPage`. The page stays mounted (hidden) while Overview shows, as the popup did:
  remounting it reloads its chat from history, and then some answered-request rows come back in
  the daemon's raw wording rather than one line. That difference predates this step and is worth
  its own look. The phone keeps its round button and sheet.
- **The spec helper changed meaning.** `e2e/signed-in.ts` used to open the popup on landing; it
  now clicks the sidebar's Supervisor row after load unless a spec stores "closed". Specs that
  need Overview store "closed" first.
- **One Needs you dialog for List and Board.** The List no longer expands a row in place;
  `OverviewReview`'s `inline` mode now serves only the Supervisor's update rows. The dialog's reply
  box sends a message to the Supervisor directly (`session.send`) when it is idle; while it is
  busy, it fills the composer as "Ask Supervisor" does. That is a new way a message reaches the
  Supervisor without the composer.
- **A new dependency: `@concors/supervisor-character` 0.1.0**, vendored as a tgz under
  `apps/desktop/vendor/` (as on origin/prototype-bot-customize), bringing three 0.187.0 and
  friends (sizes in the log). It loads lazily: nothing from it runs until someone chooses a
  character. The chosen name and look are kept per device in localStorage
  (`concors.supervisor-identity`), not in the daemon: they do not reach other machines or the
  phone. "Look only": nothing in it reaches a prompt, permission or model.
- **The Supervisor's name is now a display setting.** "Ask <name>", "Message <name>", "<name>
  needs your input", the sidebar row and its page all follow it; specs pass with the default
  "Supervisor".
- **Wording changes the specs pin:** a question with several parts says "and N more question(s)";
  "Wants to run a command" becomes "Wants to <purpose>" when the written explanation opens by
  saying what it is for; cards show a shared name's workspace after it, with no "Workspace / ".
- **Known flaky specs:** supervisor.spec's dictation-shortcut test and sidebar-nav's schedules
  test fail sometimes in long runs and pass alone; supervisor-status's "empty Supervisor's
  welcome" failed every time when the page header's label was 12px instead of 11px. The label
  stays 11px, but the start screen's centring seems sensitive to the header's height and deserves
  a look.
- **Merge of feat/native-open-folder-clean:** three conflicts, settled by the rules: App.tsx
  imports (both: this branch's Overview page, the Open folder side's LoaderCircle), agents/chat.tsx
  (the Supervisor's answer wrapper kept, with the Activity row's new `interrupted` and the fork
  dependencies), mobile/shell.tsx imports (both). It adds `@tauri-apps/plugin-dialog` 2.7.3 and
  Rust changes for the system folder picker (cargo fmt and clippy pass).
- **Trial merge into origin/main (09790982, not pushed):** no conflicts; type-check, lint and the
  desktop and daemon unit tests pass on it. main's two newer commits touch the composer and the
  daemon's Claude provider, which this branch also changed: worth a second look at those files.

## feat/supervisor-customize: read before merging

The prototype's customization for the single Supervisor, on its own branch from ship/ux-dec-10.
Full log, side-by-side pictures and decisions: `screens/supervisor-customize/README.md`.

### Every change outside apps/desktop/src

- `packages/protocol/src/workspace.ts`: `BotAppearanceSchema` (the prototype's, unchanged),
  `SupervisorNameSchema`, and two optional fields on `WorkspaceSnapshotSchema`:
  `supervisorAppearance` and `supervisorName`, each `.optional().catch(undefined)`, so a value a
  client cannot read is dropped rather than failing the workspace.
- `packages/protocol/src/supervisor.ts`: `SUPERVISOR_LOOK_CAPABILITY = "supervisor-look-v1"` and
  the `update-supervisor` operation (`appearance`, and an optional `name`).
- `packages/protocol/src/supervisor-look.test.ts`: new.
- `packages/daemon/src/workspace/store.ts`: `updateSupervisorLook(appearance, name?)`, which
  writes both fields into the workspace snapshot row and bumps its revision.
- `packages/daemon/src/supervisor/manager.ts`: handles `update-supervisor`.
- `packages/daemon/src/state.ts`: advertises `supervisor-look-v1`.
- `packages/daemon/src/server.test.ts`, `packages/daemon/src/workspace/store.test.ts`: the
  capability list and two store tests.
- `apps/desktop/package.json`, `pnpm-lock.yaml`, `apps/desktop/vendor/concors-supervisor-character-0.1.0.tgz`:
  the character package.
- `playwright.character-states.config.ts`, `e2e/character-states.gpu.ts`,
  `e2e/harness/character-states.tsx`, `e2e/harness/task-adapter.ts`: the GPU-only spec setup,
  opt-in (`pnpm exec playwright test --config playwright.character-states.config.ts`); the default
  config does not pick it up.
- `e2e/supervisor-customize.spec.ts`, `e2e/supervisor-customize-phone.spec.ts`,
  `e2e/harness/supervisor-dialog-phone.tsx`, `e2e/support/supervisor-fixture.ts`
  (`setSupervisorLook`, `sendToChat`).

### The new dependency

`@concors/supervisor-character` 0.1.0, vendored from the prototype branch as a tarball
(`file:vendor/...`, 288,153 bytes packed, 1.1 MB installed). It brings `three` 0.187.0 (23 MB
installed) and `@types/three` 0.187.0; it needs React 18 or 19 as a peer. No other package. In the
web build the package and three.js are a lazy chunk (661 KB, 180 KB gzipped) loaded the first time
a character is drawn or the dialog opens; the first-load bundle grows by about 5 KB. The package
draws every character through one WebGL context per page.

### The stored-data change

The daemon's workspace snapshot (the `workspace` row of its SQLite store) gains two optional
fields, written only when the person saves in the dialog: `supervisorAppearance` (the
character package's appearance JSON: `schemaVersion`, `body`, `palette`, `material`, `face`,
`accessories`) and `supervisorName` (1 to 60 characters). No migration: a workspace without them
reads as before, and an unreadable value is dropped on read.

Older apps and daemons: an app that predates the fields ignores them (the snapshot schema is not
strict), and keeps calling the Supervisor "Supervisor". An app offers Customize only when the
daemon advertises `supervisor-look-v1`; against an older daemon there is no menu item and no
avatar button, and the app draws the default look and name. `supervisorName` and the `name` on
`update-supervisor` are additions to the prototype's pieces, for the brief's Name field (the
prototype's Supervisor could not be renamed).
