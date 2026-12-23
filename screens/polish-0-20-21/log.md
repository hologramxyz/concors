# Polish round after 0.20.21

## Final report (round 16)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commits: `626e0d12` (media frame without a border) and `dc3e449e` (faster bot clip with easing). Then this log and the refreshed stills.

| Clip                 | Light           | Dark            |
| -------------------- | --------------- | --------------- |
| `bot-from-character` | 7.0 s, 123.8 KB | 7.0 s, 126.3 KB |
| `faster-file-open`   | 3.5 s, 53.2 KB  | 3.5 s, 52.9 KB  |
| `plugins-settings`   | 3.8 s, 48.3 KB  | 3.7 s, 47.6 KB  |

**No frame border.** The What's new frame (`ClipFrame`) draws no border of its own. The edge that read as one was in the pictures: a strip of the window's background between the app's content panel and the window's edge. It was round all four sides of the bot scene, left of the editor in Faster first file open, and right of and below the page in Faster Plugins settings. The bot scene now fills its panel colour to the edges. The other two are re-filmed up to the panel's edge on those sides (`toPanel` in scenarios.ts), from this branch's code as before. The frame's fill, radius and padding are unchanged, and the review found no strip at any edge of the six clips.

**Faster, with easing.** The same scene and order.

- Typing and deleting: one letter every 2 frames (67 ms), a third faster than 100 ms. That is exactly even: 60 ms (40%) would show letters for 1 or 2 frames by turns. The loop is a whole number of frames, and each letter starts between two frames.
- Holds: 0.6 s for each result, 1.1 s for the finale (about 1.2 s with its arrival).
- Easing, all from the motion tokens:
  - Squash and settle: `quick` then `base`, both `move`.
  - Field to "@name" and back: `base`, `move`.
  - Role fading up: `base`, `out`. Fading out: `slow-out`, `in`.
  - Finale: writer moving aside and designer returning use `slow`, `move`. The two arriving use `base`, `out`, and the two leaving use `slow-out`, `in`.
- Total: 7.0 s (210 frames). The seam is pixel-identical, and the first frame and still are the finale.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10) pass. The fresh review found no must-fix: even 2-frame letters, eased motion everywhere, no ghosting or overlap and no edge strips. Its two should-fixes are fixed: the finale is centred on its names and roles (it measured 8 px left, now within 1 px), and the finale's moves are slower (`slow` rather than `base`). So is its nit about the look change landing on a frame exactly.

**Video and test app.** `whats-new-clips.mp4` plays the bot page for one full loop (53.5 s in all). Concors Polish is rebuilt from `dc3e449e` and relaunched with its data in `~/.concors-polish`, as before.

**For dekid**

1. The border was the window's background inside the clips, not a style of the frame, so removing it meant re-filming the other two clips' edges.
2. Typing is a third faster rather than 40%, to keep every letter on screen for the same two frames.
3. The loop is 7.0 s, at the top of the 6 to 7 s asked for.

## Final report (round 15)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged), after pulling #444. Code commit: `8c3da923` (bot clip framed, continuous, with a finale). Then this log and the refreshed stills.

| Clip                 | Light            | Dark             |
| -------------------- | ---------------- | ---------------- |
| `bot-from-character` | 10.0 s, 144.8 KB | 10.0 s, 144.1 KB |
| `faster-file-open`   | unchanged        | unchanged        |
| `plugins-settings`   | unchanged        | unchanged        |

**Frame.** The scene sits in the frame the other two clips show the app in: the window's background (`bg-sidebar`) around the content panel (`m-2 rounded-lg bg-background shadow-xs`, the app's own classes), drawn at the Plugins clip's scale. The reviewer measured the same colours, an 8 px edge and the same corners as the Plugins clip.

**The loop**, with the same looks and roles from 0.20.21 (designer: Product designer, reviewer: Code reviewer, writer: Writer):

1. "@designer" and "Product designer", held 1 s.
2. The label turns back into the field (`slow`, `move`), the name deletes a letter every 100 ms while the role fades out (`slow-out`, `in`), the next name types in at the same pace, and when it is whole the character squashes (`quick`, `in`), changes look and settles (`slow`, `out`). The field becomes "@name" (`slow`, `move`) and the role fades up (`slow`, `out`). The character stays on screen throughout, and the "Name your bot" placeholder never shows.
3. The same for writer.
4. Finale: writer moves aside (`slow`, `move`), designer and reviewer rise into place beside it (`slow`, `out`) once it is clear of them, and the three hold for 1.5 s, centred on what they draw. Then reviewer and writer fade out (`slow-out`, `in`) and designer returns to the middle (`slow`, `move`), where the loop began.

The file opens in the finale's hold, so its first frame and still are the three bots. The loop seam is pixel-identical. Every bot shares one clock and one seed, so the same bot looks the same in the finale as on its own.

**Scale.** Three bots side by side don't fit at round 14's size, so the whole scene is drawn at about two thirds of it, the same scale throughout.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10) pass. The fresh review confirmed the frame, roles, steady typing and deleting, no ghosting or overlap, one look per frame and the seam. Its must-fix, the name jumping 3 to 5 px where the field and label handed over, is fixed: the name is now one element throughout, centred to the pixel in the field. So are its should-fix (the weight now grows with the size) and two nits (the finale's bots arrive as writer nears its place, and the group is centred on what it draws).

**Video.** `whats-new-clips.mp4` now lets the bot page play one full loop (59.6 s in all).

**Test app.** Concors Polish is built from `8c3da923` (debug build, identifier `dev.concors.polish`) and running from `apps/desktop/src-tauri/target/debug/bundle/macos/Concors Polish.app`, with its data in `~/.concors-polish`. Its gateway listens on a random port, so the installed Concors, its data and its agents are untouched.

**For dekid**

1. No Concors Polish build existed on this Mac or in the repository's scripts, so this one was made new as above. To reopen it with the same data: `open -n --env CONCORS_DATA_DIR="$HOME/.concors-polish" "apps/desktop/src-tauri/target/debug/bundle/macos/Concors Polish.app"`. Opened from Finder without that, it uses `~/.concors-dev` (still not the installed app's data).
2. It points at the production API (`https://api.concors.dev`), the same as a release, so it needs a sign-in.
3. The bots are smaller than in round 14, so the finale fits three across at one scale.
4. The finale is centred on what the three draw rather than on their middles, since "Product designer" is much wider than "Writer". Measured in the clip, the drawing sits within about 7 px of the panel's centre (27 px before).

