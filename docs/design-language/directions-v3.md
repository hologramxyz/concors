# Design language v3: Linear, Terminal, Soft

Exploration only (branch `explore/design-language-v3`, never merged). Written 2026-12-10. This round
replaces Glass, Midnight and Bright, which went the wrong way. Every look here is minimal and is held
to the ban list: no gradient or colour wash, no big or blurred shadow, glow or halo, no serif or
display font, no card inside a card, no frosted blur. References and the per-look plan are in
[references-v3.md](references-v3.md).

**Try them** in the browser build (`pnpm desktop:web:dev`): add `?design=linear`,
`?design=terminal` or `?design=soft` to the address. The choice is remembered in this browser;
`?design=off` goes back to today's look, which is also the default. A look remembered from an
earlier round (a, b, c, glass, midnight, bright) is ignored.

**Evidence.** [Comparison page](../../screens/design-language-v3/index.html) (open from disk): today
and the three looks side by side, light, dark or both; Board, the Needs you popup (question,
permission, plan) and the Supervisor page first. Screenshots in
`screens/design-language-v3/<baseline|linear|terminal|soft>/`. Walkthrough videos outside the
repository in `../design-language-videos/v3/<look>-<light|dark>.webm`.

## How it is built

All CSS in `apps/desktop/src/design/`, imported by `styles.css` in this order:

| File                                                    | What it is                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `directions.css`                                        | The shared layer: rules written once against `--dl-*` tokens. New this round: the **flat surfaces** section (every inner box becomes text or a hairline, status counts become a mark and a number) and the **ban list** section (solid tooltips, no blur, Tailwind's larger shadows capped, the two scroll fades made a hard edge). |
| `look-linear.css`, `look-terminal.css`, `look-soft.css` | One look each: sets the tokens and adds what only it has.                                                                                                                                                                                                                                                                           |
| `reduced.css`                                           | Last: reduced motion and reduced transparency win over every look.                                                                                                                                                                                                                                                                  |

Nothing applies without `data-design` on the root. Fonts: Geist and Geist Mono only, as today; the
eight bold-round fonts and their licence files are gone.

## Components touched

**None this round.** Every change is CSS on hooks the app already has. Carried over from the bold
round, unchanged: `design/exit-ghost.ts` and its one-line use in `agents/deferred-delete.tsx` (the
toast) and `agents/pending-input.tsx` (the request card), which let those two be seen leaving in a
look. Also changed: `design/direction.ts` (the names) and the capture scripts (folders, and a ban-list
scan, below).

### What was flattened, for all three looks

| Nested surface (today)                                                  | Now                                                                 |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------- |
| A Board card's filled inner line                                        | Plain text (Linear, Soft); text after a hairline (Terminal)         |
| The List's tinted group strips                                          | Plain heading, a hairline under it                                  |
| The Needs you popup's picked option (filled) and its filled letter keys | An edge on the picked row; outlined keys, the picked key in ink     |
| The request card's tinted footer strip; the machine status bar's tint   | No tint; the hairline above stays                                   |
| The Supervisor's summary: a stack of filled boxes                       | One group, its rows split by hairlines (one raised surface in Soft) |
| The sign-in notice in a chat (filled)                                   | One surface with a hairline (raised in Soft)                        |
| The yellow Needs you count pills (sidebar, lanes, under the character)  | A small warning mark and the number in the text colour              |
| The frosted label under the Supervisor's character                      | Plain text; the character itself is untouched                       |
| Tooltips (translucent, blurred)                                         | Solid                                                               |

## Linear

1. A flat neutral canvas with one white sheet inset in it; everything split by hairlines, never by
   fills or shadows.
2. Two text sizes (13 and 12), hierarchy from weight and three greys; radius 6 on controls, 8 on
   cards and menus.
3. The Board has no lane backgrounds, a card is one flat surface with a hairline ring, the selected
   row a quiet grey fill; Concors blue only for focus; quick, small motion.

| Token            | Today                         | Linear light                                                         | Linear dark                                  |
| ---------------- | ----------------------------- | -------------------------------------------------------------------- | -------------------------------------------- |
| Canvas / sidebar | `#e2e1db`                     | `#f5f5f6`                                                            | `#111113`                                    |
| Sheet            | `#eeede8`, 1px border, shadow | `#ffffff`, hairline ring, radius 8, inset 8                          | `#1b1b1f`, a cool grey lifted off the canvas |
| Text             | `#20211f` / `#65665f`         | `#1c1c1f` / `#66666e` / sidebar `#3f3f46`                            | `#ededef` / `#a3a3ab` / `#b4b4bc`            |
| Hairline         | `#d3d3cb`                     | `rgb(0 0 0 / .08)`                                                   | `rgb(255 255 255 / .08)`                     |
| Text sizes       | about eleven, 9 to 24         | 13 and 12 (titles 13 semibold)                                       | same                                         |
| Card             | 1px ring, sheet fill          | white, hairline ring, radius 8, padding 12, lanes 8 apart, no shadow | `#202024`                                    |
| Selected row     | ink 12%                       | ink 5.5% fill                                                        | white 7%                                     |
| Overlays         | ring, shadow-md               | white, hairline, `0 4px 8px / 6%`, radius 8, dialogs 10              | same, 8%                                     |
| Scrim            | black 10%, blur 4             | black 8%, no blur                                                    | black 30%                                    |
| Composer         | border, 16.9px, shadow-sm     | hairline ring, radius 8; focus: a blue hairline                      | same                                         |
| Switch           | fill moves                    | hairline track; a grey highlight slides                              | same                                         |
| Primary / accent | ink                           | ink; blue for focus only                                             | same                                         |

| Motion               | Today                 | Linear                                            |
| -------------------- | --------------------- | ------------------------------------------------- |
| Hover, press         | 150ms                 | 120ms, no press movement                          |
| Overlay enter / exit | 100 / 100ms, from 95% | 140ms from 98%, rising 4px / 100ms                |
| Row, card, message   | none                  | 140ms, rise 2px                                   |
| Pane switch          | none                  | 120ms fade                                        |
| Switch               | instant               | 160ms slide                                       |
| Working              | 2s breath             | 1.6s breath                                       |
| Completion           | none                  | a 1px success ring on the card, fading over 600ms |

## Terminal

1. One plane of black (off-white paper in light) split into areas by a visible 1px grid; no inset,
   radius 0 to 2.
2. Geist Mono for labels, lane names, counts, times and the composer; labels uppercase and spaced; a
   lane's count is a big plain number; status as small squares.
3. Selection is brackets or a 1px outline, never a fill; the composer is a prompt line with a block
   caret; motion is instant or stepped, and "working" blinks.

| Token            | Today                 | Terminal light                                                                           | Terminal dark            |
| ---------------- | --------------------- | ---------------------------------------------------------------------------------------- | ------------------------ |
| Canvas / sheet   | `#e2e1db` / `#eeede8` | one plane, paper `#f6f5f1`                                                               | one plane, `#0a0a0a`     |
| Grid line        | `#d3d3cb`             | `rgb(22 22 20 / .16)`                                                                    | `rgb(255 255 255 / .14)` |
| Text             | `#20211f` / `#65665f` | `#161614` / `#5c5b56`                                                                    | `#e6e6e1` / `#a3a39d`    |
| Radius           | 4.9px                 | 2 on controls, 0 on cards, sheet and items                                               | same                     |
| Labels           | sans                  | Geist Mono 11px uppercase, 0.08em                                                        | same                     |
| Lane counts      | 13px sans             | Geist Mono 20px, at the header's end                                                     | same                     |
| Buttons          | sans 13px             | Geist Mono 11px uppercase, 0.06em, square                                                | same                     |
| Status           | round dots            | 1px-radius squares (the Customize swatches keep their shape)                             | same                     |
| Card             | 1px ring              | a cell: 1px outline, no radius, inner line after a hairline                              | same                     |
| Board lanes      | 14px gaps             | no gaps; a grid line between columns                                                     | same                     |
| Selected         | grey fill             | sidebar: blue brackets either side; reviewed row: 1px blue outline                       | same                     |
| Overlays         | ring, shadow          | paper, 1px outline at 30% ink, no shadow, radius 2                                       | black                    |
| Composer         | rounded box           | a prompt line: no box, a rule above (blue when focused), Geist Mono, block caret in blue | same                     |
| Switch           | fill moves            | 1px outline track; a 1px ink outline steps across, no fill                               | same                     |
| Destructive red  | `oklch(.6 .2 25)`     | `oklch(.55 .2 25)` (on paper)                                                            | today's                  |
| Primary / accent | ink                   | ink; blue for focus, selection and the caret                                             | same                     |

| Motion               | Today       | Terminal                                        |
| -------------------- | ----------- | ----------------------------------------------- |
| Hover, press         | 150ms       | instant                                         |
| Overlay enter / exit | 100 / 100ms | 120ms in 3 steps, no scale / instant            |
| Row, card, message   | none        | 120ms in 3 steps                                |
| Pane switch          | none        | instant                                         |
| Switch               | instant     | 90ms in 2 steps                                 |
| Working              | 2s breath   | a blink, on and off every 1.06s                 |
| Completion           | none        | the card's outline blinks success twice (640ms) |

## Soft

1. One pale tone for the whole window; surfaces sit one step lighter with no borders; raised is a 1px
   highlight and one small shadow, pressed a faint inner shade.
2. The selected item is a solid ink pill with white text, hover and sub-selection a light pill;
   pills on every control, rounded panels (14 to 20), generous padding.
3. Dark is the same idea in charcoal, never glowing; Concors blue only for focus; gentle 200ms
   ease-out motion.

| Token                                            | Today                 | Soft light                                                  | Soft dark                                              |
| ------------------------------------------------ | --------------------- | ----------------------------------------------------------- | ------------------------------------------------------ |
| Canvas / sidebar                                 | `#e2e1db`             | `#e8e9ed`                                                   | `#1b1c20`                                              |
| Sheet                                            | `#eeede8`, border     | `#f1f2f5`, no border, radius 18, inset 10                   | `#212226`                                              |
| Raised (cards, menus, composer)                  | white or sheet        | `#f9f9fb`, `inset 0 1px 0 white 85%` + `0 2px 8px / 6%`     | `#292a2f`, `inset 0 1px 0 white 5%` + `0 2px 8px / 8%` |
| Pressed (fields, switch track, a pressed button) | none                  | `inset 0 1px 2px / 8%`                                      | same, black                                            |
| Text                                             | `#20211f` / `#65665f` | `#1c1d22` / `#5d5f68`                                       | `#ececef` / `#acaeb6`                                  |
| Selected row                                     | ink 12%               | ink pill `#1c1d22`, white text                              | light pill `#ececef`, charcoal text                    |
| Hover / sub-selection                            | ink 8%                | light pill                                                  | white 5%                                               |
| Card                                             | 1px ring              | raised, radius 14, padding 14, lanes 12 apart               | same                                                   |
| Controls                                         | radius 4.9            | pills                                                       | same                                                   |
| Overlays                                         | ring, shadow-md       | raised, radius 16, dialogs 20, no border                    | same                                                   |
| Scrim                                            | black 10%, blur 4     | `rgb(30 34 48 / .12)`, no blur                              | black 35%                                              |
| Composer                                         | border, 16.9px        | raised, radius 22; focus: pressed shade and a blue hairline | same                                                   |
| Switch                                           | fill moves            | pressed track; an ink pill slides                           | light pill                                             |
| Destructive red                                  | `oklch(.6 .2 25)`     | `oklch(.55 .2 25)`                                          | today's                                                |
| Primary / accent                                 | ink                   | ink pill; blue for focus only                               | same                                                   |

| Motion               | Today       | Soft                                                      |
| -------------------- | ----------- | --------------------------------------------------------- |
| Hover, press         | 150ms       | 180ms; a press gives to 98% with an inner shade           |
| Overlay enter / exit | 100 / 100ms | 220ms ease-out from 98%, rising 6px / 180ms               |
| Row, card, message   | none        | 220ms, rise 4px                                           |
| Pane switch          | none        | 200ms fade                                                |
| Switch               | instant     | 220ms ease-out slide                                      |
| Working              | 2s breath   | 2.2s breath                                               |
| Completion           | none        | the card settles from 98% with a 1px success ring (700ms) |

## Ban-list check

Measured on every captured screen, light and dark, by a scan in the capture
(`banProbe` in `e2e/design-language/capture.record.ts`): every visible element and its `::before`
and `::after` are checked for a gradient (two or more colours), a backdrop blur, an outer shadow
blurred over 8px or darker than 8%, and a face other than Geist or Geist Mono. The Supervisor's
character art is left out, as it must stay as it is (its body has a 1.4px blur of its own).

Result on the 24 captured screens (the 23 desktop screens; the phone screen is a separate take):

| Look                     | Gradients | Backdrop blur | Shadows over 8px or 8% | Non-Geist faces |
| ------------------------ | --------- | ------------- | ---------------------- | --------------- |
| Today (for scale)        | 19        | 11            | 52                     | 0               |
| Linear, light and dark   | 0         | 0             | 0                      | 0               |
| Terminal, light and dark | 0         | 0             | 0                      | 0               |
| Soft, light and dark     | 0         | 0             | 0                      | 0               |

The first scan found, in all three looks: tooltips with a 12px backdrop blur (today's), the composer's
pickers with Tailwind's `shadow-lg` (15px, 10%), and two scroll fades drawn as gradients (the chat's
foot, under the Supervisor's name). The shared ban-list rules now remove all of them in every look.

Checked by eye on the same screens: no card holds a filled box (the list above); no serif anywhere.

## Audit

Each look was captured on the same story, window (1440 x 900) and data as today's look, in light and
dark, with the walkthrough recorded, plus the phone screen. Results are in
`test-results/design-language-v3-checks/` (not in git).

| Look     | Contrast misses, light / dark | New or worse than today    | Reduced motion     | Reduced transparency           | Layout      | Walkthrough |
| -------- | ----------------------------- | -------------------------- | ------------------ | ------------------------------ | ----------- | ----------- |
| Today    | 368 / 15                      |                            | dialog still 100ms |                                |             | as recorded |
| Linear   | 27 / 15                       | none                       | all 0s             | sidebar, popup and reply solid | no breakage | same steps  |
| Terminal | 26 / 15                       | none                       | all 0s; no blink   | same                           | no breakage | same steps  |
| Soft     | 30 / 19                       | none (see the switch note) | all 0s             | same                           | no breakage | same steps  |

- **Switch note.** The probe flags the List / Board labels in Soft because it cannot see the sliding
  highlight behind them (a pseudo-element); the real pairs are white on ink (light) and charcoal on a
  light pill (dark), far above 4.5:1.
- **Fixed during the audit:** "No previews detected." (muted text at 70%) fell below today in all
  three dark themes (muted text lifted to `#a3a3ab`, `#a3a39d`, `#acaeb6`); the red "Delete" in menus
  on Terminal's paper and Soft's tinted surfaces (a shade darker red, light only); the picked option's
  edge was clipped (drawn inside the row now); Terminal's sidebar and List headings did not take
  uppercase (set on their inner elements); the title bar's hairline showed on the Supervisor page
  where it is meant to be hidden.
- **The one-second test.** Terminal (grid, mono, big counts, brackets) and Soft (one tone, ink-pill
  selection, raised cards, pills) are named at a glance in both themes. Linear light is (white and
  grey against today's paper). Linear dark was too close to today's near-black on the first pass; its
  sheet is now a lifted cool grey on a darker canvas, which separates it, but it is still the
  narrowest of the three: its whole idea is restraint.
- **Behaviour.** No component changed this round. The walkthrough and every capture step ran the same
  in all four looks. `pnpm format:check`, `lint`, `typecheck` and `test` (desktop 1210, mobile 251)
  pass.
- **Phone.** Nothing breaks at 390px; there the looks show through type, marks and controls.

## Costs and risks

| Look     | Risks                                                                                                                                                                                                                                                                                                                   | Mobile                                                                                     |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Linear   | The least different from today: its difference is temperature (white and grey instead of paper), flatness and plain counts. Two text sizes make greetings and titles as small as body text, which some will find too quiet.                                                                                             | Carries over as is; nothing here is desktop-only.                                          |
| Terminal | The loudest: uppercase mono labels and buttons are slower to read for long names, and a mono composer makes prose drafts feel like code. Big lane counts need room: a narrow Board shortens lane names first. Block caret (`caret-shape`) shows only where the webview supports it; elsewhere the caret is a blue line. | Mono labels and square marks carry over; uppercase buttons on 44px touch targets are fine. |
| Soft     | Depends on tone steps of about 3%: on poor screens the surfaces can merge. The ink pill is the boldest selection of the three and makes the sidebar heavier.                                                                                                                                                            | Pills and raised surfaces suit touch well.                                                 |

Shared: the two scroll fades are now a hard edge (the chat's foot, under the Supervisor's name), so a
line scrolling under the composer is cut, not faded. No fonts added; the bundle is smaller than the
bold round's by 228 KB.

## Needs more than UI (proposals, not built)

1. **A prompt glyph for Terminal's composer.** A `>` before the line would complete the prompt, but it
   is added text, so it is not built. Your call.
2. **Two sizes in Linear for every title.** The greeting and dialog titles are 13 semibold to honour
   "two sizes"; a third size (15) for page and dialog titles only would read better. Your call.
3. **Brackets as an element.** Terminal draws its selection brackets with two pseudo-elements on the
   row; a real indicator element would let them slide between rows.
4. **Real exits** for the toast and the answered card, as in the last round (the exit copy is a stand-in).
5. **Overview's card motion** runs on a fixed 200ms in script, so the looks cannot time it (as before).
6. **Status counts without a pill.** All looks turn the yellow Needs you pills into a mark and a number;
   if one wins, the component should draw that itself rather than the CSS undoing a pill.
