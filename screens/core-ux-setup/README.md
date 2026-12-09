# Core UX round: setup notes

Verification pass on `origin/main` at `fae6f010` (desktop 0.20.13, daemon 0.20.12), 2026-12-08.
Nothing here is a fix; each item was reproduced, measured and screenshotted.

**How it was run.** Items 1–4, 10, 11, 13 and 14 ran in the web build against the repo's e2e fixture
daemons (`e2e/support/daemon.ts`, the same setup as `playwright.config.ts`), driven by Playwright
scripts kept outside the repo. A cloud machine was simulated by holding back the daemon's
messages. Item 9 used the installed `Concors.app` 0.20.12 binary; its native side differs from
main only in version numbers. It was launched with its own `CONCORS_DATA_DIR`, so it was signed
out and separate from the running copy. Screenshots are light and dark where the page has both;
the launch frames are dark only, because this Mac is set to dark.

`conflict-files.txt` lists the files that `origin/prototype-bot-workflow` and
`origin/prototype-overview-first` change compared with `origin/main` (159 each).

## 1. Pane resize: reproduced

The test split a chat tab into two agent panes, dragged the divider from 50% to 27% and released.

| Daemon answers in | Divider                                     | Both composers disabled |
| ----------------- | ------------------------------------------- | ----------------------- |
| ~10 ms (local)    | stays                                       | 15 ms                   |
| 400 ms            | stays                                       | 440 ms                  |
| 1.5 s             | stays                                       | 1.54 s                  |
| 3.5 s             | **back to 50% at 3.01 s, to 27% at 3.53 s** | 3.53 s                  |

- **Snap back:** `Split` in `apps/desktop/src/workspace/pane-layout.tsx` clears `committed` after a
  fixed 3 s. That fallback is meant for rejected resizes, but it also fires while the resize is
  still on its way. The split then shows the old `node.ratio` until the answer lands.
- **Composer disabled:** `execute()` in `App.tsx` sets the app-wide `pending` flag for every
  workspace command except `selection.set`. That makes `canEdit` false (`App.tsx:292`), so
  `writable` is false (`agents/chat.tsx:703`) and the textarea is `disabled`
  (`agents/composer.tsx:1556`).
- **Fix:** UI only. Settle `committed` on the command's own result instead of the timer. Keep
  layout commands from blocking the composer.

Screenshots: `01-pane-resize-after-release-light`, `01-pane-resize-snapped-back-light` (50/50 with
both composers greyed out), `01-pane-resize-settled-*`.

## 2. Activity row: reproduced

- **While a turn runs:** a folded `Activity ›` with no spinner, step count or elapsed time. The
  progress shows in the status line above the composer instead (`Running rg --files 1s`).
- **After it ends:** `Worked for 7s`. Short turns read `Worked for 0s`.
- **Failed step:** `Worked for 0s · 1 command failed`, in red.
- **Cause:** `TurnActivityGroup` in `agents/turn-activity.tsx` shows `duration ? "Worked for …" :
"Activity"`. The duration (`footers.durations`, `chat.tsx`) exists only once the turn has ended.
- **Fix:** UI only.

Screenshots: `02-activity-running(-open)-*`, `02-activity-ended-*`, `02-activity-failed(-open)-*`.

## 3. Loading states, tool names, tab clicks

- **Tool names: not reproduced with the fixture.** MCP and Claude Code tools are shown as words:
  `Tool search`, `Listed workspaces`, `Checked delivery status`. That holds in the timeline and in
  the live status line (`agents/tool-label.ts` `toolDisplayName`, `agents/turn-status.ts`
  `currentToolLabel`). A title in neither the `mcp__server__tool` nor the `server · tool` shape
  would still show raw. That needs a real provider to check.
- **Blank or frozen moments: none.** The reply starts within 70 ms of Send. The composer is
  disabled for about 30 ms after Send.
- **Other things seen:**
  - In a turn with a sub-agent, the sub-agent card shows twice (inline and pinned).
  - A command row repeats its command: `Running echo fixture` heading, then `echo fixture` in the
    body.
  - See `03-rich-turn-running-*`.
- **Tab clicks: not reproduced.** In 12 clicks across a terminal tab and two chat tabs, the pane
  showed in 13–25 ms. That held with a 400 ms daemon delay too, because `selection.set` skips
  `pending`. This was not measured in the native WKWebView.

Screenshots: `03-tool-names-*`, `03-rich-turn-running-*`, `03-tabs-light`, `03-tabs-delay-light`.

## 4. New session or provider switch: reproduced, and PR #315 is not in main

- **With the fixture's instant agent:** New chat takes typing in 64 ms; a provider switch in 32 ms.
- **With an agent that takes 3 s to start** (the daemon's first message with a thread was held
  back): the composer appears at 150 ms but stays disabled until 3.7 s.
- **Cause:** `agents/composer.tsx:1556`, `disabled={… || !agent.threadId}`.
- **PR #315** ("Let the composer take typing while a new chat's agent starts") is **open**, and none
  of its 5 commits are in `origin/main`. Its fix is UI only, in `composer.tsx`.

