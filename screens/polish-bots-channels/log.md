# Polish: bots and channels

## Final report

### Recovered after the crash, reviewed frame by frame (2026-12-23)

- Steps 1 to 5 (`ce64ec36` to `17eb766b`) were already committed. The uncommitted changes were the
  first review's fixes, finished and committed: the cover stays off the shadow's room under the
  chats (`9aad851b`); the panel closes with its content, and the row's slide moves by offset so it
  keeps step with its edge (`acc05186`); specs (`2c76bd85`).
- A fresh reviewer stepped through every frame, light and dark, and found six defects, all fixed:
  the rail's faces jumped 7px as the list opened (`86bac833`); a closing chat was an empty box
  (`42d8d97c`); a list reopened while closing jumped to full opacity (`0ed20d57`); shadows came in
  whole on the last frame; the rail lost its shadow and dot as it grew (`3f725cb5`); the rail was
  empty circles for one frame on Expand (`36c18326`).
- The fade: the page's surface laid over the row's 48 edge in nine steps, over a 1 to 8px blur, the
  row's full height; the page behind never shows through.
- The open: the surface is laid out at once and clipped from the rail's shape to its own on `slow`
  (240ms), the move curve; its content scales with it and fades in on the out curve; its shadow
  fades in after, `fast` (100ms). The row's edge and the other chats move on the same timeline.
  Reduced motion: a `quick` (150ms) fade.
- Checks: format, lint 0 errors (2 old warnings), typecheck, unit 358, Team stories 132 (four
  workers; at full load some time out), specs 29.
- `videos/bots-flow.mp4`, 64.7s, 11.6 MB, 2880x1800, 60 fps, light then dark. Local only. Stills:
  `7-two-chats`, `7-chats-overflow` retaken, `9-*` new.

### Rail, panel and a row of chats (2026-12-23)

- Step 1 (`cbeccb60`): the launcher is a vertical rail, 44 wide, in the corner: the same solid,
  overlapping stack top to bottom (3 faces, then "+N"), one button, the dot on the pill. Bots with
  a chat open (floating or full) are in neither the rail nor the panel; with every bot open, the
  plain launcher, for the panel and New bot.
- Step 2 (`26da7179`): the rail always opens the panel; X, Esc and a press outside close only
  the panel; picking a bot opens its chat beside the rail. No back arrow; a chat goes only by its
  own X, its bot back in the rail.
- Step 3 (`eee071b6`): open chats are one row, oldest left, newest beside the rail; its right
  edge is 12 left of the rail (or of the panel while open). Past its left edge it scrolls (swipe,
  shift and the wheel, focus), by exactly the chats, no bounce, at rest at its right end, with
  the existing horizontal edge fade only where chats go on. Resizing pushes earlier chats left.
  All chats stay mounted (drafts and scroll kept); none were unmounted. A pane too narrow for one
  320 chat beside the rail keeps the old one-surface behaviour.
- Step 4 (`52ca946e`, reviewer fixes `f6341e38`): one timeline, `slow` (240ms) on the move
  curve, content fades `fast` (100ms), reduced motion a `quick` (150ms) fade only. The rail and
  panel morph by shape; the row's right edge moves with the panel; a new chat grows from no width
  at the row's end; a closing chat narrows away toward the rail; the others slide by transforms
  (FLIP). Interruptions carry on from where things are.
- Step 5: format clean, lint 0 errors (2 old warnings), typecheck clean, unit 23, Team stories 88,
  specs 26 (new: the row, reduced motion, a narrow pane). The reviewer recorded every transition
  frame by frame and found 9 real bugs, all fixed (`f6341e38`, specs `cd45f24b`).
- Step 6: Concors Tong rebuilt from `f6341e38` and relaunched.
- Step 7: `7-*` stills retaken, with `7-rail`, `7-two-chats`, `7-chats-overflow` (`cdacf284`).
  `videos/bots-flow.mp4`, 134.1s, 3.50 MB, 60 fps, light then dark. Local only.

### Resize only, anchored to the launcher (2026-12-23)

- Step 1 (`bf024b5e`): the floating chat no longer moves; it stays in its corner by the launcher.
  It resizes from its top edge, left edge and the corner between, at least 320 by 360 and at most
  the work area less its 16 margins and the page header. The size is kept until the app quits; a
  double-click on the header resets it; a smaller window shrinks the chat to fit and the size
  chosen comes back with the room. Removed: the saved position, the travel morph, bring to front,
  the header's grab cursor; the morph is back to launcher and corner.
- Step 2: reviewer fixes `f995478f`: with two chats open, a resize leaves the other chat its room
  and every chat keeps the minimum width; pulling one edge keeps the size chosen on the other.
  Specs: top, left and corner resize in its corner, the header moving nothing, close and reopen,
  a smaller window, the reset, two chats. Format clean, lint 0 errors (2 old warnings),
  typecheck clean, unit 22, Team stories 88, specs 23.
- Step 3: Concors Tong rebuilt from `f995478f` and relaunched.
- Step 4: `videos/bots-flow.mp4`, 132.3s, 2.93 MB: top-left resize, close and reopen at the same
  size, the double-click reset; light, then dark. Local only.

### Movable floating chat (2026-12-23)

- Step 1 (`ad5f6af2`): drag a floating chat by its header (its buttons stay buttons, the existing
  grab cursors) and resize it from any edge or corner, at least 320 by 360 and at most the
  workspace pane less its 16 margins, under the page header. Kept until the app quits; a
  double-click on the header puts it back in its corner at its own size. A smaller window brings it
  back inside, shrinking it down to the minimum. Opening and closing travel from and to the
  launcher wherever it is; the panel stays on the launcher, the phone is unchanged.
- Step 2: reviewer fixes `79cbd709`: presses in the header's dialogs never drag or reset; a moved
  chat closes to where the launcher is now; a morph caught halfway keeps its place; the chat last
  used is in front of another; resizing selects no text; a gesture ends with its pointer; a drag
  moves the chat alone and is kept on release. Bounds unit tests; spec for drag, resize, close and
  reopen, a window that shrinks, and the double-click reset. Format clean, lint 0 errors (2 old
  warnings), typecheck clean, unit 22, Team stories 88, specs 22.
- Step 3: Concors Tong rebuilt from `79cbd709` and relaunched.
- Step 4: `7-*` stills retaken (`61ff05dd`; only the hover pair changed). `videos/bots-flow.mp4`,
  137.8s, 3.14 MB, adds dragging, a corner resize, close and reopen, and the reset; light, then
  dark. Local only.

### Solid stack, no avatar flicker (2026-12-23)

- Step 1 (`4848bc33`): the faces overlap a third (8 of 28) in the panel's order, 3 + "+N" (2 + "+N"
  under a 360 phone row; the narrower stack lets a 390pt iPhone keep 3 again). Each sits on a solid
  circle, face at 75%, each circle over the one to its left and "+N" on top. The pill is glass, so
  no painted border can match it: each circle but the last is cut 2px clear of the next and the
  pill itself is the ring. Fill: `surface-sunken` on the desktop's glass (226 vs 251 light, 18 vs
  33 dark); the phone's glass is darker (222, 20), so there it is `surface-raised` (245, 34),
  `b6a5b3ac`.