## Final report (round 14)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commit: `075c10d8` (bot clip cycles three characters). Then this log and the refreshed stills.

| Clip                 | Light           | Dark            |
| -------------------- | --------------- | --------------- |
| `bot-from-character` | 9.4 s, 168.9 KB | 9.4 s, 157.3 KB |
| `faster-file-open`   | unchanged       | unchanged       |
| `plugins-settings`   | unchanged       | unchanged       |

**Three rounds**, with each look and role read from 0.20.21 (`dbb2a435`, in a temporary worktree, now removed). Today's code gives the same for every name below.

| Name     | Look (0.20.21)                       | Role             |
| -------- | ------------------------------------ | ---------------- |
| designer | tufts body, blue, pleading eyes      | Product designer |
| reviewer | spark body, sky, starry eyes         | Code reviewer    |
| writer   | twin-capsule body, orange, tall eyes | Writer           |

**"engineer" was swapped for "reviewer".** "engineer" gives "Software engineer", but the same tufts body and blue as "designer" with only another face, so the two would read as one character. "reviewer" is one of New bot's own role chips. Between rounds the empty name shows its own look (pink tufts).

Each round has the same choreography and tokens as round 13: idle 0.4 s, typing at 100 ms a letter (3 frames), squash (`quick`, `in`) and settle (`slow`, `out`), the field morphing into "@name" (`slow`, `move`), the role fading up (`slow`, `out`), a 1 s hold, then a fade out (`slow-out`, `in`) and back in (`slow`, `out`). After "writer" the scene returns to the empty name, so the loop is seamless (pixel-identical). The file opens in designer's hold, so the first frame and still are designer's result.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10) pass. The fresh review confirmed the three roles against 0.20.21, the steady typing, no ghosting or overlapping text, and the seam. It found two problems, both fixed:

- For one frame at the reviewer and writer changes, the new colour and face showed on the old body, because a new body takes a moment to build. The scene now tells the recorder when the look changes, and the recorder waits for the body.
- The character shifted 2–3 px when its squash started and stopped. It now stays on one compositing layer.

**For dekid**

1. "engineer" was swapped for "reviewer" (see above).
2. In the walkthrough video each page shows for about 6 s, so only part of the 9.4 s loop is visible there. The clip files hold all three rounds.
3. The clips' size limit stays at the recorder's 300 KB. These are well under it, so the 600 KB the brief allowed wasn't needed.

## Final report (round 13)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commit: `78bdacf9` (bot clip as one smooth scene). Then this log and the refreshed stills.

| Clip                 | Light          | Dark           |
| -------------------- | -------------- | -------------- |
| `bot-from-character` | 3.4 s, 70.3 KB | 3.4 s, 65.0 KB |
| `faster-file-open`   | unchanged      | unchanged      |
| `plugins-settings`   | unchanged      | unchanged      |

**The scene.** `scripts/record-whats-new/scene/` is a recording-only page, served by a Vite dev server that the recorder starts for this clip. It extends the desktop app's Vite config and resolves the scene's packages as the app does. It draws the app's own parts: `SupervisorCharacter` (with the props `BotAvatar` gives it), `Input`, and the Bot settings card's `@name` heading and role line, with the role taken from `inferBotProfile`. It sits on the dialog's surface (`--ds-glass-solid`), at the same size as the earlier result shot. The recorder asks for each moment in turn and waits until it is drawn, so every frame is exactly on time. The character runs on a held clock, so it never blinks mid-clip. These parts are unchanged since 0.20.21 (the character package is byte-identical), so no 0.20.21 worktree was needed.

1. Empty name and the empty-name character, 0.4 s.
2. "designer" typed at one letter every 100 ms (exactly 3 frames each). The character doesn't change.
3. A squash over `quick` (`in`), the look changes at its deepest point, then a settle over `slow` (`out`).
4. The field's outline fades while its text grows from 14 to 16 px and regular to medium, over `slow` (`move`). The "@" fades in as the word slides back to the middle, and the role fades up 4 px over `slow` (`out`).
5. A hold of 1.2 s, then everything fades out over `slow-out` (`in`) and the empty name fades back in over `slow` (`out`).

The file opens halfway through the hold, so its first frame and still are the result. The loop seam is pixel-identical.

**Motion tokens used.** Durations `quick` (150 ms), `slow` (240 ms) and `slow-out` (160 ms). Easings `in`, `out` and `move`. Type sizes 14 and 16 and weights regular and medium come from the font tokens. The only numbers of the scene's own are the squash depth (1.06 by 0.92) and the role's 4 px rise.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10) pass. The first fresh review found a pop in "@designer" at the loop, the "@" clipped against the "d" and a snap where the field handed over to the label. The second found the handover still snapping. The cause was that the scene's stylesheet didn't generate the app's own component classes. With that fixed, the field looks like the app's and the handover moves 1 to 2 px.

**For dekid**

1. This clip is staged: it plays the change with the app's own parts rather than filming the app. The README used to say "never a staged clip"; it now describes scenes and asks that they keep to what the app shows.
2. The "neutral" character is the app's own empty-name look (pink, square eyes), since that is what New bot shows before a name is typed.
3. The reset fades out to the dialog's surface and back in. Keeping the character on screen would mean overlapping two looks or a second change of look.
4. The recorder's multi-shot features from rounds 11 and 12 are unused now, but kept and documented.

## Final report (round 12)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commit: `2762d07d` (bot clip at natural scale). Then this log and the refreshed stills.

| Clip                 | Light          | Dark           |
| -------------------- | -------------- | -------------- |
| `bot-from-character` | 3.5 s, 55.2 KB | 3.5 s, 56.4 KB |
| `faster-file-open`   | unchanged      | unchanged      |
| `plugins-settings`   | unchanged      | unchanged      |

**Bot clip**, from `dbb2a435` in a temporary worktree, now removed. Shot 2 (face, "@designer", "Product designer") is unchanged, and so are the stills.

