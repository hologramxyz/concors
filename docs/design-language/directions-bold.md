# Bold design language: Glass, Midnight studio, Bright workbench

Exploration only (branch `explore/design-language-bold`, never merged). Written 2026-12-10. This
round replaces looks A, B and C, which could not be told apart: they changed radius, spacing and
shadow, which is polish. These three change the palette, the surfaces, the type and the motion, so
each can be named in a second. References and the moves taken from them are in
[references-bold.md](references-bold.md).

**Try them** in the browser build (`pnpm desktop:web:dev`): add `?design=glass`, `?design=midnight`
or `?design=bright` to the address. The choice is remembered in this browser; `?design=off` goes back
to today's look, which is also the default. A look remembered from the last round (a, b, c) is
ignored.

**Evidence.** [Comparison page](../../screens/design-language-bold/index.html) (open from disk):
today and the three looks side by side for every screen, light, dark or both, the three screens of
the one-second test first. Screenshots in `screens/design-language-bold/<baseline|glass|midnight|bright>/`.
Walkthrough videos outside the repository in `../design-language-videos/bold/<look>-<light|dark>.webm`.

**How it is built.** All CSS, in `apps/desktop/src/design/`, imported by `styles.css` in this order:

| File                | What it is                                                                                                                                                       |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fonts.css`         | `@font-face` for the eight bundled families. A face downloads only when a rule uses it, so today's look loads none.                                              |
| `directions.css`    | The shared layer: rules written once against `--dl-*` tokens whose defaults are today's values (canvas, panels, glass, the sliding switch, type, cards, motion). |
| `look-glass.css`    | Glass: sets the tokens and adds what only Glass has.                                                                                                             |
| `look-midnight.css` | Midnight studio, likewise.                                                                                                                                       |
| `look-bright.css`   | Bright workbench, likewise.                                                                                                                                      |
| `reduced.css`       | Last: reduced motion and reduced transparency win over every look.                                                                                               |

Nothing applies without `data-design` on the root. The switch is `direction.ts` (with a test).

## Components touched

Every visual change is in the CSS above, hung on hooks the app already has. Two components changed,
and only for the exits the brief allowed:

| File                                          | Change                                                                                                                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/desktop/src/design/exit-ghost.ts`       | New (with a test). When something unmounts, leaves an inert, hidden copy where it stood that fades out on the look's exit clock, then removes it. |
| `apps/desktop/src/agents/deferred-delete.tsx` | The chat-deleted toast takes a stable callback ref from `useExitGhostRef`: it is now seen leaving.                                                |
| `apps/desktop/src/agents/pending-input.tsx`   | The request card above the composer calls `useExitGhost`: an answered card is now seen leaving.                                                   |
| `apps/desktop/src/design/direction.ts`        | The switch's names: `glass`, `midnight`, `bright`.                                                                                                |
| `apps/desktop/src/styles.css`                 | Imports the files above.                                                                                                                          |
| `e2e/design-language/*.record.ts`             | Capture into `screens/design-language-bold/` and `../design-language-videos/bold/`; `DL_ONLY` takes a few screens while building a look.          |

Why a copy and not a real exit: the toast and the request card own buttons, focus and keyboard
listeners. Keeping them mounted to animate out would keep those alive for the exit, which is a
behaviour change. The copy is `aria-hidden`, `inert`, takes no pointer, has no `role` and no `id`,
and is only made when a look is on, the exit token is above 0 (so never under reduced motion), and
what held the card is still on screen (so switching chats leaves nothing behind). Without a look, the
code path returns before reading anything.

The sliding highlight on the List / Board switch needed no component change: the layer makes its two
halves equal and draws one highlight as a pseudo-element that moves to the selected half.

## Fonts

All SIL Open Font License 1.1, Latin subset, variable where the family is, bundled in
`apps/desktop/src/design/fonts/<family>/` with its `OFL.txt`. None is loaded from the network.

