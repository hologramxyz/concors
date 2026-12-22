# Polish round after 0.20.21

## Final report (follow-up)

Branch `polish/after-0-20-21`. The follow-up added four code commits, `227a33b0`, `8057aa73`, `894ecf03` and `d88df1ef`, the last a fix from review. This log is the commit after them. No pull request opened.

| Step                       | Result                                                            |
| -------------------------- | ----------------------------------------------------------------- |
| 0 Branch                   | Done                                                              |
| 1 Bot settings             | Done, desktop panel and phone drawer                              |
| 2 HTML attachment download | Done, desktop and phone web build; a review fix is its own commit |
| 3 Machine usage times      | Done; no test asserted the old format                             |
| 4 Checks                   | Pass; `managed-team.spec.ts` could not run (below)                |
| 5 Push                     | Normal push                                                       |

**For dekid**

1. `managed-team.spec.ts` still skips itself. It needs the control plane and a disposable PostgreSQL. I cloned the control plane into a scratch folder, but starting a local Postgres there was blocked by the session's permission check, so the spec did not run. It reaches the avatar by the same name, "Customize character", so it should still pass.
2. The palette badge on the avatar is drawn from tokens (control-sm size, raised surface, border, floating shadow), as no design-system component is an action badge on an avatar (`IconBadge` is a status dot). Say if it should become a component. It is quiet in light.
3. On the phone the row download uses the existing `mobile-copy-button` class: drawn at desktop size in the line, 44pt to tap.

## Earlier report

Branch `polish/after-0-20-21`, three code commits, the last one `b1dc38f2`; this log is the commit after it. No pull request opened.

| Step                     | Result                                                         |
| ------------------------ | -------------------------------------------------------------- |
| 0 Branch                 | Done                                                           |
| 1 HTML attachments       | Done, desktop browser build and phone web build                |
| 2 What's new             | Done; no phone shots, the phone app does not show this dialog  |
| 3 Account menu and times | Done; no existing test asserted the old format                 |
| 4 Checks                 | Pass; `managed-team.spec.ts` skipped itself, so it did not run |
| 5 Push                   | Normal push                                                    |

**For dekid to decide**

1. An HTML attachment can no longer be downloaded once it opens properly. The Download button was in the dialog that is now skipped. Bringing it back needs a new place for it.
2. `machines/machine-usage.tsx` still writes times with a leading zero ("04:06 PM"). It was not in the brief, so it is unchanged.

## Step 0: branch

15:20. On the right branch, at `dbb2a4355` (origin/main), clean tree.

## Steps 1 to 3

The code for all three was written together from 15:20, then captured together. All three were committed at 15:28, so there are no separate times per step.

### Step 1: HTML attachments open the demo directly

- Files: `agents/attachment-preview.tsx`, `e2e/agent-deliverables.spec.ts`.
- One click opens the demo. `openDemo` is called from the click itself and given the load as a promise, so the browser still allows the new tab.
- While it loads, the button has `aria-busy` and the usual spinner. A second click is ignored.
- A failure opens the existing dialog with only the error. Closing it returns focus to the button.
- A demo that loaded is kept for the next click. A damaged one is loaded again.
- Phone: one tap opens the demo in its own view. Checked in the phone's web build, not on an iPhone or in the native app.
- The Tauri desktop app itself was not run; it uses the same call.
- Screenshots: `01-attachment-before`, `-busy`, `-demo`, `-after`, `-error`, and `01-phone-before`, `-demo`, `-error`, each light and dark. Before and after look the same on purpose: the message does not change, and no dialog is left behind.

### Step 2: What's new

- Files: `whats-new/walkthrough.tsx`, and a new story with a test, `whats-new/walkthrough.stories.tsx`. The browser specs run a production web build, where this dialog never shows.
- Every card's text shares one grid cell, so the tallest sets the height. Measured 229.5px on all three pages, light and dark.
- No Skip on the last page. Back, Done and X stay.
- The dialog takes the first focus, so no ring shows until the keyboard is used. Enter no longer goes to the next page straight after opening; the arrow keys do.
- Known limit: only the text height is reserved. Cards with and without a preview picture in one release would still differ. No card uses a picture today.
- Screenshots: `02-whats-new-first`, `-middle`, `-last`, light and dark; `-keyboard-focus` and `-narrow-window`, light only.

### Step 3: account menu and times

- Files: `components/account-menu.tsx`, `team/state.ts`, `team/usage.tsx`.
- Only the name truncates; "(you)" is always whole. Channel and usage times read "4:06 AM".
- Screenshots: `03-account-menu`, `03-channel-times`, `03-usage-times`, light and dark.

## Step 4: checks

15:28 to 15:30, after a first run of the static checks.