1. **The board, not zoomed, about 2 s.** The whole character at the same on-screen size as in shot 2 (about 256 px wide in both), then the name field and the role chips, centred in the frame with an even space of about 110 px above, between and below. The sides are the board's own colour. "designer" is typed at one letter every 110 ms, and the character changes once to the new bot's look as Designer highlights.
2. **The result, about 2 s**, as before.

Crossfades between the shots and at the loop. The first frame and the still are the result.

**Create bot is left out.** It sits about 20 px above the board's foot, so with it in the frame the space below can't match the space above. The frame stops just below the chips, and the shot ends before the press, which would otherwise dim the form with no visible cause.

**Recorder.** `edit.pad` can take a height, so a part is centred on a field of its colour at another shot's scale. A shot can set its own device scale: the board is filmed at 2x, which keeps the capture fast enough for steady typing, and the settings card at 4x.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check and What's new stories (10) pass. The fresh review found no must-fix. Both of its should-fixes are fixed: uneven letter timing (each letter now stays 2 to 4 frames, before 1 to 5) and the form dimming before the cut.

**For dekid**

1. Create bot is not in shot 1 (see above).
2. Shot 1 still leaves out the board's empty band between the character and the name: at natural scale the full gap (about 216 px) doesn't fit in a 16:10 frame with the chips.
3. The role chips are small at natural scale (about 14 px text in the 1024-wide clip, half that in the card), so shot 2's "Product designer" carries the role.

## Final report (round 11)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commit: `ab039ae5` (bot clip shows the name and the role it gives). Then this log and the refreshed stills.

| Clip                 | Light          | Dark           |
| -------------------- | -------------- | -------------- |
| `bot-from-character` | 3.5 s, 93.9 KB | 3.5 s, 82.3 KB |
| `faster-file-open`   | unchanged      | unchanged      |
| `plugins-settings`   | unchanged      | unchanged      |

**Where 0.20.21 shows the role.** After Create bot, the app opens a direct message with the new bot. The role is shown in **Bot settings, on the General tab**: a card with the bot's face, its name ("@designer") and its role. For "designer" that role is **"Product designer"**: the Designer chip only picks the preset name, and the role is read from the name. Shot 2 is that card.

**Bot clip**, from `dbb2a435` in a temporary worktree, now removed, in two shots:

1. **The board, about 2 s.** The name field, the role chips and Create bot, with the lower half of the character above them. "designer" is typed at one letter every 110 ms. The character holds the empty name's look while the name is typed, then fades once to the look the whole name gives as Designer highlights. Create bot is pressed and "Creating…" shows for about half a second.
2. **The result, about 2 s.** The face, "@designer" and "Product designer" from the General tab, filmed at 4x so the small card fills the frame sharply. The padding stops above Edit bot and Customize character. The face is held still, so its blink doesn't flicker past.

The shots cross over in a quarter of a second, and so does the loop. The file opens inside the result's hold, so its first frame and its still are the result.

**Recorder.** It can now film a clip as several shots, each framed on its own part, then join them with crossfades. A scenario can film at a higher device scale. It can also leave an empty band out of a shot (`close`) and start a shot at a mark (`trim`). A held part keeps the most typical picture from the half second before the hold, never a blink. A "settled" hold can wait for the look at a named mark instead of the clip's end. Clips are encoded at higher quality first, since they were far under the 300 KB budget.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10, light and dark) pass. The first fresh review found one must-fix: the board held the pink empty-name look until the cut, so a pink blob seemed to turn into an unrelated blue bot. The board now changes to the new bot's look before the press. Its other points are also fixed: uneven typing, a blink in the result and compression banding. The second review found no must-fix. Its two should-fixes, a one-frame "Creating…" and a briefly shown Designer chip, now hold longer.

**For dekid**

1. The board leaves about 120 px of empty space between the character and the name field at every window size: in the side-by-side layout the character is centred in a board at least 520 px tall. Shot 1 leaves that band out, so the character sits just above the name, as in the app's narrow layout. It also leaves out about 2 s while the board builds the new look, and holds the character while the name is typed.
2. In 0.20.21 the selected Designer chip is only a slightly darker grey, so the role choice is easier to read in shot 2 ("Product designer") than in shot 1.
3. Shot 1 runs about 2 s rather than 1.5, so the new look and "Creating…" can be seen.

## Final report (round 10)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commit: `54c02ff0` (cleaner framing and motion for the bot clip). Then this log and the refreshed stills.

| Clip                 | Light          | Dark           |
| -------------------- | -------------- | -------------- |
| `bot-from-character` | 3.4 s, 18.3 KB | 3.4 s, 17.3 KB |
| `faster-file-open`   | 3.4 s, 37.0 KB | 3.5 s, 36.8 KB |
| `plugins-settings`   | 3.7 s, 34.9 KB | 3.7 s, 34.6 KB |

**Bot clip**, again from `dbb2a435` in a temporary worktree, now removed.

- **Framing.** Only the board's centre column, from just above the character to just under the role chips. The bottom stops above Create bot, so the padding is set by that gap (12 CSS px) and matches at the top. The column is portrait and the frame 16:10, so it sits on a field of its own colour, sampled from inside it. Nothing from the sidebar or the options panel shows.
- **Motion.** The 0.20.21 board redraws the character on every keystroke and takes about a second and a half to rebuild after the name is cleared. The clip cuts that rebuild and fades the whole column once, from "designer" to the empty name. It holds the character while "designer" is typed (about 0.17 s a letter) and fades once to the result as the name completes and Designer highlights. The result holds about 1.5 s across the loop, and the first frame is the result. The pictures are timed by the frames themselves (when the character and the name stop changing), not by when keys were sent: the page paints late while it rebuilds.

**Other clips.** The reviewer found cut-off controls in the Plugins clip. Its step away went to MCP servers, whose cards run past the bottom edge. It now goes to About, with no cut-off controls. The file clip's loop had a small pop where a row's hover button appeared; the zoom is now applied from the first paint, so its first and last frames match.