| Family              | Used by  | Role    | File size                         |
| ------------------- | -------- | ------- | --------------------------------- |
| Instrument Serif    | Glass    | Display | 21.0 KB                           |
| Manrope             | Glass    | UI      | 24.5 KB                           |
| JetBrains Mono      | Glass    | Mono    | 40.4 KB                           |
| Bricolage Grotesque | Midnight | Display | 41.3 KB                           |
| Figtree             | Midnight | UI      | 20.2 KB                           |
| Geist Mono          | Midnight | Mono    | already bundled today, 0 KB added |
| Space Grotesk       | Bright   | Display | 22.3 KB                           |
| Hanken Grotesk      | Bright   | UI      | 34.7 KB                           |
| Martian Mono        | Bright   | Mono    | 23.6 KB                           |

Added in all: 228 KB (Glass 86 KB, Midnight 62 KB, Bright 81 KB). The winning look would keep only
its own three (or two), and only the Latin subset: text outside Latin falls back to the system face,
as it does today for Geist's missing scripts. Instrument Serif has one weight; the layer sets
`font-synthesis: none` so it is never faked bold.

## Glass

1. A soft wash of Concors blue, lilac, peach and teal fills the window and drifts very slowly; the
   sidebar and everything that floats are frosted panels that let it through.
2. The work area stays a solid, calm sheet; cards on it have a lit top edge, a soft inner highlight
   and lift on hover.
3. Titles, the Needs you item and the Supervisor's name are set in a serif; light is airy, dark is
   deep blue and violet showing through.

Fonts: Instrument Serif (display), Manrope (UI), JetBrains Mono.