- Step 2 (`ffbf8264`): cause: a hovered bubble's toolbar (z-10, floating shadow) shows beside or
  under a neighbouring bubble's avatar and painted over it. The avatar column is raised above the
  toolbars and each log is its own layer, so it stays under the fades. Reviewer fixes `77859878`:
  the thread panel's log and the working avatar too. New spec: hover each bubble, the avatars are
  the same nodes, nothing moves, and no face pixel changes (dark).
- Step 3: format clean, lint 0 errors (2 old warnings), typecheck clean, unit 19, Team stories 88,
  specs 20 (bot-dock, team-bot-chat, bot-chat-hover, task-bot, personal-agent-bot).
- Step 4: Concors Tong rebuilt from `b6a5b3ac` and relaunched.
- Step 5: `7-*` stills retaken (`bebf0763`). `videos/bots-flow.mp4`, 111.1s, 2.48 MB, with bubble
  hover in the floating and full chat; light, then dark. Local only.

### Side by side, one close, one order, switching (2026-12-23)

- Step 1 (`e654eb55`): launcher faces side by side, `gap-ds-1` apart, no overlap; each face 21 in
  its 28 circle (75%). The circle fill (`bg-surface-raised`) measured 245 vs the pill's 251 in
  light and 34 vs 33 in dark, so it was dropped and the faces sit on the pill; "+N" keeps the
  circle's size.
- Step 2 (`1fd1aea9`): the Bots panel's X and Esc put every chat away and shrink into the launcher,
  however the panel was reached; a press outside still returns to the chat behind it.
- Step 3 (`537a58f3`): the floating chat header has Expand and Close only. Close keeps the chat's
  draft and scroll, as Minimise did; the name is no longer a minimise button. Inventory `e632d8ee`.
- Step 4 (`81fc64d3`): the stack is the panel list's first faces in its order (needs you, unread,
  starred, recent); nothing put away jumps to the front.
- Step 5 (`cc42bf92`): over a full chat, picking a bot switches the full chat to it; its way back
  passes on, so Collapse returns to the page the person came from.
- Step 6: reviewer fixes `e3b76215`: the back arrow's dot skips chats on screen; with the wider
  row, phones under a 390 header row (so a 390pt iPhone too) show 2 faces + "+N", a 430pt keeps 3;
  a bot on another machine takes no way back. Format clean, lint 0 errors (2 old warnings),
  typecheck clean, unit 19, Team stories 88, specs 19 (bot-dock, task-bot, personal-agent-bot,
  team-bot-chat, bot-chat-hover with new specs for steps 2, 4, 5).
- Step 7: Concors Tong rebuilt from `e3b76215` and relaunched.
- Step 8: `7-*` stills retaken (`c6c564d1`). `videos/bots-flow.mp4`, 86.8s, 2.09 MB: one walkthrough
  in light, then dark; the older videos were removed. Local only.

### Icons, title bar, hover, panel, #443 (2026-12-23)

- Step 1 (`fc294ba5`): Expand and Collapse are lucide `Maximize2` / `Minimize2`, approved by dekid,
  in the Icons page's Navigation group and the inventory.
- Step 2 (`e36b3503`): Collapse is the full chat's title bar's last control, after Settings, at the
  row's `icon-sm`. Checked at 1280, 800 and 640 with search and a thread open: it covers neither.
  The header's shield stays (it was the hover-leak fix, not for Collapse).
- Step 3 (`2d280b24`, `11bf4d9e`): hovering the launcher moves nothing (the stack's hover scale is
  gone). A mouse arriving over it makes every face play the character's Attentive entrance once
  (eyes pop open and look towards the pointer, body still), ease back to idle and stop. Reduced
  motion: nothing. A face back on screen does not replay it.
- Step 4 (`6880f9a9`): with a bot's full chat open, the Bots panel and its search leave it out, as
  the stack does, so faces + "+N" equal the list.
- Step 5: #443 picked with `-x`: `c859b1a0` (227a33b0, conflict resolved by keeping both: this
  branch's open-on-General state and #443's shared `avatar`), `23faaf04` (93f2a680; its #443 run log
  `screens/polish-0-20-21/log.md` is not on this branch and was left out), `c665ea83` (c6f1bf69; the
  same cost note on both sides, #443's pinned version taken with its `empty`/`cost` constants),
  `dc6f8d59` (96d81331). Inventory `b1324e8e`. One Edit bot button; the settings avatar is
  Customize character with the palette badge, clear of the name.
- Step 6: reviewer: a face remounting after the panel or a chat closed replayed its expression, and
  Collapse grew to touch size on coarse pointers; both fixed in `11bf4d9e`. Format clean, lint 0
  errors (2 old warnings), typecheck clean, unit 19, Team stories 88, specs 21.
- Step 7: Concors Tong rebuilt from `11bf4d9e` and relaunched.
- Step 8: `8-video-morph.mp4` 96.9s 3.42 MB (Before is `0c6cd16f`), joined video 273.1s 7.68 MB;
  `7-*` stills retaken into `videos/stills/`. Local only, not committed.

### Avatar stack, full chat, hover (2026-12-22)

- Step 1 (`48772a89`): each face sits in a 28px circle (`--ds-size-control`, `bg-surface-raised`)
  with AvatarStack's `ring-2 ring-background`, each over the last by `ds-2` (8, about a third);
  up to 3 faces, then a "+N" circle of the same size in `text-xs font-medium text-fg-secondary`;
  narrow phones 2 + "+N". One bot: its face alone. Label "Bots: pm, scribe, research and 10 more".
- Step 2 (`a25beb78`), partly blocked: the app's icon set has no two-arrow expand/collapse pair
  (none on main or #443 either; lucide Maximize2/Minimize2 would be new icons), so Expand/Collapse
  stay `ChevronsUpDown`/`ChevronsDownUp`. Collapse moved out of the title bar to the chat surface's
  top-right, a header-high row at `right-ds-2`, as the floating chat's Expand.
- Step 3 (`a2785bf1`): on Teams, the bot whose full chat is the page is left out of the stack; the
  only bot hides the launcher until the person leaves its chat. The gutter keeps its width then.
- Step 4 (`9934799e`): no palette badge on the chat avatars; the owner's avatar (floating header
  and the large one, personal bots too) opens bot settings, with a pointer and the task card's
  `hover:ring-1 ring-border-default`. With step 6 blocked there is no badge left anywhere.
- Step 5 (`cbcd2359`): cause: the full chat's floating Agent header is pointer-events-none, so
  messages scrolled under it took the hover and flashed their toolbars. A shield over the faded
  band takes the pointer and forwards the wheel to the log (not with a touch). Floating chat and
  Bots panel headers were already opaque to the pointer (probed in Chromium and WebKit).
  `e2e/bot-chat-hover.spec.ts` fails without the fix (279 leaks).
- Step 6, blocked: cherry-picking `227a33b0` conflicts in `apps/desktop/src/team/bot-settings.tsx`
  (this branch's "open from the pencil" state next to #443's shared `avatar` element). Aborted, as
  asked; nothing picked. Next in line were `93f2a680`, `c6f1bf69`, `96d81331`.
- Step 7: reviewer fixes `0d053767`: Collapse and the shield sat over a thread panel at narrow widths
  (the column is its own layer now); the full-chat check is Teams-only (`onTeams`, so the phone's
  project header is never affected); the shield leaves the scrollbar and ignores ctrl-wheel.
  Format clean, lint 0 errors (2 old warnings), typecheck clean, unit 19, stories 42, specs 19.
- Step 8: Concors Tong rebuilt from `0d053767` and relaunched.
- Step 9: `7-*` stills retaken; `8-video-morph.mp4` 63.3s 2.04 MB (Before is `d6978f90`), joined
  video 239.5s 6.29 MB. Local only.

### From dekid's test build (2026-12-22)

- Step 1 (`620b7578`): Expand (floating header) and Collapse (full header) are `ChevronsUpDown` /
  `ChevronsDownUp`, the icon set's collapse/expand pair (`PanelLeftOpen`/`PanelLeftClose` mean the
  sidebar). Same `icon` button size in both, tooltips from `Tooltip`, `ml-ds-1` from Settings.
  Collapse still needs a remembered way back.