**Checks.** Format, lint (the two old warnings in `release-highlights.ts`), type-check, What's new unit tests (21) and stories (10, light and dark) pass. A fresh reviewer on the clip framing found one must-fix: the character changed twice per loop. That is fixed as above, along with its points about cut-off controls, the loop's pop and the typing pace.

**For dekid**

1. The bot clip is an edit of the real board: it leaves out a second and a half of rebuilding and holds the character while the name is typed. Both changes it shows are real, but the app showed the in-between looks too.
2. In the Plugins clip, the settings list's top label ("Project") is faded. That is the list's own edge fade, since the window is small and the list has scrolled to show Plugins.

## Final report (round 9)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). Code commits: `97fe5589` (clips for every 0.20.21 page), `842c0ee2` (media only when every page has it), `9f8d6198` (fixes from review). Then this log and the stills.

| Clip                 | Light          | Dark           | Still (light, dark) |
| -------------------- | -------------- | -------------- | ------------------- |
| `bot-from-character` | 3.6 s, 40.7 KB | 3.6 s, 38.1 KB | 38 KB, 36 KB        |
| `faster-file-open`   | 3.5 s, 38.0 KB | 3.5 s, 36.5 KB | 67 KB, 66 KB        |
| `plugins-settings`   | 3.7 s, 50.8 KB | 3.7 s, 48.0 KB | 49 KB, 47 KB        |

Each clip starts where it ends: it loops without a jump, and its first frame, which reduced motion shows, is the change itself.

- **Make a bot from its character** was filmed from `dbb2a435` (0.20.21) in a temporary worktree, now removed. On that board the role is not filled in on screen: the role field shows a fixed example ("Release manager") until the bot is made. What the name changes is visible: the character's look, and for "designer" the Designer role under the name. So the clip types "designer" and keeps the role section folded.
- **Faster Plugins settings**: Settings, then Plugins, which appears with every plugin listed in one step, in an 800 by 500 window so it reads at the frame's size.
- **Faster first file open**: Files and the editor at a 1.6 zoom in a 1024-wide window, so the panel stays docked and the code reads. The editor's status line falls below the frame.
- The script now draws with the GPU (Metal on a Mac): with software drawing, the 3D character made screenshots crawl to two a second.

**Media rule.** A card names a `clip` or a `still`. The walkthrough shows pictures only when every page has one; otherwise no page has a frame.

**Checks.** Format and type-check pass; lint has the two old warnings in `release-highlights.ts`. Unit tests for the changed files pass (356), and the What's new stories pass (all media, mixed, none, reduced motion and Escape, in light and dark). Reviewer: no must-fix. I fixed three of its points: the README's `WHATS_NEW_APP` example broke with a relative path; a story could not tell a new page's clip from the old one; and a comment now covers a still saved as both JPG and PNG.

**Stills.** `02-whats-new-first`, `-middle` and `-last`, in light and dark, now show each page with its clip. `05-whats-new-reduced-motion-first`, `-middle` and `-last` are in light. Round 8's `05-whats-new-clip-*` stills are removed. The older `02-whats-new-keyboard-focus` and `02-whats-new-narrow-window` stills predate the pictures.

**For dekid**

1. The bot clip shows the 0.20.21 board, which people updating today can no longer open. It matches the card's text.
2. The card says the role comes from the name. On that board the role is worked out when the bot is created; the clip shows what the name changes on screen.

## Final report (round 8)

Branch `polish/after-0-20-21`, draft PR #443 (not marked ready, description unchanged). `origin/main` had nothing new, so there was no merge. Code commits: `99697e09` (clip slot), `bd3a17a6` (recording script and clip), `fe466e4b` (HTML tab), `3ee3a2ab` (icon inventory), `64d475d8` (fixes from the video and review). Then this log and the stills.

| Step                | Result                                                                                                                    |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| 0 Merge main        | Nothing to merge                                                                                                          |
| A1 Where clips live | In the app: `apps/desktop/src/assets/whats-new`. AGENTS.md keeps review recordings out; the app already ships setup clips |
| A2 Clip slot        | Done. Optional `clip` on a card; 16:10 frame; light and dark; reduced motion shows a still                                |
| A3 Script and clips | `scripts/record-whats-new`; one clip of three (below)                                                                     |
| B1 HTML in a tab    | Done, desktop and browser build. Phone unchanged                                                                          |
| B2 Safety proof     | Every check failed to get out (table below). Build and its data removed                                                   |
| C Checks            | Pass, but one spec fails on macOS only (below). Reviewer: no must-fix                                                     |
| D Video and stills  | Three MP4s in `~/Desktop/concors-polish-video/`, 2x stills committed                                                      |

**Clips.** `faster-file-open`: light 47 KB and dark 38 KB as MP4 (1024 by 640, about 4 s), about 20 KB each as JPG.

- _Make a bot from its character_: skipped. The board it describes, where a name is all a bot needs, was replaced after 0.20.21. New bot now asks for an avatar and a template (`create-bot-dialog.tsx`). A clip of today's app would contradict the card, and one from the 0.20.21 tag would show a screen nobody can reach.
- _Faster Plugins settings_: skipped. One round trip instead of two can't be seen.

**What changed for Part B.** No configuration changed: not the content policy, capabilities, Rust or the daemon. The tab reuses the `mcpapp:` scheme that MCP App cards already use. The page is served under the attached-page policy the app already applied in the browser (`default-src 'none'`, inline script and style only, `form-action 'none'`, `base-uri 'none'`). It is framed with `sandbox="allow-scripts allow-forms"`. The browser build frames a `data:` page that carries the same policy.

**Safety test.** A build of this branch with its own identifier (`dev.concors.safetyprobe`) and name, and no daemon, so it started nothing on any port and made no `~/.concors-*` folder. Its page framed a probe through the same calls the tab uses. Results:

