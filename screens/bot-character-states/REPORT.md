# Character states for customized bots

Test-only. Nothing in the app, daemon, protocol or package changed. Issues are reported here, not fixed.

- Test page: `e2e/harness/character-states.tsx`, which draws `SupervisorCharacter` from the installed
  package (0.1.0) with the app's own stylesheet and theme. `e2e/harness/task-adapter.ts` is a copy of the
  handoff's task adapter.
- Spec: `e2e/character-states.gpu.ts`. Config: `playwright.character-states.config.ts`, opt-in and not part
  of the default runs.
- Run: `pnpm exec playwright test --config playwright.character-states.config.ts` (about 9 minutes). It
  writes the pictures and recordings to this folder and the raw measurements to
  `test-results/character-states/`.
- Environment: full Chromium (`channel: "chromium"`, headless, `--ignore-gpu-blocklist`). WebGL is drawn by
  "ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max)" at device pixel ratio 2. The display ran at 60 Hz, so
  16.7 ms is a full-speed frame. Run on 2026-12-04.
- The pictures and recordings are not committed, like the earlier `screens/` folders on this branch; only
  this report is.

## Sizes

These are the avatar sizes the bots prototype uses today, read from the code:

| Where                      | Size     | Source                                                                                                                            |
| -------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Sidebar row                | **13px** | `nav.tsx` gives `BotIcon` the class `size-4`, which is 1rem at the desktop's 13px root. The test page measures it in the browser. |
| Bot page header            | 20px     | `bot-header.tsx`, `BotTitle`: `size-[20px]`                                                                                       |
| Floating Supervisor avatar | 40px     | `bot-header.tsx`, `BotHeader`: `size-[40px]`                                                                                      |
| Customize dialog board     | 200px    | `bot-dialog.tsx`                                                                                                                  |

The checks run at the sidebar size (13px) and at 200px. The small-sizes pictures use 13, 20 and 40px.

## Looks

There is one look per body. Every colour appears once, every face at least once, and each material in four
looks.

| #   | Body         | Colour     | Material | Face          |
| --- | ------------ | ---------- | -------- | ------------- |
| 1   | supervisor   | yellow     | Flat     | face-01       |
| 2   | twin-capsule | stone      | Glass    | face-02       |
| 3   | clover       | olive      | Fur      | face-03       |
| 4   | dome         | terracotta | Flat     | face-04       |
| 5   | bear         | blue       | Glass    | face-05       |
| 6   | pebble       | sky        | Fur      | face-cheeky   |
| 7   | ghost        | pink       | Flat     | face-starry   |
| 8   | tufts        | lime       | Glass    | face-goofy    |
| 9   | flame        | orange     | Fur      | face-pleading |
| 10  | quatrefoil   | violet     | Flat     | face-cheeky   |
| 11  | bomb         | red        | Glass    | face-starry   |
| 12  | spark        | green      | Fur      | face-goofy    |

## Checks

Each check covers all 12 looks at 13px and at 200px, 24 characters on screen together. Checks ran in the
light theme. The pictures ran in light and dark, and every test, both themes included, watched the console.

| Check                                                                 | Result                                      | Notes                                                                                                         |
| --------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Every state draws (material status `ready`)                           | Pass                                        | All 14 states for all 24 characters                                                                           |
| Reports the state it was given (`data-state` and accessible name)     | Pass the first time; **Fail on a replay**   | See issue 1                                                                                                   |
| No console errors or warnings                                         | Pass                                        | 0 messages in all 15 tests                                                                                    |
| Each persistent state differs from idle, with motion on               | **Fail, 2 of 240**                          | Attentive with the Cheeky face. See issue 5                                                                   |
| Each persistent state keeps moving over 5 s, with motion on           | Pass                                        | 0 characters still                                                                                            |
| One-shots land where the docs say                                     | Pass                                        | Success lands in Idle, Surprised in the previous state (Happy here), Recovering in Working                    |
| Changing body, colour, material or face mid-state does not restart it | Pass, **except Success with a body change** | See issue 2. Every one-shot settled exactly once and landed correctly. Persistent states never changed state. |
| Ten quick changes (60 ms apart) end on the last                       | Pass                                        | All 24 end on Needs input. No Idle shows in between, and no frame matches the first-frame (default) face.     |
| Reduced motion: each state holds one still pose                       | **Fail, 1 of 264**                          | No body redraws at all. See issue 7                                                                           |
| Reduced motion: each still pose differs from idle                     | **Fail, 4 of 240**                          | Planning. See issue 4                                                                                         |
| Reduced motion: one-shots still land                                  | Pass, with a marginal timing                | See issue 6                                                                                                   |
| Out of view: stops drawing and resumes                                | Pass                                        | Frame loop 56 fps → 0 → 59. 0 body draws while out of view. Eyes freeze, then move again.                     |
| Concors status sequence through the adapter                           | Pass (matches the adapter)                  | Shown: attentive, working, needsInput, working, success → idle, working, error. See issue 3                   |

