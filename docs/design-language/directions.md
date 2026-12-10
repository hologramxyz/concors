# Design language directions

Exploration only (branches `explore/design-language` and `explore/design-language-v2`, never
merged). Three candidate design languages built on the real app, to pick one before the full
upgrade. Written 2026-12-09; carried onto the new screens (Overview, the Needs you dialog, the
Supervisor page, Customize) on 2026-12-10, see [New screens](#new-screens).

**Try them** in the browser build (`pnpm desktop:web:dev`, or the capture build): add `?design=a`,
`?design=b` or `?design=c` to the address. The choice is remembered in this browser;
`?design=off` goes back to today's look, which is also the default.

**How it is built.** One file, `apps/desktop/src/design/directions.css`, imported by `styles.css`.
It has a shared layer of rules written against `--dl-*` tokens, then one block per direction that
sets those tokens and adds the few rules only that direction has. Nothing applies without the
`data-design` attribute. The switch is `apps/desktop/src/design/direction.ts` (with a test), called
once from `main.tsx`. Three data attributes were added as hooks for the layer, with no style or
behaviour: `data-slot="toast"` on the chat-deleted notice, `data-turn-finished` on a finished
turn's footer. Everything else uses hooks the app already had.

Evidence: [comparison page](../../screens/design-language/index.html) (open from disk), screenshots
in `screens/design-language/<baseline|a|b|c>/`, videos outside the repository in
`../design-language-videos/`. Clunk numbers refer to [audit.md](audit.md); principles to
[references.md](references.md).

## A. Quiet precision

Linear-leaning. Three body sizes and hierarchy from weight and colour; cards and overlays lifted by a
hairline ring and a soft shadow instead of a border, white cards on the paper sheet; fast, crisp
motion that never draws attention, and a completion moment that is a hairline success ring.

### Tokens, before and after

| Token                   | Today                                  | A                                                      |
| ----------------------- | -------------------------------------- | ------------------------------------------------------ |
| Base radius             | 0.375rem (4.9px)                       | 6px                                                    |
| Card radius / pad / gap | 4.9 / 9.75 / 3.25px, lanes 6.5px apart | 8 / 12 / 4px, lanes 8px apart                          |
| Card edge               | 1px `#d3d3cb` border                   | ring `rgb(0 0 0 / .07)` + `0 1px 2px rgb(0 0 0 / .05)` |
| Card fill               | sheet colour                           | `--card` white (dark `#18181a`)                        |
| Overlay edge and shadow | ring 10% (+ `shadow-md` on menus)      | ring 8% + `0 8px 24px -4px rgb(0 0 0 / .12)`           |
| Overlay / dialog radius | 6.6 / 6.8px                            | 8 / 12px                                               |
| Dialog shadow           | none                                   | `0 20px 48px -12px rgb(0 0 0 / .22)`                   |
| Scrim                   | black 10%, blur 4                      | black 6%, blur 2                                       |
| Sheet edge              | 1px border + `shadow-xs`               | ring 6% + 1px soft shadow                              |
| Borders, inputs         | opaque `#d3d3cb`                       | ink 10% / 14% (translucent hairline)                   |
| Hover / selected fill   | ink 12%; menus `oklch(.955)`           | one fill, ink 8% (menus 7%)                            |
| Composer                | 1px border, 16.9px radius, shadow-sm   | ring 8% + soft shadow, 12px; focus ring 18%            |
| Text sizes in use       | 9–24px, about eleven                   | 11, 12, 13, 14 (+15 and 18 for titles)                 |
| Chat prose              | 15 / 24px                              | 14 / 22px                                              |
| Dialog title            | 16px, 500                              | 15px, 600                                              |
| Dark surfaces           | `#111` sheet, `#1f1f1f` popover        | `#0f0f10` sheet, `#18181a` cards, `#1b1b1d` overlays   |

### Motion

| Token                         | Today                  | A                                                   |
| ----------------------------- | ---------------------- | --------------------------------------------------- |
| Hover, press, focus           | 150ms (buttons only)   | 80ms on every shared control                        |
| Overlay enter                 | 100ms, ease, scale 95% | 140ms, `cubic-bezier(.16,1,.3,1)`, 98%, rises 2–4px |
| Overlay exit                  | 100ms, ease            | 90ms, `cubic-bezier(.4,0,1,1)`, 99%                 |
| Toast enter                   | 200ms, from top 8px    | 140ms, 2px                                          |
| Row / card / message arriving | none                   | 140ms fade, rise 2px                                |
| Pane content after a switch   | none                   | 120ms fade                                          |
| Working breath                | 2s, to 45%             | 1.8s, to 55%                                        |
| Completion                    | none                   | 520ms hairline success ring fading                  |
| Press                         | 1px down               | none (colour only)                                  |

### Fixes clunk items

1 (borders become hairline rings), 2 (one elevation language), 4 (one clock), 5 (every shared
control animates its fill), 6 (sizes cut to four), 7 (card and lane spacing evened), 8 (exits on the
exit curve), 9 (dark overlays get real shadows), 12 (a completion ring), 3 partly (rows and panes
fade in).

### What it costs

- Risk: low. It removes rather than adds; smaller chat text (14px) is the one change people will
  notice and some may dislike.
- Files touched for the real upgrade: `styles.css` tokens, the shared `ui/` components, plus the
  cards that today hand-write `border bg-background` (Kanban card, request card, settings rows,
  session rows): about 15 files to move onto one Card style.
- Mobile: the shared tokens carry over (radius, borders, fills); the phone screen in
  `i1-phone-*` shows nothing breaks. Mobile keeps its own 44px touch sizes.

## B. Focused workbench

Cursor-leaning. An editor's feel: denser, flat panes split by hairlines with no shadows, small
radii, the composer as the one firm surface with a Concors-blue focus ring; state shown inline
where the work is; snappy motion spent mostly on status and streaming.

### Tokens, before and after

| Token                   | Today                         | B                                                             |
| ----------------------- | ----------------------------- | ------------------------------------------------------------- |
| Spacing step            | 0.25rem (3.25px)              | 0.23rem (2.99px): everything 8% tighter                       |
| Base radius             | 4.9px                         | 4px; cards 6, overlays 6, dialogs 8, composer 8               |
| Card radius / pad / gap | 4.9 / 9.75 / 3.25px           | 6 / 10 / 3px, lanes 6px apart                                 |
| Card edge               | 1px `#d3d3cb`                 | 1px ink 13% hairline, flat (no shadow), sheet fill            |
| Overlay shadow          | ring, sometimes `shadow-md`   | ring 14% + `0 4px 12px rgb(0 0 0 / .1)`                       |
| Sheet edge              | border + `shadow-xs`          | hairline only                                                 |
| Sidebar                 | `#e2e1db`                     | `#e7e6e0`, closer to the sheet                                |
| Composer                | border, 16.9px radius, shadow | 8px, 1px ink 20%; focus: Concors blue ring 70% + 4px halo 14% |
| Selected sidebar row    | fill                          | fill + 2px Concors blue leading edge                          |
| Text sizes              | about eleven                  | 11, 12, 13, 14 (+15, 17)                                      |
| Chat prose / composer   | 15 / 24px                     | 14 / 21px                                                     |
| Durations in footers    | sans 12px                     | mono 11px, tabular                                            |
| Dark surfaces           | `#111`                        | `#0e0e0e`, popover `#1a1a1a`                                  |

### Motion

| Token                | Today                  | B                                                                                        |
| -------------------- | ---------------------- | ---------------------------------------------------------------------------------------- |
| Hover, press, focus  | 150ms                  | 60ms                                                                                     |
| Overlay enter / exit | 100 / 100ms, scale 95% | 90 / 60ms, fade only, 1px slide, no scale                                                |
| Row / card arriving  | none                   | 90ms fade, no movement                                                                   |
| Pane content         | none                   | instant (editor tabs switch at once)                                                     |
| Working breath       | 2s, to 45%             | 1.1s, to 35%                                                                             |
| Running tool         | the breath only        | a thin Concors-blue line scans along its foot, 1.1s loop                                 |
| Completion           | none                   | 700ms success edge sweeping off a card's leading side; the footer lands in success green |

### Fixes clunk items

1 (hairlines replace opaque borders), 4, 5, 6, 7 (one denser rhythm), 9 (overlays get a shadow; panes
stay flat on purpose), 10 (running status is visible where it runs), 11 (the composer, not the
buttons, is the strongest surface), 12 (completion edge).

### What it costs

- Risk: medium. The 0.23rem spacing step tightens every rem-based size at once, which is the fastest
  way to get the density but the hardest to keep: anything sized in px stays put and the mix can
  look uneven in places. The real upgrade would set density per component instead.
- Files: tokens and `ui/`, plus `timeline-item.tsx` and `supervisor/session-*.tsx` if running status
  is to be designed properly rather than overlaid.
- Mobile: denser spacing must not reach phones (44px touch targets are kept by `mobile.css`, which
  is why `i1-phone` still looks right), so the spacing token would have to be desktop-only.

## C. Warm and alive

Concors' own, informed by the agent tools. Softer radii and more room; surfaces that float on warm,
soft shadows and lift under the pointer; gentle, springy motion; small rewarding moments when
something completes and friendlier empty states. Calm, never childish.

### Tokens, before and after

| Token                   | Today                     | C                                                             |
| ----------------------- | ------------------------- | ------------------------------------------------------------- |
| Spacing step            | 0.25rem                   | 0.27rem (3.51px): 8% roomier                                  |
| Base radius             | 4.9px                     | 9px; cards 14, overlays 12, dialogs 20, composer 18           |
| Card radius / pad / gap | 4.9 / 9.75 / 3.25px       | 14 / 16 / 6px, lanes 12px apart, lift 2px on hover            |
| Card edge               | 1px `#d3d3cb`             | warm ring `rgb(60 50 30 / .05)` + layered warm shadow         |
| Card fill               | sheet                     | warm white `#fffdf8` (dark `#1c1c1a` with a 4% top light)     |
| Overlays                | ring; sometimes shadow-md | warm ring 7% + `0 16px 40px -8px rgb(60 50 30 / .2)`          |
| Dialog shadow           | none                      | `0 32px 72px -16px rgb(60 50 30 / .3)`                        |
| Scrim                   | black 10%, blur 4         | warm `rgb(40 32 20 / .14)`, blur 6                            |
| Composer                | border, 16.9px            | 18px, warm white, floating shadow; focus adds a 4px soft halo |
| Chat/Kanban switch      | fill moves                | the selected side is a small raised pill                      |
| Text sizes              | about eleven              | 11, 12, 13, 14, 15.5 (+16, 18, 21)                            |
| Chat prose / composer   | 15 / 24px                 | 15.5 / 26px                                                   |
| Dialog title            | 16px, 500                 | 18px, 600                                                     |
| Dark surfaces           | `#111`                    | `#121211` sheet, `#1c1c1a` cards, `#20201e` overlays          |

### Motion

| Token                | Today            | C                                                                                                                                                        |
| -------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Spring               | none             | `linear()` spring, under 2% overshoot, used for every arrival                                                                                            |
| Hover, press, focus  | 150ms            | 140ms; buttons give to 97% under a press                                                                                                                 |
| Overlay enter / exit | 100 / 100ms, 95% | 320ms spring from 94%, rising 6–10px / 150ms ease-in to 97%                                                                                              |
| Row / card arriving  | none             | 360ms spring, rise 6px                                                                                                                                   |
| Pane content         | none             | 220ms fade                                                                                                                                               |
| Card hover           | `accent/40` fill | lift 2px, deeper shadow, 140ms                                                                                                                           |
| Working breath       | 2s, to 45%       | 2.6s, to 50%                                                                                                                                             |
| Completion           | none             | 900ms: a card in Done or an answered row settles from 96% with a soft success halo; a finished turn's footer rises in success green and settles to muted |
| Empty states         | static           | heading rises in; starts arrive 50ms apart; arrows lean 3px toward the pointer                                                                           |

### Fixes clunk items

1, 2, 3 (everything that appears arrives), 4, 5 (press gives, cards lift), 7, 8, 9 (dark surfaces get
a top light and real shadows), 12 (the clearest completion moments of the three), 13 (switch is a
raised pill), and the friendliness the team asked for in empty states.

### What it costs

- Risk: medium. Motion is the most visible of the three; it needs the full upgrade's discipline
  (a short list of moments that move, and everything else still) or it tips into busy. Roomier
  spacing shows less on screen at once, which dense users will feel.
- Files: tokens and `ui/`, a shared Card, and the empty-state components (`supervisor/quick-actions`,
  the chat start screen) for the arrivals.
- Mobile: radii and shadows carry over and suit touch; the spacing step should stay desktop-only as in
  B (mobile has its own sizes). Springs are cheap (CSS `linear()`, supported by the Mac webview).

## Needs more than UI (proposals, not built)

1. **Toast exit.** The chat-deleted notice unmounts at once, so no direction can animate it leaving.
   It needs the component to keep it mounted for the exit (a shared Toast, as in clunk 14, which
   would also give it a place that doesn't cover the pane header).
2. **Streaming text.** New words appear in chunks with no softening. A per-chunk fade needs the
   message renderer to wrap new text, a component change.
3. **Answered cards leaving.** A submitted answer removes its card at once; a direction can only
   celebrate what arrives (the answered row), not what leaves. Keeping the card for its exit needs a
   component change.
4. **Sliding indicators.** The Chat/Kanban switch and the tab strip would read better with a fill
   that slides between options; that needs one indicator element per control.
5. **Kanban cards moving between lanes.** Today a card disappears from one lane and appears in the
   next (which the directions animate as an arrival). A true move (FLIP) needs the board to keep
   track of card positions. The new Overview now does this (`supervisor/card-motion.ts`), with its
   own fixed 200ms and curve in script, so no direction can retune it: see proposal 7.
6. **Density as a per-component token.** B and C change the global spacing step to show the idea
   quickly; the real upgrade should set density per surface instead.
7. **Overview's card motion on the direction's clock.** `card-motion.ts` animates Overview's rows
   and cards with `CARD_MOTION_MS = 200` and fixed curves, through the Web Animations API, so CSS
   tokens cannot reach it. Reading its duration and curves from the `--dl-*` tokens (or the real
   upgrade's motion tokens) would let each look time its cards like everything else. A code change
   in a feature file, so not built: the directions leave Overview's cards to the app.
8. **The Needs you dialog sliding between items.** It already slides with the app's own motion;
   the same applies as for 7.

## Audit of each direction

Each look was captured on the same story, window (1440 x 900) and data as today's look, in light
and dark, plus the phone screen. Every screen was reviewed by eye. Two automatic checks ran in the
same pass (`e2e/design-language/capture.record.ts`):

- **Contrast.** Every visible text node on every key screen, measured against the colour actually
  painted behind it, against 4.5:1 (3:1 for large text). A "miss" is a text below that.
- **Reduced motion.** With `prefers-reduced-motion: reduce`, the computed duration of an opening
  dialog, an arriving row, a button's transition and the four `--dl-dur-*` tokens.

| Look  | Contrast misses, light / dark | New misses over today | Reduced motion                                        |
| ----- | ----------------------------- | --------------------- | ----------------------------------------------------- |
| Today | 247 / 13                      |                       | Dialog still animates 100ms, buttons transition 150ms |
| A     | 203 / 13                      | None                  | All 0s                                                |
| B     | 31 / 13                       | None                  | All 0s                                                |
| C     | 203 / 13                      | None                  | All 0s                                                |

The 13 dark misses are the same text in every look (status colours on dark), so they belong to the
palette, not to a direction. Light misses are almost all muted text on grey fills, so the lighter a
look's fills, the fewer it has; B's are the lightest.

### A. Quiet precision

- Layout: no breakage on any screen, light or dark; the phone screen is unchanged in layout.
- Contrast: no new miss. The "now" age on a selected sidebar row goes from 3.52 to 3.84:1, still a
  miss but better than today.
- Nothing needed fixing.

### B. Focused workbench

- Layout: no breakage. Two things were fixed in the audit:
  1. The Concors-blue selected edge doubled on a workspace row (the row and its button both matched).
     The edge now skips `[data-workspace-row] [aria-current]`.
  2. The light raised fill (hover, selected option, `--accent`) went 9% → 6% → 4% of ink: at 9% a
     selected option's description fell to 4.17:1 and at 6% to 4.43:1, both below today. At 4% it
     reads, and B has the fewest misses of the three.
- Contrast: no new miss; the warning "High usage" in the sidebar goes from 3.34 to 3.52:1.
- The tighter spacing step leaves every line intact at the capture size: no wrapped actions, no
  clipped labels.

### C. Warm and alive

- Layout: one fix. Kanban card actions ("Allow once", "Decline", "Open chat", "Ask …") wrapped to a
  second line with 16px card padding and a 0.27rem step; 14px and 0.26rem keep them on one line.
- Contrast: no new miss. One existing miss moves a little: the red "Delete" menu item, 4.38:1 on
  today's white menu, is 4.31:1 on C's warm menu surface (`#fffdf8`). Fixing it means a darker
  destructive red, which is a palette change for every look, so it is left as it is.
- The lift on hover and the springy dialog both stay inside their boxes; nothing jumps neighbours.

## New screens

On `explore/design-language-v2`, from `feat/supervisor-customize`: the same three looks, carried over
as they are (`directions.css`, the `?design=` switch and the two hooks), on the screens that branch
added. Three hooks the layer used on the prototype are gone there, and their rules now hang on what
replaced them, still at the system level:

| Was (prototype)          | Now                                                                          |
| ------------------------ | ---------------------------------------------------------------------------- |
| `data-session-row`       | `[data-sidebar-row] > button` (sidebar), `[data-overview-card="row"]` (List) |
| `data-session-worked`    | `[data-overview-age]` (B sets ages in mono)                                  |
| `data-supervisor-switch` | `[data-overview-switch]` (List / Board)                                      |

Two more adaptations, both in the shared layer:

- Board cards draw their edge as a ring (a box-shadow), not a border, so the card's edge token now
  goes into its shadow; otherwise a direction's shadow would wipe the edge out (B's flat cards lost
  theirs).
- Overview's rows and cards are left out of the layer's arrival animation: the app now moves them
  itself (`card-motion.ts`), and two arrivals on one card would fight. Proposal 7 is how a direction
  would time them.

Captured: twelve new screens (Overview List and Board; the Needs you dialog with a question and an
option picked, a permission, a plan; the Supervisor page with its character and top fade, and with a
turn running; Customize; the sidebar with the Supervisor row, its count and grouped rows; a
workspace / chat row with Ask; the activity row during a turn; a split being resized), plus the
earlier key screens that still exist, for today's look, A, B and C, light and dark, and the phone
screen. The scene is seeded through the protocol by `e2e/design-language/scene.ts`, the same for
every look, in a fake home folder. The prototype's first-run, bot dialog and Kanban screens have no
counterpart on this branch: the Board and the Needs you dialog replace f and g, and the folder
dialog replaces the bot dialog as d2.

### What each look does to them

|                        | A Quiet precision                                                                                 | B Focused workbench                                                                                                                          | C Warm and alive                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Overview List          | Rows tighter on three text sizes; hover fills fade on A's 80ms clock                              | Densest: rows 8% tighter, ages in mono; borders become 13% hairlines                                                                         | Rows roomier and rounder; the List / Board switch's selected side is a raised pill with a warm shadow                              |
| Overview Board         | White cards with a hairline ring and a soft shadow on the paper sheet, lanes 8px apart            | Flat cards on the sheet with only a hairline, lanes 6px apart, more cards per screen                                                         | Warm white cards (`#fffdf8`), 14px padding, larger radius, soft warm shadows, lanes 12px apart; a card lifts 2px under the pointer |
| Needs you dialog       | Hairline ring and soft shadow, 6px radius, enters in 140ms from 98% on A's curve; a lighter scrim | Fade only, no scale, 90ms in and 60ms out; a light scrim with no blur, so the board stays readable behind it; the picked choice on a 4% fill | Springs in from 96% over 320ms, larger radius, warm shadow, a soft blurred scrim; buttons give on press                            |
| Supervisor page        | Chat prose at 14/22 on A's four text sizes; the composer on a hairline ring and a soft shadow     | Prose at 14/21; the composer is the one firm surface, with a Concors-blue focus ring; "Working" breathes faster                              | Prose roomier; the composer floats on a soft warm shadow; a finished turn's footer rises in success green                          |
| Customize Supervisor   | Same dialog language as above; the board and swatches keep their own look                         | Same as its other dialogs: flat, hairline, fast                                                                                              | Same as its other dialogs: springy, soft, warm                                                                                     |
| Sidebar                | Rows on A's radius and clock; the needs-you count and character untouched                         | The selected row gets a 2px Concors-blue leading edge (not on workspace rows); rows tighter                                                  | Rows roomier and rounder; new rows rise in                                                                                         |
| Activity row and split | Activity rows fade in; the split handle unchanged                                                 | Running tools get a thin blue scan line at their foot; panes switch at once                                                                  | Activity rows rise in on the spring; panes fade in                                                                                 |

The avatar, its gradient and the Customize board are left as they are in every look: they are the
Supervisor's own character, not system surfaces.

### Audit on the new screens

| Look  | Contrast misses, light / dark | New misses over today                             | Reduced motion                                        | Layout      |
| ----- | ----------------------------- | ------------------------------------------------- | ----------------------------------------------------- | ----------- |
| Today | 368 / 15                      |                                                   | Dialog still animates 100ms, buttons transition 150ms |             |
| A     | 283 / 15                      | None                                              | All 0s                                                | No breakage |
| B     | 56 / 15                       | None (after the fix below)                        | All 0s                                                | No breakage |
| C     | 282 / 15                      | None; "Delete" 4.38 → 4.31:1, as on the prototype | All 0s                                                | No breakage |

- B's picked choice in the question dialog: "Recommended" and its description read 4.43:1 on the
  6% fill the v2 copy started from; with Part 1's 4% fill they read as today does.
- Behaviour: the walkthrough (Overview, the dialog answered, the Supervisor page, Customize, switching
  chats, a turn finishing) and every capture step ran the same in all four looks, and the shared
  component, Overview, Needs you and Supervisor specs pass with the layer present.