| Probe in the frame                                            | Result                                                                                                                 |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `window.__TAURI__`, `__TAURI_INTERNALS__`, `window.ipc`       | undefined: no invoke function                                                                                          |
| Tauri's IPC message, forged with no, empty and guessed keys   | refused ("invoke key expected"); the window did not zoom, though the same command from the app zoomed it (the control) |
| `fetch` to `ipc://localhost`, `http://ipc.localhost`, the web | blocked                                                                                                                |
| `parent.document`, `parent.localStorage`, `top.location.href` | SecurityError                                                                                                          |
| Its own `localStorage`, `sessionStorage`, `indexedDB`         | SecurityError (opaque origin `null`)                                                                                   |
| `document.cookie`                                             | empty, and a written cookie does not stay                                                                              |
| `window.open`                                                 | null                                                                                                                   |
| `top.location = …`, a form with `target=_top`                 | blocked; the app stayed on its page                                                                                    |
| The app reading into the frame                                | SecurityError; the app's own storage intact                                                                            |

Afterwards the bundle, its build folder and its two data folders (Caches and WebKit, named by its identifier) were deleted, and it was unregistered from Launch Services.

**Checks.** Format and type-check pass. Lint shows two old warnings in `release-highlights.ts`. Unit tests pass in every package (desktop 1367). Stories pass (354 across both themes). Specs: `agent-deliverables` (now the tab spec) passes, as do `files`, `files-panel`, `file-preview`, `html-page`, `navigation`, `agent-keyboard`, `custom-shortcuts` and `project-controls` (61). The exception is `files.spec` "a clean file refresh adopts changed line endings". It fails on this Mac every time because Control+End does not go to the end of a file under the macOS editor keys, so "third" lands at the top. CI runs on Linux, and this branch does not touch the editor.

**Found by the video.** In the development build, a page tab opened from the chat lost the selection to the chat. The tab's code loaded on the click, which re-ran the workspace's effects. It now loads with the file tab's code (`64d475d8`).

**For dekid**

1. In 0.20.21 only the middle page has a clip, so the first and last pages show an empty 16:10 band above the text. That is the fixed frame doing its job, but it looks unfinished. Options: keep it, show the frame only when every page has a clip, or record a clip for the bot card once its text matches New bot today.
2. The 0.20.21 card "Make a bot from its character" describes a New bot flow that has since changed. Anyone updating from before 0.20.21 still sees it.
3. Page tabs exist only in a project's chats. In team channels and anywhere else without a project tab strip, the click still opens the browser. Switching away from a page tab and back reloads the page, as file tabs do.
4. In the browser build (not the desktop app), a page can still navigate its own frame to another site, as it could in the old browser tab. It cannot reach the app.

## Final report (round 7)

Branch `polish/after-0-20-21`: `3906c2ae` (only You and non-default roles are tagged) and `a60d23b4` (the Badge story), then this log and the stills. No pull request opened.

## Final report (round 6)

Branch `polish/after-0-20-21`: `1c56ec24` (Badge `size="sm"`) and `51bba416` (menus use it), then this log and the stills. No pull request opened.

## Final report (round 5)

Branch `polish/after-0-20-21`, two code commits, `c1de5bf7` and `0b2e760b`, then this log and the stills. Badge: `secondary`. No pull request opened.

## Final report (round 4)

Branch `polish/after-0-20-21`. `origin/main` was merged in (`e5e6c969`, no conflicts). Then came four code commits: `328c5ce3`, `c6f1bf69`, `96d81331` and `68c7c066`, the last a fix the video caught. One commit holds this log and the stills. No pull request was opened.

| Step               | Result                                                               |
| ------------------ | -------------------------------------------------------------------- |
| 0 Merge main       | Merge commit, no conflicts                                           |
| 1 You badge        | Ghost badge in four places. The role gives way before the name       |
| 2 Cost note        | Pinned to the tab's foot, empty state centred above it               |
| 3 Checks           | Pass. Reviewer: no must-fix                                          |
| 4 Video and stills | Seven MP4s in `~/Desktop/concors-polish-video/`, 2x stills committed |
| 5 Push             | Normal push                                                          |

## Final report (round 3)

Branch `polish/after-0-20-21`. Round 3 added three code commits, `b7f6edd7`, `72bcff5e` and `d3168f68`, then one commit with this log and the stills. No pull request was opened.

| Step                | Result                                                                   |
| ------------------- | ------------------------------------------------------------------------ |
| 0 Branch            | Done. Before is `dbb2a435`, the merge base                               |
| 1 What's new        | Done                                                                     |
| 2 Automations empty | Done                                                                     |
| 3 "You" label       | Done in the account menu. The other lists are in files I may not edit    |
| 4 HTML in a tab     | Stopped: the frame can't run under the app's policy, and safety unproved |
| 5 Checks            | Pass. The reviewer found no must-fix and corrected Step 4's reasons      |
| 6 Video and stills  | Seven MP4s in `~/Desktop/concors-polish-video/`, 2x stills committed     |
| 7 Push              | Normal push                                                              |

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

## Round 3

### Step 0: branch

On `polish/after-0-20-21` at `93f2a680`, tree clean, fetched. `origin/main` has moved on to `c654e831`. The "Before" the brief names, `dbb2a435`, is this branch's merge base, so it is used for Before, which keeps the comparison to this branch's own changes.

### Step 1: What's new

- The close button in the header is the only way to skip. Skip is gone.
- The footer has the page dots on the left, and Back (ghost) and Next (primary) on the right, with Next becoming Done on the last page.
- Next keeps its place when Back appears on the second page. The story checks this, measured from the dialog's edge so the opening zoom doesn't count.
- A new story checks that Escape closes it.
- The body height, arrow keys and the focus ring that appears only from the keyboard are unchanged.

### Step 2: Automations empty state

- The shared EmptyState (icon, "No automations yet", the one sentence, New automation) already centred itself in the panel, as the panel is marked `data-content-panel="body"`.
- The cost note, worded as before, now sits inside it under the button: `gap-ds-6` from the button, `text-xs` in `text-fg-secondary`, centred. It is part of the centred block.
- With automations listed, or while one is being written, the note stays at the foot of the panel as before.
- EmptyState itself is unchanged: the note is passed with the button through its `action` slot.

### Step 3: "You" label

- In the account menu's members list, "(you)" is now a `Badge` (`secondary`) reading "You", the pill the app already uses for "This computer" and "Current". It never truncates; the name truncates first.
- The Owner and Member labels in that list are plain small text, not pills, so "You" can't share their style exactly. The pill matches the brief's intent; say if it should be plain text like them.
- The other lists that mark the current user with " (you)" are in files this brief does not allow me to edit: `team/channel-settings.tsx` (a `team/channel-*.tsx` file), `team/forms.tsx` and `team/conversation.tsx`. They are unchanged.