| Token                           | Today                       | Glass light                                                          | Glass dark                                        |
| ------------------------------- | --------------------------- | -------------------------------------------------------------------- | ------------------------------------------------- |
| Window canvas                   | `#e2e1db` / `#0b0b0b`       | `#e7ebf4` under four radial washes (blue, lilac, peach, teal)        | `#090b14` under blue, teal, violet, rose washes   |
| Sidebar                         | solid, flush                | panel inset 10px, radius 16, white 30%, blur 30px, saturate 170%     | `rgb(16 20 36 / .32)`, same blur                  |
| Work area                       | `#eeede8`, 1px border       | solid `#fcfcfe`, radius 18, light rim and long soft shadow           | solid `#0e1018`                                   |
| Cards                           | sheet colour, 1px ring      | white to `#f6f8fd`, lit top edge, two-step shadow, radius 14         | `#1b2030` to `#151925`, lit edge, blue hover glow |
| Overlays, popup, toast, dialogs | solid, ring 10%             | white 68%, blur 28px, saturate 180%, light rim, radius 16 / 22       | `rgb(26 30 46 / .7)`                              |
| Scrim                           | black 10%, blur 4           | `rgb(40 50 90 / .14)`, no blur (the popup blurs instead)             | `rgb(4 6 14 / .45)`                               |
| Composer                        | 1px border, radius 16.9     | lit slab, radius 22, blue under-glow; focus adds a blue ring         | same, deeper glow                                 |
| Switch                          | fill moves                  | frosted pill track, white glass thumb slides                         | translucent thumb                                 |
| Focus ring                      | ink 50%                     | Concors blue 70%                                                     | same                                              |
| Muted text                      | `#65665f` / `#a0a0a0`       | `#5b5e6c`                                                            | `#9da1b3`                                         |
| Destructive red                 | `oklch(.6 .2 25)`           | `oklch(.55 .2 25)`, as it sits on translucent white                  | today's                                           |
| Sidebar width                   | 216px                       | 232px (the panel's 10px insets come out of it)                       | same                                              |
| Type                            | Geist 13px, titles 16px/500 | Manrope 13px; serif titles: page 22, lanes 20, popup 27, greeting 40 | same                                              |

| Motion               | Today       | Glass                                                                              |
| -------------------- | ----------- | ---------------------------------------------------------------------------------- |
| Hover, press         | 150ms       | 160ms; press gives to 98%                                                          |
| Overlay enter / exit | 100 / 100ms | 280ms on an expo-out curve from 96.5%, rising 10px / 160ms                         |
| Row, card, message   | none        | 260ms, rise 6px                                                                    |
| Pane switch          | none        | 240ms fade                                                                         |
| Switch               | instant     | 340ms with a slight overshoot                                                      |
| Status               | 2s breath   | 2.4s breath                                                                        |
| Ambient              | none        | the wash drifts over 48s (a transform on its own layer)                            |
| Completion           | none        | 1.1s: the card settles from 97% with a blue halo while a glint of light crosses it |
| Toast, answered card | vanish      | fade out and rise 4px on the 160ms exit                                            |

## Midnight studio

1. A near-black window (soft paper in light) holds everything in one inset, rounded panel lit by a
   violet studio light in its corners; the sidebar sits straight on the canvas.
2. The composer is the hero: larger, a deep field in a lit frame, with a slowly turning blue and
   violet edge while focused and while the agent works, and a soft glow under it.
3. Confident display type at large sizes, pill controls, a warm glow behind whatever needs you, and
   suggestions as text, without boxes.

Fonts: Bricolage Grotesque (display), Figtree (UI), Geist Mono.

| Token             | Today                  | Midnight light                                                                                                             | Midnight dark                            |
| ----------------- | ---------------------- | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Window canvas     | `#e2e1db` / `#0b0b0b`  | deeper paper `#ddd6c9`                                                                                                     | `#050507`                                |
| Sidebar           | solid                  | on the canvas, no panel; rows are pills                                                                                    | same                                     |
| Panel (work area) | `#eeede8`, 1px border  | `#fbfaf6`, radius 26, inset 12px, soft shadow                                                                              | `#0d0d11`, lit top hairline, deep shadow |
| Studio light      | none                   | lilac in the panel's top-left, blue in its bottom-right, multiplied over the ground; never over the top centre             | violet and blue, screen-blended          |
| Cards             | 1px ring, sheet colour | white, radius 16, hairline                                                                                                 | `#15151b`, lit top hairline              |
| Featured glow     | none                   | Needs you cards and rows: warning-colour ring and glow                                                                     | same, dimmer                             |
| Composer          | border, 16.9px         | radius 26, 10px padding, taller field, 16.5px text, violet glow; focus or working: turning conic edge (blue, violet, teal) | deep field `#111116`                     |
| Controls          | radius 4.9px           | pills (999px); menus' items 10px                                                                                           | same                                     |
| Overlays          | ring 10%               | white, radius 18, dialog 26, violet-tinted dialog shadow                                                                   | `#17171e`, lit edge                      |
| Switch            | fill moves             | ink pill slides, white text                                                                                                | white pill slides, ink text              |
| Type              | Geist 13px             | Figtree 13px; display 650: page 26, lanes 21, popup 26, greeting 46; prose 15/25                                           | same                                     |

| Motion               | Today       | Midnight                                                              |
| -------------------- | ----------- | --------------------------------------------------------------------- |
| Hover, press         | 150ms       | 140ms; press gives to 97%                                             |
| Overlay enter / exit | 100 / 100ms | 260ms from 97%, rising 14px / 140ms ease-in                           |
| Row, card, message   | none        | 240ms, rise 10px                                                      |
| Pane switch          | none        | 280ms fade                                                            |
| Switch               | instant     | 280ms ease-out                                                        |
| Streaming and status | 2s breath   | 2.2s breath; the composer edge turns every 4.5s while the agent works |
| Loading              | pulse       | a sheen crosses the skeleton every 1.6s                               |
| Completion           | none        | 1s bloom: a success light spreads from the card and fades             |
| Toast, answered card | vanish      | fade out and rise on the 140ms exit                                   |

## Bright workbench

1. A clean canvas with clearly bordered, rounded panels (sidebar, work area, cards), strong
   contrast, and one vivid blue on the primary action and the selected state.
2. Cards are flat and precise: a status colour along their top, uppercase column labels, a crisp
   blue outline and a hard offset shadow on hover.
3. A grotesk UI face, a technical display face, and a characterful mono for ids, times and counts;
   snappy motion with a little overshoot, highlights that slide and grow.

Fonts: Space Grotesk (display), Hanken Grotesk (UI), Martian Mono.

| Token         | Today                 | Bright light                                                                                                                                               | Bright dark                          |
| ------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Window canvas | `#e2e1db` / `#0b0b0b` | `#eceef2`                                                                                                                                                  | `#08090b`                            |
| Sidebar       | solid, flush          | white panel, 1.5px `#d3d8e0` edge, radius 12, inset 8px                                                                                                    | `#1a1d23`, `#3b414c` edge            |
| Work area     | `#eeede8`, 1px border | white, 1.5px edge, radius 12                                                                                                                               | `#1a1d23`                            |
| Primary       | ink `#20211f`         | **vivid blue `#2450f0`**, white text, 2px ledge; hover darkens to `#1a3cc4`                                                                                | `#5b7cff`, ink text; hover `#7b97ff` |
| Selected row  | ink 12% fill          | blue 10% tint, blue ink `#1a3cc4`, 650 weight                                                                                                              | blue 18% tint, `#9db1ff`             |
| Cards         | 1px ring              | white, 1.5px edge, radius 10, 3px status top: amber, blue, violet `#7a4cf0`, green                                                                         | `#20242b`                            |
| Card hover    | fill                  | 2px blue outline, 4px hard offset shadow, moves 1px                                                                                                        | same                                 |
| Overlays      | ring 10%              | white, 1.5px edge, 5px hard shadow; dialogs 8px                                                                                                            | `#1f2228`, black hard shadow         |
| Scrim         | black 10%, blur 4     | canvas 62%, no blur                                                                                                                                        | `rgb(10 11 14 / .6)`                 |
| Composer      | border, 16.9px        | 1.5px edge, radius 14; focus: 2px blue outline and a hard blue shadow                                                                                      | same                                 |
| Switch        | fill moves            | bordered segment, blue block slides                                                                                                                        | same                                 |
| Tabs          | fill                  | the open tab's blue underline grows from its middle                                                                                                        | same                                 |
| Focus ring    | ink 50%               | blue                                                                                                                                                       | same                                 |
| Type          | Geist 13px            | Hanken 13px, 650 for strong; Space Grotesk 700: page 17, lanes 12 uppercase, popup 23, greeting 36; Martian Mono 10.5px for ages, counts, durations, usage | same                                 |

| Motion               | Today       | Bright                                                                         |
| -------------------- | ----------- | ------------------------------------------------------------------------------ |
| Hover, press         | 150ms       | 90ms; the primary presses 2px into its ledge                                   |
| Overlay enter / exit | 100 / 100ms | 160ms pop from 97% with a small overshoot / 90ms                               |
| Row, card, message   | none        | 150ms, rise 4px, small overshoot                                               |
| Pane switch          | none        | 120ms fade                                                                     |
| Switch, tab          | instant     | 230ms slide or grow with overshoot                                             |
| Status               | 2s breath   | 1.2s breath                                                                    |
| Completion           | none        | 650ms stamp: the card pops from 104% with a green outline and shadow that fade |
| Toast, answered card | vanish      | fade out on the 90ms exit                                                      |

## The test

Today, Glass, Midnight and Bright side by side on the Overview Board, the Needs you popup and the
Supervisor page, light and dark, at the size the comparison page shows them (a quarter of the
screen each). Can each be named in a second, by something other than radius, spacing, shadow or
timing?

| Screen and theme       | Glass                                                        | Midnight studio                                                         | Bright workbench                                                       |
| ---------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Board, light           | Yes: colour wash through a frosted sidebar; serif lane names | Yes: large bold titles, deeper paper, lilac corner light                | Yes: white bordered panels, coloured card tops, uppercase labels, blue |
| Board, dark            | Yes: blue and violet through the sidebar                     | Yes: large titles, violet studio light, warm-glowing Needs you cards    | Yes: grey bordered panels on black, coloured tops                      |
| Needs you popup, light | Yes: frosted popup, serif title, tinted wash                 | Yes: large bold title, paper canvas, pill reply line                    | Yes: hard offset shadow, blue primary, mono ages behind                |
| Needs you popup, dark  | Yes                                                          | Yes                                                                     | Yes                                                                    |
| Supervisor page, light | Yes: serif name, lit slab composer, wash edges               | Yes: corner light, large name, amber-lit waiting rows, glowing composer | Yes: bordered rows with amber edges, mono durations                    |
| Supervisor page, dark  | Yes                                                          | Yes: and the composer's turning colour edge while it works              | Yes, though the least loud of the three here: grey panels, amber edges |

**How it went.** The first full pass failed Midnight: at a glance it was today's look. Today already
is a dark inset sheet on a darker canvas, so Midnight's structure was not new, and its glows were
too quiet to carry it. It now has a signature of its own (the studio light, display titles at 26
and 21px, a deeper paper canvas and a larger, rounder panel) and passes. Bright's dark theme was too
close to today's black on the Supervisor page; its panels are now a lifted grey on a black canvas.
What separates the looks is listed above, and none of it is radius, spacing, shadow or timing:
it is palette, surface material, typeface and colour.

## Audit

Every look was captured on the same story, window (1440 x 900) and data as today's look, in light and
dark, with the walkthrough recorded, plus the phone screen. Each screen was looked at by eye; three
checks ran in the same pass (`e2e/design-language/capture.record.ts`), and their results are in
`test-results/design-language-bold-checks/` (not in git).

| Look     | Contrast misses, light / dark | New or worse than today           | Reduced motion               | Reduced transparency                 | Layout      | Walkthrough |
| -------- | ----------------------------- | --------------------------------- | ---------------------------- | ------------------------------------ | ----------- | ----------- |
| Today    | 368 / 15                      |                                   | dialog transition 100ms      |                                      |             | as recorded |
| Glass    | 26 / 15                       | none                              | all 0s                       | sidebar, popup, reply solid; no blur | no breakage | same steps  |
| Midnight | 38 / 4                        | none (see the note on the switch) | all 0s, the edge holds still | no glass to remove                   | no breakage | same steps  |
| Bright   | 31 / 15                       | none (see the note on the switch) | all 0s                       | no glass to remove                   | no breakage | same steps  |

- **Contrast** measures every visible text against the colour painted behind it (4.5:1, 3:1 for
  large text). "New or worse" compares each text on each screen with today's. The only ones the
  probe still flags are the List / Board labels in Midnight and Bright: it cannot see the sliding
  highlight behind them (a pseudo-element), so it measures white on the track. The real pairs are
  white on ink, ink on white and white on blue, all far above 4.5:1. The probe also cannot see
  Glass's wash or Midnight's blended studio light; text there sits on solid or near-solid surfaces.
- **Fixed during the audit:** Glass's red "Delete" on translucent menus (a shade darker red in light
  only); Midnight's muted text and sidebar names on the deeper paper (darker), and its muted text in
  dark (lighter); Bright's primary hover (darkens instead of fading) and its dark blue as text
  (`#6b89ff`); the dialog's own 100ms transition under reduced motion (today keeps it); a few pixels
  of overflow that let opening Settings scroll the whole window in the inset looks (the window frame
  now clips instead of hiding); "This computer" truncating in Glass (the sidebar grew 16px).