How "differs" and "holds" are measured: the test reads every drawn eye element's geometry, in the 240-unit
design frame, as numbers.

- **Differs from idle:** the typical (median) sample is more than 1 unit from every idle sample of the same
  character. With reduced motion, the threshold is 0.5 units between the held poses.
- **Holds one pose:** at least 70% of samples taken over 3 s are within 0.1 units of one another. Blinks
  account for the rest.

## Timings

**One-shot durations** (state set → `onSettle`) were the same at both sizes and for all looks:

| One-shot   | Docs     | Motion on      | Reduced motion                        |
| ---------- | -------- | -------------- | ------------------------------------- |
| Success    | 1,630 ms | 1,618–1,623 ms | 1,618–1,622 ms                        |
| Surprised  | 1,220 ms | 1,219–1,223 ms | 1,584–1,587 ms (docs: at least 1,600) |
| Recovering | 1,620 ms | 1,625–1,630 ms | 1,615–1,618 ms                        |

**Sixteen bots at 13px** (the app's bot limit), each in a different state. Each row is measured over 5 s.

| Materials                     | Body motion | Frame interval mean / p95 | Main thread per frame (all 16) | Body redraws per bot |
| ----------------------------- | ----------- | ------------------------- | ------------------------------ | -------------------- |
| All Flat                      | on          | 21.4 / 23.8 ms            | 2.66 ms                        | 46.7 /s              |
| All Glass                     | on          | 24.1 / 26.6 ms            | 3.68 ms                        | 40.7 /s              |
| All Fur                       | on          | 16.7 / 18.2 ms            | 6.81 ms                        | 21.7 /s              |
| Mixed (4 per material plus 4) | on          | 19.2 / 22.2 ms            | 4.47 ms                        | 35.6 /s              |
| All Flat                      | off         | 16.7 / 19.2 ms            | 2.94 ms                        | 0 /s                 |
| All Glass                     | off         | 16.6 / 17.2 ms            | 2.82 ms                        | 0 /s                 |
| All Fur                       | off         | 16.6 / 19.1 ms            | 2.81 ms                        | 1.1 /s               |
| Mixed                         | off         | 16.6 / 19.2 ms            | 3.03 ms                        | 0.4 /s               |

**Recordings**, from the page's screencast:

- The three status sequences were captured at 59.7 fps (1,524 frames in 25.5 s, longest gap 35–42 ms).
- `sixteen-bots` was captured at 53.3 fps.
- All were written as 60 fps H.264 video.

## Issues

1. **A one-shot played again reports the wrong state.**
   - What happens: the second time the same character plays Success, Surprised or Recovering, `data-state`
     and the accessible name show the landing state at once. During Success it says "Bot, idle", during
     Surprised or Recovering "Bot, working".
   - What is fine: the animation plays just as the first time (the eye movement range is about 30 units
     both times), and `onSettle` fires on time.
   - Scope: all 12 looks, at 13px and 200px, all three one-shots, light theme. The first play is correct.
   - Where: the test "a one-shot played again reports itself again" (72 of 72 replays wrong).
   - Impact: assistive technology announces the wrong state, and anything reading `data-state` misses the
     reaction. A bot that finishes two tasks hits this on the second.
2. **A body change during Success lands it about 0.27 s late.**
   - What happens: changing the body 0.5 s into Success delayed its landing by 263–283 ms, on all 24
     characters, in all three runs.
   - It is not a restart: it settled once and landed in Idle.
   - The same body change during Surprised or Recovering, which came later and used the same bodies, was on
     time (within 31 ms). Colour, material and face changes were on time everywhere (within 33 ms).
   - Likely cause (inferred, not profiled): Success is where those bodies are drawn on the page for the
     first time. Building their surfaces holds up the character clock, so the one-shot runs long. The docs
     say a one-shot lands "at the same moment it would have".
   - Where: the test "changing the look mid-state does not restart it". Light theme, 13px and 200px.
3. **"interrupted" after "failed" shows Error, not Waiting.**
   - The docs' mapping turns `interrupted` into `waiting.started`. But the adapter keeps errors sticky, so
     an activity event cannot replace a failure: an interrupted run that had failed keeps showing Error.
   - This is the adapter working as written. Which one is right is a product decision.
   - Where: `status-sequence-flat.mp4`, `status-sequence-glass.mp4` and `status-sequence-fur.mp4` from about
     22.5 s, where the caption reads "status: interrupted" and the character shows Error. Light theme,
     200px and 13px.
4. **With reduced motion, Planning looks like Idle for two faces.**
   - The held Planning pose is 0.06–0.08 units from the held Idle pose for Supervisor/face-01 and
     Dome/face-04, at both sizes. The next-closest state is Reading on Dome, at 0.6. With motion on,
     Planning is clearly different (at least 1.66 units).
   - Where: the reduced-motion test, light theme. No picture was taken with reduced motion on.
5. **Attentive is close to Idle with the Cheeky face.**
   - Quatrefoil/Cheeky at 200px is 0.75 units from Idle, and Pebble/Cheeky at 13px 0.86. Every other look
     and state is at least 1.1 units away (Attentive at least 1.0).
   - Where: `contact-sheet-light.png` and `contact-sheet-dark.png`, Idle and Attentive columns, rows
     "pebble · sky · Fur · face cheeky" and "quatrefoil · violet · Flat · face cheeky".
6. **With reduced motion, Surprised lands just under the documented 1.6 s.**
   - It landed after 1,584–1,587 ms in the final run, and 1,597–1,603 ms in two earlier runs. That is
     within about one frame of "at least 1.6 s". Low impact.
   - Where: all 24 characters, light theme.
7. **With reduced motion, Waiting on Bomb/Starry at 13px holds its pose 60% of the time.**
   - Every other look and state holds at least 70%; this one was 60% in both runs. It is probably extra
     blinks or glances. There were still no body redraws. Low impact.
8. **At the sidebar's 13px, states are hard to tell apart.**
   - The eyes are one or two pixels across. Idle, Working, Needs input and Error read almost the same at
     13px, and only from 20px do the faces start to differ.
   - Where: `small-sizes-light.png` and `small-sizes-dark.png`, the "13" columns. The same shows in
     `sixteen-bots.mp4`.
9. **Sixteen moving bodies slow the page below 60 fps.**
   - With body motion on, all Flat ran at 47 fps (21.4 ms) and all Glass at 41 fps (24.1 ms). Mixed and
     Fur held 52–60 fps.
   - With body motion off, every set held 60 fps with almost no body redraws. The handoff's performance
     notes recommend body motion off for dense lists like the sidebar.
   - Where: the "sixteen bots" test, light theme, 13px.
10. **`getStats().status` stays "loading" after the character is ready.**
    - In the first exploration run, the handle's stats reported `status: "loading"` for at least 2.8 s
      while the element's `data-material-status` was "ready", and fps and strands were already filled in.
    - It affects review tooling only. The app does not use the handle.

Caveat for the contact sheets: each character was frozen (`paused`) after its entrance. A few cells caught
a blink, so they show closed lids rather than the state's pose: light Ghost/Starry Idle; dark Clover/face-03
Attentive, Tufts/Goofy Reading and Spark/Goofy Error. These are not issues.

## Files

All in `screens/bot-character-states/`:

- `contact-sheet-light.png`, `contact-sheet-dark.png`: the 12 looks by the 14 states at 96px. Body motion
  is off and each character is frozen after its entrance; one-shots are frozen 0.6 s in.
- `small-sizes-light.png`, `small-sizes-dark.png`: the 12 looks at 13, 20 and 40px, in Idle, Working,
  Needs input and Error.
- `status-sequence-flat.mp4`, `status-sequence-glass.mp4`, `status-sequence-fur.mp4`: one look each at
  200px and 13px side by side, captioned with the current status. The looks are 1 (Flat), 5 (Glass) and
  6 (Fur). The statuses play idle 0 s, starting 2 s, working 4.5 s, needs_input 7.5 s, working 11 s,
  done 13.5 s, working 16.5 s, failed 19 s, interrupted 22.5 s.
- `sixteen-bots.mp4`: 16 bots at 13px, mixed materials, each captioned with its starting state, over 8 s.