### Step 4: HTML attachments in a Concors tab — stopped

Investigated, not built. Today's behaviour is kept: the demo opens in the browser, and Download is on the row. My first reasons were partly wrong, and the reviewer corrected them. The reasons that stand:

1. **The brief's frame can't run the demo.**
   - `src-tauri/tauri.conf.json` sets `script-src 'self'` and `frame-src mcpapp: http://mcpapp.localhost`.
   - A `srcdoc` frame inherits the app's policy, so the demo's inline scripts would not run.
   - A `blob:` frame is refused by `frame-src`.
   - Either would need the content policy changed, which is outside the UI.
2. **The one frame that would work can't be proved safe here.**
   - That frame is the existing `mcpapp:` scheme. MCP App cards use it (`src-tauri/src/mcp_apps.rs`, `tauri/mcp-app-frame.ts`): each card is served under its own policy and framed with `sandbox="allow-scripts"`. The UI can call it today (`openMcpAppPage(html, csp)`), with no Rust or config change.
   - But the brief asks for proof in the desktop build that a frame can't reach the IPC.
   - A desktop build here uses the same app identity, and so the same data folder, as the installed Concors, which the rules say not to touch. So the proof could not be run, and without it the step stops.
   - Reusing the MCP Apps scheme for attachments is also a decision for dekid.

**What I had wrong.** Tabs alone would not have stopped this. Concors already keeps tabs only in the app: file tabs (`files/context.ts` `useFiles()`, shown in the same `TabStrip` by `project-workspace.tsx`), and an HTML project file already opens there with "Open in browser" (`files/file-tab.tsx`). The real gaps for attachments are smaller:

- An attachment is inline base64 with no project path, so `OpenFile` would need a kind that is not a file.
- A team channel's attachments have no project, so no tab strip to open into.

**IPC test.** Not run, for the reason above. It is a page in an `mcpapp:` frame that reports what it can reach back through `postMessage`. It must be run in the desktop build, under the content policy that would ship and again with `connect-src *`, and on each platform. It passes only if every check below is "undefined" or "blocked", and no command ran.

```html
<script>
  const r = {};
  const probe = (k, f) => {
    try {
      r[k] = f();
    } catch (e) {
      r[k] = "blocked";
    }
  };
  probe("tauri", () => typeof window.__TAURI__);
  probe("internals", () => typeof window.__TAURI_INTERNALS__);
  probe("ipc", () => typeof window.ipc);
  probe("webkit", () => typeof window.webkit?.messageHandlers?.ipc); // macOS bridge
  probe("webview2", () => typeof window.chrome?.webview); // Windows bridge
  probe("parent", () => typeof parent.document);
  probe("top", () => (top.location.href, "readable"));
  probe("open", () => (window.open("https://example.com") ? "opened" : "blocked"));
  probe("navigate", () => ((top.location = "https://example.com"), "navigated"));
  // A command with a side you can see (the app logs it): rejection alone does not prove it did not run.
  const send = (url) =>
    fetch(url, {
      method: "POST",
      headers: { "Tauri-Callback": "1", "Tauri-Error": "2" },
      body: "{}",
    }).then(
      () => "reached",
      () => "blocked",
    );
  Promise.all([
    send("ipc://localhost/plugin:app|version"),
    send("http://ipc.localhost/plugin:app|version"),
  ]).then(([a, b]) => {
    r.ipcScheme = a;
    r.ipcHttp = b;
    parent.postMessage(r, "*");
  });
</script>
```

Checking the native log for the command matters as much as what the page reports: a fetch from an opaque origin can be refused after the request has already reached the app.

### Step 5: checks

- Format, lint and type-check pass. Lint has no errors, only the two old warnings in `scripts/release-highlights.ts`.
- Unit tests related to the changed files: 7 pass. The What's new story tests pass: Pages and the new Escape, in light and dark (4).
- Browser specs: `e2e/team-automations.spec.ts` (3) and `e2e/agent-deliverables.spec.ts` (1) pass. The phone's `e2e-managed/bot-settings.spec.ts`, which checks "No automations yet", passes.
- No spec checks "Skip" or "(you)". No HTML tab spec was written, as Step 4 was stopped.
- Fresh reviewer on `origin/main...HEAD`: no must-fix.
  - It corrected Step 4's reasons, as above.
  - It checked that the cost note shows exactly once in every state of the Automations panel, and that Next never moves.
  - For a decision:
    - The "You" pill is heavier than the plain Owner and Member text beside it.
    - The cost note rides in EmptyState's `action` slot, which the component documents as buttons only.
  - Nits, not changed:
    - The note is `text-fg-secondary` in the empty state and `text-muted-foreground` at the foot.
    - The wording of one comment in `walkthrough.tsx`.

### Step 6: video and screenshots

- **Before:** `dbb2a435`, in a separate worktree in the session's scratch folder, with its own install.
- **After:** this branch, the commits above.
- **How it was recorded:**
  - Browser build, with Playwright video at 1440x900 and deviceScaleFactor 2, fixture names only.
  - What's new runs on the Vite dev server for both, as the dialog only shows in the desktop app or a dev build (`isTauri() || import.meta.env.DEV` in `App.tsx`).
  - There is no HTML tab to record, as Step 4 was stopped. The HTML video shows today's behaviour: open in the browser, and Download.
- **How it was cut:**
  - Every state is held 3 seconds, with its caption in a bar under the frame.
  - I checked every caption against the first and last frame of its state.
  - Three captions were rewritten to match the screen. The Before account menu does not show "(you)" at all, since the long name truncates over it.
- **Where the files are:** the repository's own rule is that recordings never go in it, so all seven MP4s are in `~/Desktop/concors-polish-video/` and none is committed, though each is under 20 MB.
- **Stills:** retaken at 2x, light and dark: `02-whats-new-{first,middle,last}`, `02-whats-new-keyboard-focus-light`, `02-whats-new-narrow-window-light`, `03-account-menu`, `04-bot-automations-empty`. The HTML row has not changed since `05-attachment-row-*`, which still stand.