- Step 2 (`c04f9e5e`): the spacing was already 4 within a sender, 16 between. The gap dekid saw is
  the greeting: a `styles.css` rule zeroed every row of the column's first article, not only its
  first row, so the greeting's lines touched. Measured after: 4/16 in team and personal bots, full
  and floating, desktop and phone.
- Step 3 (`839fe14a`): the pencil ("Edit bot") opens bot settings on General; the avatar (floating
  header, and the large one in the full chat) is a Customize character button with the palette
  badge, owner only. Personal bots: the pencil opens their settings form (no character to
  customise). External bots keep the rename dialog: their settings have no name field.
  Members: no pencil, no avatar button, read-only settings from Settings.
- Step 4 (`d9c3f6ac`, review fixes `b2ff3a19`): one shell (the surface without its content)
  animates width, height and corners from the launcher's shape to the panel or chat, on `base` and
  the move curve; content fades in at `fast` after it, and out at `fast-out` before a close
  (`base-out`, in curve). Panel to chat resizes the panel's shell. Reduced motion: a `quick` fade.
- Step 5 (`0d5f0751`): up to three faces (two on a narrow phone), each over the last by `ds-2` (a
  third of 24) with AvatarStack's ring; no count. Label "Bots: pm, scribe, research and 10 more";
  the description is only the attention.
- Step 6 (`b898cc0c`): format clean, lint 0 errors (2 old warnings), typecheck clean, unit 19,
  stories 26 (bot-dock), 42 (bot-dock, rename-bot, bot-conversation), specs bot-dock, task-bot,
  personal-agent-bot, team-bot-chat, external-bot, team-automations 15 passed.
- Step 7: Concors Tong rebuilt from `b2ff3a19` and relaunched (7420 daemon from this worktree).
- Step 8: `7-*` stills retaken at 2x; `8-video-morph.mp4` 63.4s 2.07 MB (Before is `5ca2f88b`);
  joined video 239.6s 6.33 MB. Local only.

### One surface at a time (2026-12-22)

- Step 1 (`aaddb8af`): the launcher grows into the Bots panel from its corner and hides; picking a
  bot turns the panel into that chat in the same corner; close, Esc, a press outside or minimise
  shrink it back. One bot opens its chat directly. Phone keeps its sheet; the launcher fades under
  it. Specs that clicked the launcher then a bot now use `openBotList` / `openBotChat`.
- Step 2 (`c1ae854d`): "+N" is a 24px circle in the count's fill and text, like one more face;
  the description adds "+N more bots". Unread and needs-you are only the dot.
- Step 3 (`e5360cb8`, reviewer fixes `616eeb6b`): stories Morph and MorphReducedMotion. Format and
  typecheck clean, lint 0 errors (2 old warnings), unit 7, stories 26, specs bot-dock, task-bot,
  personal-agent-bot, external-bot, team-bot-chat 12 passed.
- Step 4 (`8f896a4d`): `7-*` stills retaken. `8-video-morph.mp4` 63.5s 1.98 MB (Before is
  `2fde8c32`, the commit before the morph; After at real speed, slowed 10x, one bot, reduced
  motion, dark). Joined video 239.7s 6.04 MB. Local only.

### Badge dot and narrow phones (2026-12-22)

- Step 1: done (`5e244fe9`). The launcher's dot is IconBadge's 6px, on the rounded end of the
  circle or pill. On a phone header row narrower than 360 (iPhone mini and SE: 351) the pill shows
  one face, needs-you first, and "+N"; 390pt phones and desktop keep two. Touch stays 44.
- Step 2: done. Reviewer fix in `e70dd42c`: the ring painted in the glass colour was itself
  see-through, so over the launcher it doubled the glass into a faint halo (worse on hover and
  press). The dot touches nothing but the launcher's glass, so it now has no painted ring and the
  glass shows up to it in every state. Format and typecheck clean, lint 0 errors (2 old
  warnings), unit 7, stories 22, bot-dock spec passed.
- Step 3: done (`1-`, `2-`, `3-`, `4-b`, `4-c`, `5-b`, `7-*` retaken; `7-phone-narrow` added). The
  phone stills load mobile.css so the phone glass shows. `4-a` and `5-a` came out identical.
- Step 4: launcher part re-recorded (After, light and dark; Before reused) and the joined video
  rebuilt: `8-video-launcher.mp4` 36.2s 0.72 MB, `concors-polish-bots-channels.mp4` 175.2s
  4.05 MB, local only.

### Pill launcher (2026-12-22)

- Step 1, a pill for several bots: done (`95ba3417`). One bot keeps the circle; two or more make
  a pill of the same height with up to two faces side by side and "+N"; unread is ink with its
  ring, needs-you the attention colour. The page's launcher gutter now follows the pill's width.
- Step 2, checks: done. Reviewer fixes in `1f930f95`. Format and typecheck clean, lint 0 errors
  (2 old warnings), unit 6, stories 18, specs 9 passed.
- Step 3, videos: done except theme (skipped). Six videos and a joined cut in `videos/`, local
  only; `7-cluster-*` stills retaken (`0ecaed10`).

### Cluster follow-up (2026-12-22)

- Step 1, two faces and a count: done (`e540d34a`). At most two faces, a "+N" count for the rest,
  everything inside the circle on desktop and phone, a 5% hover grow on desktop only, the unread
  dot in the app's unread green, and descriptions that name the bot ("pm has unread messages").