- Format, lint and type-check pass. Lint has two old warnings in `scripts/release-highlights.ts`.
- Unit tests: 441 pass, in the desktop folders around the changes. Run with `--bail=0`, because Vitest rejects `--no-bail`. The daemon's `adapters.test.ts` was not run; nothing there changed.
- Story tests: 36 pass, light and dark.
- Browser specs: 17 pass, 1 skipped, in agent-deliverables, attachment-errors, attachment-download, auth, mobile-app, shortcuts, sidebar-footer, team-bot-profile and managed-team. managed-team needs a control plane checkout and a test database.
- Rust checks not run; no Rust changed.
- A fresh reviewer read the whole diff and every screenshot: no must-fix, no protected file touched, no real names, emails or folders. Phone target sizes were not measured; no phone control was added or resized.
- Its small notes, left as they are: the spinner moves the text after the link slightly while loading; a screen reader hears only the busy state; leaving the chat during a slow load still opens the demo.

## Follow-up

### Step 0: branch

22:05. On `polish/after-0-20-21` at `c85a5d06`, clean tree. Fetched; pull was already up to date.

### Step 1: bot settings

- Files: `team/bot-settings.tsx`, `team/automations.tsx`.
- Both Model notes removed. The owner sees one Edit bot button. The avatar is the button into Customize character (`aria-label` "Customize character"), with the Palette icon as a small badge on its corner and the usual focus ring. A member sees the plain avatar. In the phone drawer the avatar button measures 80 by 85.
- Footer: "Replies use your credits. Notes are shared with the team." or, solo, "Replies use your credits. Notes are private." Automations: "Runs use your credits and need $0.25 available. They can’t access your machine."
- The automations list no longer names the bot, so its unused `name` prop went too.
- No test or spec asserted the old strings. The specs find the avatar by its name, as they found the old button. `mobile/settings-drawer.tsx` has none of the strings.
- Screenshots: `04-bot-general-owner`, `-member`, `04-bot-automations-empty`, and `04-phone-` versions of each, light and dark; `04-bot-general-owner-avatar-focus-light`.

### Step 2: HTML attachments keep a download

- Files: `agents/attachment-preview.tsx`, `e2e/agent-deliverables.spec.ts`.
- The same ghost icon button and Download icon the dialog used, after the link, `aria-label` "Download demo.html", always shown. It loads and saves the file; it never opens the demo. On a phone it is 44 by 44. A failed download opens the existing dialog with its error.
- Other attachments are unchanged. The spec now checks the download's name and contents, and that no dialog or demo opens.
- Review fix, its own commit: a download error no longer shows an older demo error, and a download does not keep the file, so a damaged demo still loads fresh on its next click.
- Screenshots: `05-attachment-row`, `05-attachment-row-saved`, `05-phone-attachment-row`, light and dark. The fixture's "·" between the links is replaced in the capture only.

### Step 3: machine usage times

- File: `machines/machine-usage.tsx`. Reads "Updated 4:06 PM". No test asserted the format.
- Screenshots: `06-machine-usage`, light and dark.

### Step 4: checks

- Format and type-check pass. Lint: no errors, the two old warnings in `scripts/release-highlights.ts`.
- Unit tests related to the changed files: 7 pass (`vitest related`, `--bail=0`).
- Browser specs: agent-deliverables, attachment-errors, attachment-download, team-automations, team-bot-profile and machine-usage pass. The phone's `e2e-managed/bot-settings.spec.ts` passes. managed-team skipped, as above.
- Reviewer: rules followed, no protected file touched, no "·", no real names, emails or folders. One must-fix, fixed (above). Nits left: the avatar has no hover scale as the chat header's has; `useSave`'s lazy option carries layout and error handling as well.

## Customize badge

The palette badge on the owner's bot avatar was hard to see: it was white on the white card with the subtle border, and the icon used the secondary text colour. Now it uses the raised surface, the default 1px border, the primary text colour and the small icon size, at 20px (`size-ds-5`), on the avatar's bottom-right edge. The whole avatar is still the button (80x85 on the phone), with the existing focus ring and nothing shown only on hover.

- Built in place from tokens. It could become a shared component (an action badge on an avatar) if a second place needs one.
- Menus and popovers use `ds-glass`, which is only for floating layers, so the badge uses `bg-surface-raised`, the plain raised surface.
- Screenshots replaced: `04-bot-general-owner-{light,dark}`, `04-bot-general-owner-avatar-focus-light`, `04-phone-bot-general-owner-{light,dark}`.
- Checks: format and type-check pass. Lint has no errors, only the two old warnings. The bot settings unit tests pass (7), and so does the phone's `e2e-managed/bot-settings.spec.ts`.