Screenshots: `04-new-chat-starting-*` (composer greyed out while the agent starts),
`04-provider-switched-light`.

## 9. Blank window on launch: partly reproduced

There were 5 launches. Launch 1 was cold; launches 2–5 followed with 4 s between them.

| Launch | Window appears | Grey blank frame | Splash      | UI shown |
| ------ | -------------- | ---------------- | ----------- | -------- |
| 1      | 0.80 s         | 0.80–0.95 s      | 1.03–2.18 s | 2.27 s   |
| 2      | 0.22 s         | first frame only | 0.30–0.80 s | 0.89 s   |
| 3      | 0.23 s         | first frame only | 0.32–0.74 s | 0.82 s   |
| 4      | 0.23 s         | first frame only | 0.31–0.75 s | 0.82 s   |
| 5      | 0.22 s         | first frame only | 0.32–0.72 s | 0.80 s   |

- **What happens:** every launch starts with a plain grey (#4a4a4a) window, about 150 ms on the
  cold launch and under 80 ms after. Then comes the dark splash. The window never stayed blank
  for long.
- **Cause:** `src-tauri/tauri.macos.conf.json` sets `transparent: true` with the `sidebar` window
  effect, and the window is shown before WKWebView paints. `startup-appearance.js` cannot colour
  anything until then.
- **Fix:** native window config, not a daemon or protocol change. Create the window hidden and
  show it after the first paint, or give it a background colour.

Screenshots: `09-launch-cold-1-grey-frame-dark`, `09-launch-cold-1-splash-dark`,
`09-launch-cold-1-ready-dark`, `09-launch-warm-2-grey-frame-dark`.

## 10 and 11. Open folder dialog: reproduced

### 10. Folder permission pending

While macOS asks for folder access, the daemon's `opendir` waits. This was simulated by holding
back the browse answer.

- **While waiting:** the list says `Loading folders…`, but the `Open …` line still names the
  previous folder.
- **After 10 s:** `Request timed out; check project setup history before retrying`. That is the
  generic `requestProject` timeout in `packages/daemon-client/src/connection.ts`, and its wording
  is about project setup, not browsing.

### 10. Permission denied (EACCES)

- **The error:** `This machine's user cannot access or create "…/Locked". Use the default ~/repos
folder or choose a location you can write to.` The daemon writes this in
  `projectDirectoryError` (`packages/daemon/src/projects/directories.ts`), which
  `ProjectManager.browse()` reuses. The copy is written for creating a project.
- **The `Open …` line:** it again keeps the previous folder.

### 11. Long folder name

- **The `Open …` line:** shows the full absolute path, not shortened to `~`, and `break-all` splits
  it mid-word over 3 lines.
- **The path field:** cuts off the end of the path, which is the folder's own name.
- **Cause:** `workspace/folder-picker.tsx` (`Open ${listing.directory}`, `break-all`). It also keeps
  the old `listing` while loading or after an error.

### Fix

- **UI only:** the stale line, the timeout wording, and showing long paths.
- **Daemon change:** the permission-denied copy, or a new error code the client can word itself.
- **Daemon or protocol change:** telling the user that macOS is waiting for permission.

Screenshots: `10-open-folder-permission-pending-*`, `10-open-folder-permission-timeout-*`,
`10-open-folder-no-permission-*`, `11-open-folder-long-name-*`.

## 13. Workspaces "+" menu: reproduced in the browser, native cause likely

- **At rest:** opens on the first click 8 times out of 8.
- **Right after another workspace action** (New chat, 400 ms daemon answer): opened 0 times out
  of 6. The trigger is `disabled={!props.canEdit}` (`components/app-sidebar.tsx:154`), with the
  same app-wide `pending` as item 1.
- **Native app, likely cause:** the Tauri window config does not set `acceptFirstMouse`, which is
  off by default on macOS. A first click on an inactive Concors window then only activates the
  window. This was not tested: posting clicks needs Accessibility permission, which this session
  does not have.
- **Fix:** UI only for `pending`. A native config change for the first click.

Screenshots: `13-plus-disabled-while-pending-*`, `13-plus-menu-open-*`.

## 14. Open folder dialog as a whole

- **Clicks to open `~/Documents/Holo Work/Concors/agent-sandbox` without typing: 7.**
  1. "+"
  2. Open folder
  3. Documents
  4. Holo Work
  5. Concors
  6. agent-sandbox
  7. Open folder

  `agent-sandbox` does not exist on this Mac (only `agent-sandbox-characters`), so the last two
  were counted, not clicked.

- **The dialog:**
  - It always starts at `~`, with no recent folders.
  - The dialog for another machine reads exactly the same: nothing names the machine, and the list
    is still labelled "Folders on this machine".
- **Remote machine:**
  - The second-machine screenshot uses the e2e fixture's second daemon, which runs on this Mac.
  - No real remote machine was connected to the test setup.
- **Fix:** UI only.

Screenshots: `14-open-folder-this-mac-*`, `14-open-folder-concors-*`,
`14-open-folder-second-machine-*`.