- Step 2, check pass: done. Reviewer fixes in `06ce754c` (two-digit counts fit, one face grows
  too, `fast` hover timing, scope for same-named bots). Format and typecheck clean, lint 0 errors
  (2 old warnings), unit 6, stories 14, specs 9 passed.
- Step 3, before/after videos: done. `videos/8-video-launcher.mp4` and
  `videos/8-video-bots-panel.mp4`, local only (not committed); screenshots retaken (`38def41a`).

### Bot cluster (2026-12-22)

- Step 1, the bots' faces are the launcher: done (`2043d4f0`). Up to three faces in a triangle,
  needs you, then unread, then minimized, in front; the robot stays only when there are no bots;
  the shortcut column is gone and minimized chats reopen from the list.
- Step 2, check pass: done. Reviewer fixes in `9c3481f2` (the dot follows the front face, faces
  drawn back to front instead of z-index, the existing `mobile-hit-area`, `base-out` on leaving,
  no parting on the phone). Format and typecheck clean, lint 0 errors (2 old warnings), unit 6,
  stories 10, specs 9 passed (managed-sharing skipped: needs the control plane).
- Step 3, screenshots: done (`43d92d43`), plus `d86234f5` to keep the phone's faces inside its
  launcher. New `7-cluster-*` and `7-phone-cluster`; every shot showing the dock retaken.

### Follow-up (2026-12-22)

- Step 1, Bots panel anchors to the launcher: done (`96c77542`, plus review fix `991dca4e`).
  The clearance lift is gone; the list sits right-aligned just above the launcher and closes on
  an outside press, Esc, its close button or picking a bot, with focus back on the launcher.
- Step 2, way back only when there's somewhere to go: done (`77cc85f1`).
- Step 3, check pass: done. Format, typecheck clean; lint 0 errors (2 old warnings); unit 9/9;
  6 browser tests and 10 story tests pass; reviewer found no rule violations and one minor
  layout bug, fixed.
- Step 4, screenshots at 2x: done (`7b4a1ab1`) for all 26 browser shots; `6-native-*` kept (already
  2x, screens unchanged; see step 4 notes).

### First run

- Branch `polish/bots-and-channels`, base `8bdfa81fe`. Pushed to origin. No pull request.
- Step 1, Bots panel clear of the composer: done (`0da2840a`).
- Step 2, floating chat size and position: done (`dadeb3c3`).
- Step 3, full chat back to floating: done (`c8431bca`, plus review fix `aacf5f71`). Needed a
  tiny store outside the dock (`team/bot-float.ts`); see the step 3 notes.
- Step 4, no bot launcher in Settings: done (`11be3c7c`).
- Step 5, footer matches the switcher: done (`5992c7ab`). Display only.
- Step 6, System theme follows macOS: done (`22bb2cba`). Checked in an isolated dev build; see
  the step 6 notes, including a brief, read-only connection to Concors Tong's daemon on the
  first attempt.
- Checks: format, typecheck, unit, 9 browser specs (16 tests) and 32 story tests pass. Lint has
  2 warnings in a file not touched here.
- Screenshots: `1-bots-panel-{empty,bots}`, `2-floating-chat-{small,large}`,
  `3-{a-floating,b-full,c-back-to-floating}`,
  `4-{a-settings-account,b-settings-appearance,c-after-settings}`,
  `5-{a-footer-personal,b-footer-holo}`, `6-appearance-system-after-dark` (each light and dark),
  and `6-native-{system-start,dark,system-after-dark}`.

## Setup

- Base: `8bdfa81fe` (origin/tong0x/bots-and-channels, "Add the global bot dock, shared coding chats and team bot requests").
- Worktree `../concors-bots-channels` on `polish/bots-and-channels`. Upstream unset so a bare `git push` can never reach Tong's branch.
- Node 24.22.1, pnpm 11.1.1, `pnpm install` clean.

## Steps

### Step 1: Bots panel clear of the composer (done)

- Chose "anchor above": shifting left cannot work, because the composer is centred at reading
  width and the 360px panel overlaps its right side at every common window width.
- `directoryClearance` (bot-windows.ts, pure, unit-tested) lifts the panel's bottom edge above every
  `.dock-aware-composer` it overlaps horizontally, which includes the approval card and prompts
  above the composer, with the existing space-4 gap. The launcher stays where it was. If lifting
  would leave less than four touch rows (header plus three bots), it falls back to today's
  position rather than show an unusable list. No new styles: the offset is measured, like the
  panel's existing measured width.
- Only the page's composers count; chats open in the dock itself are ignored.
- "No bots yet" already used the shared `EmptyState compact`; no change needed.
- Screenshots: `1-bots-panel-{empty,bots}-{light,dark}.png` (e2e fixture, fake HOME, a chat with
  a pending "Allow command execution?").

### Step 2: Floating chat size and position (done)

- Width: half of `--ds-layout-reading` (384px, was two-thirds, 512px). `dockLayout` uses the same
  value, so the "fits two chats / fits the list beside a chat" thresholds moved with it (unit tests
  updated).
- Height: `min(720px, 60dvh)` (was `min(720px, 90dvh)`): 360 at the 600-high minimum window, 600
  at 1000 high, keeping the page header and the first Needs you rows readable.
- Position: the chat now floats with the bot list's existing classes (`mb-ds-4`, bottom corners
  rounded, bottom border) instead of sitting on the window edge, so its bottom gap matches the
  launcher's and it stays anchored bottom-right next to the launcher.
- Long content: tables and dates wrap inside the panel at word boundaries (checked with a table of
  full dates). A date may still wrap at its spaces in a narrow column ("December 23, / 2026"); no
  change to message rendering, since keeping dates whole would need per-content styling.
- `e2e/bot-dock.spec.ts` size assertions updated (510 × 384 at 1360 × 850; bubble wider than 300);
  the spec passes.
- Screenshots: `2-floating-chat-{small,large}-{light,dark}.png` (960 × 600 minimum, 1600 × 1000).

### Step 3: Way back from full chat to floating (done)

- The full-page bot chat header (`TeamConversation`, used for both team bot DMs and personal
  machine bots) gets "Open as floating chat": the same `ArrowUpRight` as "Open full chat", turned
  round with `rotate-180` (an existing pattern), `icon-sm` with `pointer-coarse:size-(--ds-size-touch)`
  for 44pt on touch. Not shown on a phone, which has no floating chats, nor for a bot the dock
  cannot float (one indexed on another machine).
- This needed state outside the dock's own: the dock remounts on every route change. Smallest
  working version is `team/bot-float.ts`, a tiny external store (no conversation data) holding the
  rooms the dock can float, a pending "float this room" request, and the way back recorded when
  "Open full chat" is pressed. Unit-tested in `bot-float.test.ts`.