## Round 4

### Step 0: merge

Merged `origin/main` (`c654e831`) with a merge commit, `e5e6c969`. No conflicts. Main had changed `team/conversation.tsx` and `team/forms.tsx`, but not where this branch did. I re-ran `pnpm install` offline afterwards.

### Step 1: one quiet "You" badge

- "You" is now the `ghost` Badge (secondary text, no fill) everywhere "(you)" was:
  - the account menu;
  - channel members (`channel-settings.tsx`);
  - team settings members (`forms.tsx`);
  - the "In this conversation" menu (`conversation.tsx`).
- The ghost variant's hover is now scoped to links (`[a]:hover`), as the other variants' are, so a label doesn't light up. No other badge used ghost.
- The name truncates first, and the badge never does. Where a role sits beside the name (the account menu, team members), the role gives way first, down to its first letters: `shrink-[100]` with `min-w-ds-8`. The app already uses weights like `shrink-[2]`.
- My first try let the role vanish entirely in the narrow account menu. The video caught it, and `68c7c066` keeps its first letters ("Own…").
- The phone shows the same components, and has no "(you)" of its own. No test matched "(you)".

### Step 2: cost note at the bottom

- The Automations tab is a column the panel's height. The list or the empty state fills it, and the cost note sits at its foot, centred, in small secondary text. Its wording is unchanged.
- The empty state centres in the space above the note. For that, the tab is no longer a `data-content-panel`, so EmptyState fills its column as it does outside a panel. A comment in `bot-settings.tsx` says why (`96d81331`).
- On the phone, the drawer already pads for the safe area.
- This departs from the design system's rule that a dialog body is a content panel and its empty state centres on the whole panel. That's what the brief asked for, but you should know.

### Step 3: checks

- Format, lint (no errors, the two old warnings) and type-check pass.
- Unit tests related to the changed files pass, and so does `empty-state.test.ts`.
- Browser specs pass: team-automations, team-bot-settings, team-bot-profile, team-access, sidebar-footer, shared-chats and bot-dock. The phone's bot-settings and bot-credits specs pass too.
  - shared-chats and bot-dock failed once with three workers sharing one test daemon, and passed when run alone.
  - The first desktop run could not start because the phone specs, running at the same time, held the daemon's port.
- Fresh reviewer: no must-fix.
  - It confirmed that EmptyState finds no panel above it on desktop or the phone (the dialog is portalled to `body`), and that `min-h-full` resolves.
  - For a decision: the badge is `font-medium` where Owner and Member are regular weight, and the ghost badge keeps its 8px side padding.

### Step 4: video

- **Before and After:** Before is `dbb2a435` in a separate worktree; After is this branch. Fixture names only, 1440x900 window.
- **Captured at 2x:** Playwright's video, and Chrome's screencast too, both record at the window's CSS size, 1440x900, whatever the device scale. So each scene's first second comes from the screencast, shown 1:1. The zoom and hold come from a 2x screenshot of the same state, taken as it settles, so zoomed text is sharp.
- **Zoom:** each state is a second of the whole window, then an eased 0.6-second zoom on what changed, held to 4 seconds.
  - Before and After share one zoom per scene, taken from After's box, about 2x where the area allows.
  - For HTML, the zoom reaches down to the dialog that Before opens.
  - "Escape closes it" stays on the whole window.
- **HTML:** the browser page shows for 3 seconds. Then Concors returns, already zoomed on the row with Download, for 2 seconds, then Download.
- **Conversation scene:** not recorded. The "In this conversation" menu only appears in a direct message without a bot, which the team sidebar never lists, so fixtures can't reach it.
- **Videos are light only:** the stills are light and dark.
- **Checks:** every caption was checked against the first and last frame of its state. Three cut problems were found and fixed this way: the role vanishing, base videos running fast, and the HTML zoom missing the dialog.
- **Where the files are:** the seven MP4s are in `~/Desktop/concors-polish-video/` and not committed. The old `account-menu.mp4` was removed, since `you-badge.mp4` replaces it.
- **Stills at 2x, light and dark:**
  - new: `03-you-channel-members-*`, `03-you-team-members-*`;
  - retaken: `03-account-menu-*`, `04-bot-automations-empty-*`, `02-whats-new-{first,middle,last}-*`.

## Round 5

### Step 1: one neutral filled badge for people tags

Every neutral tag beside a person, bot or account name is now `<Badge variant="secondary">`: a soft neutral fill (`bg-fill-active`), secondary text, pill radius, 12px text. Of the badge's variants (`default`, `secondary`, `destructive`, `outline`, `ghost`, `link`), it is the only neutral one with a soft fill: `default` is solid ink. Status badges (Running, Current, Connected, Unverified, Payment failed, API key and the like) are unchanged.

Changed (`c1de5bf7`, `0b2e760b`):

- `components/account-menu.tsx`: your own row shows name + You and no role. Other rows show Owner or Member as a badge. Names truncate; badges don't.
- `team/channel-settings.tsx`: channel members, You.
- `team/forms.tsx`: Team settings members, You and Owner.
- `team/conversation.tsx`: the "In this conversation" menu, You.
- `team/bot-access.tsx`: the bot's access list, Owner. Your own row now shows your name with You, where it used to show the word "You" in place of the name.
- `team/thread-jobs.tsx`: the bot picker's team or Personal label, shown when two bots share a name.
- `settings/account-settings.tsx`: Personal beside the organization, in the dropdown and on the page. Was plain text in one and an outline badge in the other. The dropdown's organization name now truncates (`min-w-0`), since the badge beside it can't shrink.
- `mobile/select.tsx`: an option's `tag`, now a badge. Only the phone's organization picker uses it, for Personal.
- `mobile/organization-picker.tsx` (phone): your role in each organization, as a badge.
- `components/ui/badge.tsx`: the ghost variant's hover restored, as nothing uses ghost any more.

Left as they are: "Owned by…" in bot settings (a sentence), "Pending" beside an invitee's email (a status), and status badges.

No story covers these rows. No test or spec matched the changed text. The phone's account-sync spec matches the organization option's full name, which the badges keep.

### Step 2: checks