- **Reduced motion** is checked on an opening dialog, an arriving row, a button and the motion
  tokens. **Reduced transparency** is checked by emulating the preference in Chromium and reading
  the sidebar, the Needs you popup and its reply line.
- **Behaviour.** The walkthrough (Overview, the dialog answered, the Supervisor page, Customize,
  switching chats, a turn finishing) and every capture step ran the same in all four looks.
  `pnpm format:check`, `pnpm lint` (two warnings, both in `apps/desktop/scripts/release-highlights.ts`,
  untouched here), `pnpm typecheck` and `pnpm test` (desktop 1210, mobile 251) pass. Of the browser
  specs covering the touched components (`chat-pin-delete`, `chat-primitives`, `supervisor-status`),
  20 pass; one, "only the chat whose dialog was confirmed is deleted, whatever changed meanwhile",
  times out at a send button, and it does so with both touched components back at their v2 state,
  where no look is active, so it is not this round's.
- **Phone.** Nothing breaks at 390px in any look. On the phone the looks show mostly through type and
  controls: mobile keeps its own surfaces, so the window rules (inset panels, wash) do not reach it.

## Costs and risks

| Look     | Performance                                                                                                                                                                                                                                                                                                                                                              | Font size added | Mobile                                                                                                                                                                                                                 | Other risks                                                                                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Glass    | The costliest. Blur on the sidebar (always), and on one floating surface at a time (two for the Needs you popup and its reply line). Nothing blurred inside a scrolling list, the scrim never blurred. The drifting wash is a transform on its own layer, so it repaints nothing. On older Intel Macs, blurring a 900px-tall sidebar can cost frames while scrolling it. | 86 KB           | The sidebar is a drawer on phones; the layer's window rules (inset panel, wash) are desktop shapes and should stay desktop-only in the real upgrade. Blur on phones costs battery; reduced transparency is the escape. | Translucency is only as readable as what is behind it: text sits on solid surfaces except menus and popups, which are 68% white or 70% slate. macOS's own window blur (the app's inset window) would compete with the wash: the real upgrade must pick one. |
| Midnight | Cheap. No blur. The composer's turning edge repaints the composer's border box every frame while focused or working (a few hundred pixels tall); the studio light is one static blended layer over the panel.                                                                                                                                                            | 62 KB           | The inset panel and studio light carry over well; the larger composer (76px field) needs a phone size of its own.                                                                                                      | The blend mode tints text in the corners by a few percent; the probe cannot see that. The large titles need room: a narrow window shortens lane names first.                                                                                                |
| Bright   | The cheapest. No blur, no glow; hard shadows are plain box-shadows.                                                                                                                                                                                                                                                                                                      | 81 KB           | Borders and the mono carry over; Martian Mono is wide, so ages on a phone row need checking.                                                                                                                           | Changes the brand: the primary action becomes blue (see proposals). Uppercase labels are louder; the vivid blue on many controls could tire over a long day.                                                                                                |

Shared: the sidebar grows to 232px in Glass and Bright (its insets come out of it), so the work area
is 16px narrower. The fonts are Latin only.

## Needs more than UI (proposals, not built)

1. **Bright makes the primary action blue (a brand decision).** Today the primary button is ink and
   Concors blue is for links only. Bright uses a brighter Concors blue (`#2450f0`, `#5b7cff` in dark)
   for the primary action, the selected row and the switch; everything that reads `--primary` turns
   blue with it, including the dots of finished chats in the sidebar. Glass and Midnight keep the ink
   primary.
2. **Real exits.** The toast and the answered card now leave through a visual copy (see Components
   touched). The real upgrade should give them an exit of their own (a shared Toast with an exit
   state; the request card kept for its exit), which also lets an exit be interrupted.
3. **Overview's card motion on the look's clock.** As in the last round, `card-motion.ts` animates
   Overview's cards with a fixed 200ms in script, so the looks cannot time them.
4. **Glass and the Mac window.** The app's macOS window already shows the system's sidebar blur
   (`data-window-inset`). Glass draws its own wash instead; choosing Glass means deciding whether the
   system's material or the app's wash is the backdrop.
5. **Sliding tab highlight.** Bright grows the open tab's underline in place; a highlight that slides
   from tab to tab needs one indicator element in the tab strip.
6. **Density per surface, fonts per platform.** The real upgrade should keep phones on their own
   sizes, and decide whether the display face ships on mobile at all.