- Way back: on Teams pages (Tasks, Artifacts, a channel) the dock restores the team place it was
  on; on other App views (a project chat, Pull requests) App passes `returnHere`, which sets that
  view again. Not recorded for a bot on another machine (the full chat opens over there). If
  unknown (or already used once), the chat floats over the current page.
- Checked in the e2e fixture: Tasks → floating → full → back to Tasks with pm floating; project
  chat → floating → full → back to the project chat with its pending approval.
- Icon inventory regenerated (ArrowUpRight uses 7 → 8).
- Screenshots: `3-a-floating`, `3-b-full`, `3-c-back-to-floating`, each `-light`/`-dark`.

### Step 4: No bot launcher in Settings (done)

- App.tsx: the dock was keyed by `view`, so opening Settings remounted it and lost its windows.
  It is now keyed by `dockView` (the last view that is not Settings) and wrapped in
  `<Activity mode={view === "settings" ? "hidden" : "visible"}>`, so in Settings the launcher and
  floating chats are hidden but keep their state. Back to app restores them exactly (checked:
  pm floating with an unsent draft on Tasks → Settings Account → Appearance → Back to app →
  same window, same draft). `returnHere` from step 3 follows `dockView` too.
- bot-dock.tsx needed no change.
- Screenshots: `4-a-settings-account`, `4-b-settings-appearance`, `4-c-after-settings`, each
  `-light`/`-dark`. The Appearance page shows the e2e temp themes folder (`/var/folders/...`), not a
  home folder.

### Step 5: Switcher and footer agree (done)

- account-menu.tsx: the footer's team name now reads `activeTeam` (what the workspace switcher
  shows) instead of `team.team` (the first team, whatever is active). In Personal it shows only the
  person's name. Display only: nothing changes which team is active. The menu's member list and
  Invite/Team settings items still use `team.team`; they are not the footer and were left alone
  (Simone owns workspace ownership).
- Checked in the e2e fixture with a team named Holo: Personal → "Maya"; Holo → "Maya Holo".
- Screenshots: `5-a-footer-personal`, `5-b-footer-holo`, each `-light`/`-dark`. (The switcher
  shows a focus ring in 5-a only because the script closed its menu with Escape.)

### Step 6: System theme follows macOS again (done)

- Cause, slightly wider than described: the effect called `nativeWindow.setTheme(resolved)` for
  every preference, System included. Once Dark had forced the window, prefers-color-scheme reported
  dark, so System resolved to dark and forced dark again.