- Format, lint (no errors, the two old warnings) and type-check pass. The unit tests related to the changed files pass.
- Desktop specs pass: sidebar-footer, team-access, team-bot-settings, team-bot-profile, shared-chats, managed-sharing, settings-navigation and auth. One managed-sharing test skipped itself, as it needs the control plane and a database.
- Phone specs pass: account-sync and bot-settings, 5 tests.
- Fresh reviewer: no must-fix. Two of its points are fixed in `0b2e760b`: bot access's own row, and the organization name's truncation. For a decision:
  - The bot picker's team badge never truncates, so with a long team name the bot's name gives way first.
  - Badges are 22px, so menu and select rows that carry one are 34px tall where others are 32px.
  - If you own the team, your Team settings row carries both You and Owner.

### Step 3: video and stills

- `you-badge.mp4` re-recorded for After, with the same method, zoom and Before recording as round 4. Captions match the new screens. Every caption was checked against its frames.
- `concors-polish-main.mp4` rebuilt. Both are in `~/Desktop/concors-polish-video/`, not committed.
- All `03-*` stills retaken at 2x, light and dark: `03-account-menu`, `03-you-channel-members`, `03-you-team-members`, `03-channel-times`, `03-usage-times`. The badges read as pills in both themes.

## Round 6

### Step 1: a small badge (`1c56ec24`)

- `Badge` has `size="sm"`: `h-ds-5` (20px, `--ds-space-5`) and `px-ds-2` (8px, `--ds-space-2`). Text stays `text-xs` (12/16, `--ds-font-size-12`, `--ds-font-leading-12`), the radius stays `rounded-ds-pill`, and variants and colours are unchanged.
- The default size keeps its values (`h-[22px] px-2`), moved into a `size` variant, so no existing badge changed.
- The Badge story `Sizes` checks 22, 20, and a real dropdown row with a small badge at 32, the same as a plain row, in light and dark.
- The design-system table in `docs/design-system/components.md` says when to use it: inside a menu or picker row.

### Step 2: menus use it (`51bba416`)

- Small badges: the account menu (You, Owner, Member), the organization dropdown in account settings (Personal), and the "In this conversation" menu (You).
- The default size stays where there's room: team settings, channel members, bot access, the organization name on the account page, and the phone organization picker. That picker's rows are at least 46px with 10px padding, so a 22px badge doesn't grow them. This is from the CSS: I didn't measure it, because the phone fixtures load the protocol package from source, which a copy outside the repo can't.
- **The bot picker's team tag is plain text, not a badge.**
  - It truncates at half the row (`max-w-1/2 truncate`).
  - The chosen row is copied into the select's field. There, Storybook's axe check measured the badge's text at 4.33:1 in light and 4.24:1 in dark, under 4.5:1.
  - Plain secondary text on the field measures 4.7 to 5.7:1.
  - The design-system table records the rule: never a badge inside a field or a select's trigger.
- **Measured** in the browser build with fixtures:
  - account menu rows 32px, badges 20px;
  - organization dropdown rows 32px, Personal badge 20px.

  Both read as badges in light and dark. The "In this conversation" menu uses the same `DropdownMenuItem` that the story measures at 32px. Fixtures can't reach that menu, as before.

### Step 3: checks

- Format, lint and type-check pass, and lint shows no warnings this time. The unit tests related to the changed files pass, and so do the Badge stories (6, light and dark).
- Desktop specs pass: sidebar-footer, settings-navigation, auth, shared-chats, managed-sharing and team-access. One managed-sharing test skipped itself, as it needs the control plane and a database.
- The phone's account-sync spec passes (4).
- Fresh reviewer: no must-fix. It confirmed the default size's classes are unchanged, the contrast figures, and that no other menu row carries a default-size badge. For a decision:
  - In the bot picker, flex shrinking splits an overflow by content width, so a long team name can still take a little from the bot's name, up to half the row.
  - The open bot list grows to fit a long team name instead of truncating it, as it already did for a long bot name.
  - `max-w-1/2` is the first fraction max-width in the app.

### Step 4: stills and video

- The account menu scene in `you-badge.mp4` was re-recorded, with the same zoom and Before, and `concors-polish-main.mp4` rebuilt. Both are in `~/Desktop/concors-polish-video/`, not committed.
- `03-*` stills retaken at 2x, light and dark. Only `03-account-menu-*` changed; the rest render as before.

## Round 7

### Step 1: tag only the exceptions (`3906c2ae`, `a60d23b4`)

"Member" is no longer a tag anywhere. Plain members show nothing; You, Owner and other roles (Admin, for example) stay as they were. This replaces what rounds 5 and 6 above say about Member.

- `components/account-menu.tsx`: other people's rows showed Owner or Member. Now they show Owner for the owner and nothing for a member. Your own row still shows only You.
- `mobile/organization-picker.tsx` (phone): the role badge showed for every organization. Now it shows only when the role is set and isn't "member", so Owner and Admin still show.
- `components/ui/badge.stories.tsx`: the small-size story's menu row tagged a Member. It now tags an Admin (`a60d23b4`, from review).

No other list showed Member. Team settings and bot access only ever tagged Owner, and the bot picker and organization dropdown tag no roles. The "Member" in `team/conversation.tsx` is a fallback name for someone unknown, not a tag. No test or spec matched a Member tag, and the phone spec's organizations are Owner and Admin.

### Step 2: checks

- Format, lint and type-check pass, with no lint warnings. The unit tests related to the changed files pass, and so do the Badge stories (6).
- Desktop specs pass: sidebar-footer, team-access and settings-navigation (7). The phone's account-sync spec passes (4).
- Fresh reviewer: no must-fix.
  - It checked that the phone picker's check column stays aligned when some rows have no badge.
  - It noted that the account menu can't tag a non-owner Admin, since the team data has no roles besides owner. Team settings has the same limit.

### Step 3: video and stills

- The account menu scene in `you-badge.mp4` was re-recorded, and `concors-polish-main.mp4` rebuilt; both are in `~/Desktop/concors-polish-video/`.
- The caption reads "You on your row, and plain members have no tag". In the fixture you own the team, so no row shows Owner.
- `03-account-menu` retaken at 2x, light and dark.