- Fix: `nativeTheme(preference)` (pure, exported) gives `null` for System and the chosen value for
  Light or Dark. The native call now runs when the preference changes, and once it has, the media
  query is read again. `nativeWindow.setTheme` accepts `null` (Tauri's "follow the system").
  `@/tauri/window` is not aliased by the mobile bundle, so native-platform.ts needs nothing.
- Unit test: `theme/use-theme.test.ts` (preference → native value, including Dark → System).
- How I checked it natively (this Mac in Light):
  - A first attempt with `tauri dev` was stopped after about a minute. A Tauri dev frontend with no
    bundled runtime always connects to the default local daemon (7420, Concors Tong's), and an
    unbundled binary shares WebKit storage by executable name, so it showed Tong's chats. I only
    looked, then closed it. Nothing was clicked, and Tong and its daemon kept running.
  - The real check: a debug binary copied under a new name (fresh WebKit storage, no account),
    `CONCORS_DATA_DIR` in a scratch folder, my own e2e fixture daemon on 7429 with scratch data,
    and a temporary, **uncommitted** one-line change to `resolve-endpoint.ts` so the dev build used
    that daemon. I confirmed nothing new connected to 7420. Result, driven via accessibility,
    without restarting: System → light; Dark → dark (window frame too); back to System → light.
    Then I stopped all of it and reverted the temporary change.
  - A control run with the old use-theme.ts was inconclusive (the hot reload blanked the page).
- Screenshots: `6-appearance-system-after-dark-{light,dark}.png` (browser build) and native
  `6-native-system-start.png`, `6-native-dark.png`, `6-native-system-after-dark.png`.

### Step 7: Check pass

- `pnpm format:check`: clean. `pnpm lint`: 0 errors and 2 warnings, both in
  `apps/desktop/scripts/release-highlights.ts` (not touched here). `pnpm typecheck`: clean.
- Unit tests for changed files (bot-windows, bot-float, use-theme, design-system incl. icons and
  tokens): 289 passed, later 4/4 for bot-float after the fix below. (Vitest has no `--no-bail`; it
  never bails by default.)
- Browser specs (fake HOME, built app, 9 files): bot-dock, appearance, sidebar-footer,
  settings-navigation, team-bot-chat, personal-agent-bot, managed-team, task-bot, external-bot:
  16 passed, 0 failed. Not the full suite.
- Story tests: bot-dock, channel-row, bot-conversation stories: 6 files, 32 tests passed.
- Fresh reviewer agent on `origin/tong0x/bots-and-channels...HEAD`: no rule violations, no
  correctness bugs. It found one minor bug, now fixed: a way back from step 3 could be reused
  after leaving the full chat some other way. The full chat now holds its way back while on
  screen and drops it once left (StrictMode-safe, unit-tested). Not changed, for dekid:
  - with no way back known, the chat floats over its own full page (what the brief asked for:
    "stays on the current page"; hiding the button then is an option);
  - one frame of the old theme can show when switching Dark → System before the native release
    resolves (cosmetic);
  - the new sizes `min(720px,60dvh)` and reading/2 follow the dock's existing pattern but aren't
    tokens of their own.
- Screenshots checked for personal data: only fixture names (Maya, Studio, Holo),
  e2e@example.com and the e2e temp folder under /var/folders. No /Users path, real username or email.

## Follow-up

### Setup (follow-up)

- Branch `polish/bots-and-channels` at `8747e2d6`, tree clean, `git fetch origin` done. Node 24.22.1.

### Follow-up step 1: Bots panel anchors to the launcher (done)

- Removed `directoryClearance` and the measured lift. The panel now sits in the launcher's own
  column: right-aligned with it, bottom edge one space-4 above it (checked in `bot-dock.spec.ts`).
  While open, the dock spans the pane below its header so a tall list shrinks instead of leaving
  the window.
- Because it may cover the composer, it closes on a press anywhere outside it (pointerdown, so
  clicking into the composer both closes it and focuses the composer), on Esc, from its close
  button, and after picking a bot. Focus goes back to the launcher unless the closing press put it
  somewhere else. On a phone the list stays the existing full-screen dialog.
- `dockLayout`: the list no longer needs a column of its own beside the launcher, so a chat stays
  visible next to it from 788px of pane width (was 844). `directoryRail` is gone; the launcher
  always shows while the list is open.
- Tests: `dismissesDirectory` unit tests for outside press and Esc; the spec checks position,
  Esc, outside press, the composer case and focus.
- Search and the shared empty state are unchanged.

### Follow-up step 2: way back only when there's somewhere to go (done)

- `canFloat` (behind `useCanFloat`, which the header control uses) now also requires a remembered
  way back for that chat, and the store notifies when the way back is set, used or forgotten, so
  the control appears and disappears with it. A full bot chat reached any other way (sidebar,
  link, reload, a bot on another machine) shows no "Open as floating chat" control.
- `bot-float.test.ts` updated: hidden with no way back, shown once one is remembered, hidden again
  after it is used or forgotten.

### Follow-up step 3: check pass (done)

- `pnpm format:check` clean; `pnpm lint` 0 errors, the same 2 warnings in
  `apps/desktop/scripts/release-highlights.ts` (not touched here); `pnpm typecheck` clean.
- Unit tests for changed files (`bot-windows`, `bot-float`): 9 passed. Vitest 5 has no `--no-bail`
  flag (it rejects it); it never bails by default, so the run is equivalent.
- Browser specs (fake HOME, fixture daemons): `bot-dock`, `appearance`, `sidebar-footer` (2 sizes),
  `settings-navigation`, plus `team-bot-chat` for the full chat header: 6 passed.
- Story tests for `team/bot-dock.stories.tsx`: 2 files, 10 tests passed.
- Fresh reviewer on `origin/tong0x/bots-and-channels...HEAD`: no rule violations. One low-severity
  bug, fixed: in a pane under about 392px the open list's column could not shrink, pushing New bot
  and Close past the pane's edge. The column may now narrow while open (checked with a throwaway
  spec: 380px pane, list 348px, Close in view). Logged, not changed:
  - Picking a bot returns focus to the launcher (as asked), not the chat it opened, since the chat
    does not take focus itself. Moving focus into the chat would change behaviour.
  - A press inside an MCP app card's iframe does not reach the page, so it does not close the list.
  - The no-way-back case is covered by unit tests only; the fixture has no second route into the
    full chat to check it in the browser.

### Follow-up step 4: screenshots retaken at 2x (done, native kept)

- All 26 browser screenshots retaken at `deviceScaleFactor: 2` with the same tests, states, window
  sizes and names, light and dark, on the code after follow-up steps 1 and 2 (the `1-*` ones again
  after the narrow-pane fix). Each is exactly twice its old width: 2720 × 1700 (was 1360 × 850),
  `2-floating-chat-small-*` 1920 × 1200 (was 960 × 600), `2-floating-chat-large-*` 3200 × 2000
  (was 1600 × 1000). Fixture data and a fake HOME only; looked through for real names, emails and
  folders and found none.
- `1-bots-panel-*` now show the list anchored above the launcher, covering the composer while
  open. `3-b-full-*` still show "Open as floating chat", since that chat was opened from the dock.
- `6-native-*` kept, not retaken: they were already captured at the Mac's 2x (2784 × 1826), they
  show Settings → Appearance, which neither follow-up step changes, and retaking them means
  rebuilding the native app with a temporary uncommitted change so it cannot fall back to the
  7420 daemon. Not worth that risk for identical pictures.

## Bot cluster

### Setup (bot cluster)

- Branch `polish/bots-and-channels` at `70fb2f59`, tree clean, `git fetch origin` done. Node 24.22.1.

### Bot cluster step 1: the bots' faces are the launcher (done)

- The robot launcher and the column of avatar shortcuts are replaced by one launcher made of up to
  three bot faces. Order (`clusterFaces`, bot-windows.ts, unit-tested): needs you, then unread, then
  minimized chats (most recent first), then the directory's own order (starred, then recent).
- One bot: its face at the existing 24. Two or three: faces at the existing 20 in a triangle inside
  a `size-ds-8` box, the first in front and below so each face shows its eyes, separated by
  `bg-surface ring-2 ring-surface` discs (the BotDot's ring). A first try as an overlapping row hid
  the back faces' eyes, so it was dropped.
- The BotDot stays on the launcher (top right). Its bot is the first attention entry not already
  open, which is also the front face. `aria-description` stays "Needs you" / "Unread". It now counts
  every bot not on screen, since there are no longer shortcuts that carried their own dots.
- No bots yet: the generic Bot icon stays.
- Hover or keyboard focus parts the faces by one spacing step (`translate-*-ds-*`, base duration,
  move curve), only under `motion-safe`, and only on hover-capable pointers (Tailwind's hover
  variant); a tap opens the same list.
- Phone: the same cluster in the existing 40px launcher, with an invisible hit area grown to
  `--ds-size-touch` (44) from the two size tokens. It still opens the full-screen bot dialog.
- Minimized chats reopen from the Bots list (which lists every bot). The `closed` window list is
  still tracked by `changeWindow` but no longer read by the dock.
- Tests: `clusterFaces` unit test (order, needs-you in front, one face, none). Stories: the launcher
  shows Editor, Scout, Writer with Editor (unread) first and no "Open chat with" buttons; no bots
  keeps the icon; the phone launcher shows three faces. `bot-dock.spec.ts` checks the face order,
  the front face after minimizing, and reopening minimized chats from the list. `task-bot.spec.ts`
  and `managed-sharing.spec.ts` used the removed shortcuts and now use the launcher and list.
- `managed-sharing.spec.ts` skips here: it needs the control-plane checkout and a disposable
  PostgreSQL URL. Its change is two locator swaps, checked by type-check only.

### Bot cluster step 2: check pass (done)

- `pnpm format:check` clean; `pnpm lint` 0 errors, the same 2 old warnings in
  `apps/desktop/scripts/release-highlights.ts`; `pnpm typecheck` clean.
- Unit (`bot-windows.test.ts`): 6 passed. Story tests (`team/bot-dock.stories.tsx`, light and dark):
  10 passed. Browser specs (fake HOME, fixture daemons): `bot-dock`, `task-bot` (3),
  `personal-agent-bot` (5): 9 passed; `managed-sharing` skipped (needs the control plane).
- Fresh reviewer on the cluster commit: no blockers. Fixed:
  - The front face and the dot could be about different bots when an attention bot's chat was
    already on screen. `clusterFaces` now ignores attention on chats on screen, and the dot is
    taken from the front face (unit test added).
  - A face could paint over the dot, and the stacking used raw `z-*` classes. Faces are now drawn
    back to front with no z-index, so the front face paints over the others and the dot over all.
  - The phone hit area was an arbitrary `before:` class; it now uses the existing
    `mobile-hit-area` utility.
  - Parting used `base` both ways; it now leaves on `base-out`, per motion.md.
  - The phone launcher had `group`, so a hardware keyboard's focus parted the faces; desktop only now.
  - The spec's avatar check is now specific to pm's face.
- Logged, not changed: the faces are `aria-hidden` inside the named launcher, so a screen reader
  hears "Unread" or "Needs you" but not which bot (as the brief asks; the list names them).
  `windows.closed` is still tracked but unread by the dock. With three faces the two back discs
  reach about 2px past the 44px glass at rest (visible in the close-ups only on inspection).

### Bot cluster step 3: screenshots (done)

- New, light and dark, at `deviceScaleFactor: 2`, fixture data and a fake HOME:
  - `7-cluster-{one,three,needs-you,no-bots,hover}`: close-ups of the dock corner (200 × 140, so
    400 × 280 files). Needs-you uses a local Engineer bot asked to "approve command", so it waits
    for approval and its face is in front with the attention dot.
  - `7-cluster-open`: the full window (2720 × 1700) with the list open above the cluster.
  - `7-phone-cluster`: from my own Storybook on port 6116 (fake HOME; the one on 6006 untouched),
    the Team/Bot dock "Compact" story at 390 × 844, clipped to the top right (400 × 280 files).
    The desktop Storybook does not load the phone's `mobile-glass` styles, so the launcher's glass
    disc is missing behind the faces there.
- Retaken because they show the dock: `1-bots-panel-bots`, `2-floating-chat-*`, `3-*`, `4-b`,
  `4-c`, `5-b`. `1-bots-panel-empty`, `4-a` and `5-a` came out pixel-identical (no bots, so the
  same icon, or no dock on screen). `6-*` show Settings, where the dock is hidden, so they were not
  retaken. None shows the robot over bots any more.
- Change made while checking the shots (own commit, `d86234f5`): on the phone's 40px launcher the
  two back faces sat about 4px outside the glass, so on the phone they keep the box's corners
  (no extra spread). The third face is then partly behind the second there.

## Cluster follow-up

### Step 0: setup (done)

- Branch at `d4c6a155`, clean tree, fetched, node 24.22.1.
- The brief arrived cut off partway through step 3's list of changes ("Bots panel anchored with
  outside-click and"). Read as: the panel anchored, closing on an outside press and Esc, plus the
  branch's other visible changes; push and report as in the earlier runs.

### Step 1: two faces and a count, contained hover, clearer dots (done)

- At most two faces (`clusterLimit`), same order. With three or more bots, a "+N" in the
  existing neutral count style (`countVariants`) sits below them, inside the circle; the same on
  the phone.
- Faces 24 (one bot: 28) on desktop, 22 on the phone; 22 and 20 beside a count. Each is centred
  and moved in whole space steps (`ds-1`, `ds-2`), the front one up and right beside the dot.
- Hover and keyboard focus grow the faces 5% about the centre (motion-safe, desktop only); a
  story measures every face (grown) and the count against the circle on desktop and phone.
- The unread dot is the app's unread-result green (`AGENT_DOT_COLOR.done`, as in the sidebar and
  tabs), not ink; needs-you stays the attention colour. The design doc's Icon badge row still says
  "ink something new"; not changed here.
- The count is drawn with CSS `content`, not text: axe flags visible text that is not in the
  button's name ("Open bot chats").
- The launcher's description names the bot: "pm needs you", "pm has unread messages".

### Step 2: check pass (done)

- Format and typecheck clean; lint 0 errors (the same 2 warnings in
  `scripts/release-highlights.ts`); unit 6/6; Team/Bot dock stories 14/14; browser specs
  bot-dock, task-bot and personal-agent-bot 9/9.
- Fresh reviewer: no correctness bugs. Fixed: a two-digit count crossed the desktop circle (the
  count now sits one step higher, and a 14-bot story checks "+12"); one bot did not grow on hover;
  hover now uses `fast` and `ease-ds-out` as other hover scales do; same-named bots get their
  scope in the description. Kept: the count covers the faces' chins (their eyes stay clear).
- For dekid: green now means "unread" on the dock and the Bots list, where the sidebar uses it for
  an unseen finished result, and `components.md` (Icon badge) still says ink. One of the two needs
  a decision.

### Step 3: before/after videos (done)

- Before: `8bdfa81fe` in a detached worktree under the session scratchpad (outside the repo
  folder), removed afterwards. After: this branch at `06ce754c`. Each side ran its own fixture
  daemons (7429, 7430) and built web app (1420) in turn, with a fake home; nothing touched 7420
  or 6006.
- Playwright video at 1440x900, device scale 2, fixture data only (Maya, Studio, pm, scribe,
  research, designer, engineer). One recording per state, then each state cut to 3 seconds with
  the caption overlaid (this ffmpeg has no `drawtext`, so captions are drawn with PIL).
- `videos/8-video-launcher.mp4` (24s): 1 bot, 2 bots, 4 bots, needs you; Before then After. It
  has a 2.5x inset of the launcher's corner, since the launcher is 44px in a 1440 frame.
- `videos/8-video-bots-panel.mp4` (24s): open, click outside, open again, Esc; Before then
  After. Before, the list opens beside the launcher and stays open on an outside click; Esc
  already closed it on both sides.
- Every caption checked against frames at the start, middle and end of its 3 seconds.
- The videos are not committed: AGENTS.md keeps recordings out of the repository. They sit in
  `screens/polish-bots-channels/videos/`, excluded locally through `.git/info/exclude`.
- Only these two changes were recorded, since the brief's list was cut off.
- Screenshots retaken for the new cluster (every shot showing the dock, plus
  `7-phone-cluster` from my own Storybook on 6116, since stopped); the `6-*` shots came out
  different only in a strip away from the dock, so they were kept as they were.

## Pill launcher

### Step 1: a pill for several bots; unread dot follows the design system (done)

- One bot: the round launcher with its face (28). Two or more: a pill of the same height
  (`--ds-size-touch`, 40 on the phone with its 44 hit area), `rounded-ds-pill` and the same
  glass, holding up to two faces (24) side by side, needs-you first, then "+N" in the neutral
  count style. Nothing overlaps; the faces still grow 5% on desktop hover and focus.
- The dot stays at the launcher's top-right, now on the pill's edge.
- Unread is ink (`bg-primary`), the design system's "something new" (components.md, Icon badge),
  with the ring of the surface it already had; needs-you stays `bg-attention-mark`. The sidebar's
  green for unseen finished results is untouched.
- The page's gutter for the launcher was a fixed circle's width, so the wider pill covered Send
  in a 760-wide window (the bot-dock spec caught it). The dock now sets `--bot-launcher-width` on
  its pane, which the gutter in `App.tsx` uses instead of the touch size.
- Stories: one bot stays round; the launcher keeps its height; faces and count stay inside and
  never overlap (desktop, phone, "+12"). The bot-dock spec checks the pill.

### Step 2: checks (done)

- Format and typecheck clean; lint 0 errors (the same 2 warnings); unit 6/6; Team/Bot dock
  stories 18/18; browser specs bot-dock, task-bot and personal-agent-bot 9/9.
- Fresh reviewer: nothing blocking. Fixed: the dot sat in the corner of the box, off the rounded
  end; it now sits on the edge (`top-0.5 right-0.5`, as used elsewhere). The width is written to
  the pane only when it changes. The stories again check the faces once grown by the hover,
  compare sizes allowing for fractional pixels, and add a one-bot phone circle.
- Noted, not changed: the dot is 8px with the surface ring it already had (the Icon badge proper
  is 6px on a 16px mark); the hidden dock on Settings still matches the gutter rule, so Settings
  keeps the circle's gutter, as before; on a narrow phone the pill (about 96 wide) leaves the
  project switcher less room than the 40 circle did.

### Step 3: videos (done)

- Before: `8bdfa81fe` in a detached worktree under the session scratchpad, removed afterwards.
  After: this branch at `1f930f95`, recorded in light and again in dark. Each run used its own
  fixture daemons (7429, 7430) and web build (1420), with a fake home; never 7420 or 6006.
- Playwright video at 1440x900, device scale 2, fixture data only. Each state cut to 3 seconds;
  the caption sits in a 72px band under the recording (frame 1440x972), so it never covers what it
  describes (on top it hid the first task row). The launcher and footer videos add a magnified
  inset of the corner, and of the switcher and footer.
- Every video is Before, then After, then a short After in dark. Captions checked at the start,
  middle and end of every state, and again at the middle of every segment of the joined video.
- `8-video-launcher.mp4` 36.3s 0.73 MB: 1 bot, 2 bots, 4 bots, needs you.
- `8-video-bots-panel.mp4` 36.3s 0.87 MB: open, click outside, open again, Esc.
- `8-video-floating-chat.mp4` 18.1s 0.54 MB: Tasks, then pm's floating chat. Before it is almost
  the full height and covers the right of the task rows.
- `8-video-way-back.mp4` 24.2s 0.64 MB: floating, full chat, back to floating on Tasks (Before
  stops at the full chat, which has no way back).
- `8-video-settings.mp4` 27.2s 0.73 MB: Tasks with a floating chat, Settings, back. Before, the
  launcher column floats over Settings and the floating chat is gone on return.
- `8-video-footer.mp4` 27.2s 0.52 MB: Personal, Holo, Personal again. Before, the footer says
  Holo throughout.
- `concors-polish-bots-channels.mp4` 175.2s 4.06 MB: all six, each after a 1-second title card.
- Theme: skipped. Recording it means running the desktop build with my own daemon and capturing
  a native window, which the browser fixture cannot show; not attempted unattended.
- Not committed (AGENTS.md: no recordings in the repository); in `videos/`, excluded locally.
- Stills: `7-cluster-*` and `7-phone-cluster` retaken (`0ecaed10`). The other shots that show the
  dock (`1-`, `2-`, `3-`, `4-b`, `4-c`, `5-b`) still show the two-face cluster.

## Badge dot and narrow phones

- The brief asked for a ring in the launcher's glass colour. Both glasses are see-through
  (desktop 0.48/0.64, phone 38%), so a ring in that colour painted over the launcher shows the
  glass twice. With no faces or count within 15px of the dot, the ring had nothing to cut it out
  of; dropping it is what gives "no halo". For dekid to confirm.
- The dot is `size-[6px]`, the same arbitrary value IconBadge uses; there is no 6px size token.
- The narrow rule is a row width (360), not a measurement of the switcher, so it cannot flip back
  and forth as the pill changes size. It matches mobile.css's own `max-width: 360px` step.

## One surface at a time

- Motion tokens: grow `base` (200ms) on `move`; shrink `base-out` (140ms) on `in`; content fades
  over the last two thirds of a grow and the whole of a shrink; the launcher comes back on `fast`
  with `out`; reduced motion is a fade, `fast` in and `fast-out` out. The phone launcher fades on
  `slow` / `slow-out` (the sheet's), `fast` with reduced motion.
- What shrinks is an inert copy of the surface, so the chat is put away at once: a reply that
  arrives during the 140ms stays unread (task-bot's test caught the first version marking it
  seen). The copy drops ids, placeholders and form names, and keeps scroll, typed text and canvases.
- Reviewer fixes: focus no longer jumps into a chat that reappears after a press on the page; the
  panel hides every chat, in wide windows too (one surface); with the launcher hidden, a chat's
  All bots carries the other bots' dot and description; the box a surface grows from lasts one
  render; `openBotChat` waits only for what is shown.
- Left as is, for dekid: a click during the 140ms shrink cannot reverse it (the launcher is not
  there yet); the launcher box it shrinks into is the last one measured, so it can be one face off
  if attention changed meanwhile; a long chat's copy is a full clone. Click outside closes the
  panel only, not a floating chat, which stays while the person works on the page.
- The chat morph is not in Storybook (a docked conversation needs far more fixtures); the
  bot-dock spec checks its corner, the hidden launcher and the way back.

## From dekid's test build

- The 7420 daemon's worktree (`concors-tong`) had been deleted outside this run; the daemon runs
  from this worktree now (same code as `tong0x/bots-and-channels`, `CONCORS_DATA_DIR=~/.concors-tong`).
- Reviewer (fresh, frames at 10%): fixed the panel's shell jumping to the left chat when two chats
  come back, the 70ms hold on a reversal or an empty shell, `shrink` without Web Animations, and
  the content flashing back when put away mid-fade. Left: the launcher's box is measured only
  while it shows (a bot added while a surface is open shrinks into the old width, then snaps);
  `ring-background` on the glass launcher reads as a grey ring around each face; a team bot's
  floating chat has no pencil before its room exists; motion.md says content moves with the size
  (rule 2) and reduced motion fades at `fast` (rule 7), where this brief asked for content after
  the shape and a quick fade.

## Floating chats on every page

- In a channel a picked bot floats, as on any page. Only a bot's own full chat is swapped.
- Each page keeps its own chats, in memory until the app quits (`TeamContext`, page to chats and
  scroll). They come back at once, with nothing played again.
- Chats, the list and the rail are a plain overlay: the page's messages and composer keep their size
  and place, and a chat may cover the composer. (An earlier version moved the page aside. With two
  chats it squeezed a channel into its left third, so it was removed.)
- The row runs from the page's left margin to the rail. Two chats show in full on a normal window;
  the left fade comes only as a chat reaches that edge.
- The Bots list's search field already had the design system's focus style (1px ink, the same as the
  channel search), so its code is unchanged. A spec now holds it.
- No chat rests a few pixels past the edge. Chats that nearly fit (up to 8px over) are all there, over
  a little of the left margin; otherwise the oldest goes past by the fade's 48. A swipe ends the same
  way. The shadow under the chats fades out by the edge (`11-…-1440` whole, `11-…-1415` past it).
- Each row in the Bots list has its last message as the list first opens (`12-…`): it is read when the
  dock loads. One still on its way keeps its line and fades in; a bot with no messages has one line.
- The rail's faces overlap without a mask: each is a solid circle with a border in the pill's colour
  where it lies over the one before. Compared at 2x with the masked build, light and dark: at rest, on
  hover, opening the list, and frame by frame as faces join and leave, only edge pixels differ. Over
  dense text the ring keeps the colour the pill has over the plain page (up to 10 of 255 off).
