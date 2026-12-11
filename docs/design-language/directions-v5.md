# Design language, round 5: Soft with Signal

EXPLORATION ONLY (branch `explore/design-language-v5`, never merged). This round finishes the look
that the design system on `feat/design-system` is built from.

**How to try it.** Run `pnpm desktop:web:dev` and open the app with `?design=soft`. Signal is the
default palette. `&palette=mono` and `&palette=cobalt` stay for comparison, and `?design=off` shows
today's look.

The comparison page is `screens/design-language-v5/index.html`; a copy is outside git in
`../design-review/v5/`. The videos are in `../design-language-videos/v5/`.

## What changed from v4

|                                                  | v4                                                                             | v5                                                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Palettes                                         | Seven: mono by default, plus Signal, Cobalt, Morph, Petrol, Vermilion and Fine | Three: **Signal by default**, mono and cobalt. A remembered palette that was dropped falls back to Signal.                                                                                                             |
| Selected sidebar row (main sidebar and Settings) | The brand pill                                                                 | An ink pill with white text in light, a white pill with ink text in dark, in every palette. No yellow block sits beside the yellow Supervisor character.                                                               |
| Needs-you count                                  | A brand pill                                                                   | Signal: a lilac pill with ink text, in both themes. Mono and cobalt keep their brand pill.                                                                                                                             |
| Yellow's roles                                   | Primary button, selected pill, switch thumb, focus, count                      | The primary button, the composer's send button, the List/Board switch thumb, and the focus ring in dark only. The focus ring in light is ink.                                                                          |
| Links in Signal                                  | Ink and underlined in light; yellow in dark                                    | Ink and underlined in light; the text colour, underlined, in dark. Yellow is never text.                                                                                                                               |
| Text selection in Signal dark                    | Lilac, by mistake: the light rule also applied in dark                         | Neutral `#3a3a3a`                                                                                                                                                                                                      |
| Chat text                                        | 13px on 21px                                                                   | 14px on 22px; the composer is 14px too                                                                                                                                                                                 |
| Chat edge                                        | Hard edge                                                                      | A 12px fade mask at the top and bottom of the scrolling chat, the one allowed gradient. It is a mask, so transparency only, no colour. It sits in the padding the timeline already keeps, so nothing is faded at rest. |
| Needs-you popups in the captures                 | Over whatever screen came before                                               | Always over the Board, for every palette                                                                                                                                                                               |

The capture's ban probe now also checks masks. Any gradient mask other than the chat's scroll area
counts as a gradient.

## Contrast: every yellow and lilac pair

| Pair                                                            | Where                                                     | Ratio       | Needs |
| --------------------------------------------------------------- | --------------------------------------------------------- | ----------- | ----- |
| Ink `#121212` on yellow `#FBFF53`                               | Primary button, send button, switch thumb, light and dark | 17.4        | 4.5 ✓ |
| Ink on hovered yellow (yellow mixed 12% toward white)           | Hovered primary                                           | 17.6        | 4.5 ✓ |
| Yellow on dark work area `#1a1a1a`                              | Focus ring in dark                                        | 16.2        | 3 ✓   |
| Yellow on dark menus `#262626`                                  | Focus ring in a dark menu                                 | 14.1        | 3 ✓   |
| Yellow on light paper `#F5F6F8`                                 | **Never used**: no text, icon or line                     | 1.01        | ✗     |
| Ink on lilac `#C1B7FE`                                          | Needs-you count, light and dark                           | 10.2        | 4.5 ✓ |
| Lilac pill on dark `#1a1a1a` / `#222222`                        | The count's edge against the page in dark                 | 9.5 / 8.7   | 3 ✓   |
| Lilac on light paper                                            | **Never used** as text                                    | 1.69        | ✗     |
| Lilac pill on the ink selected pill                             | Count inside the selected Supervisor row, light           | 10.2        | 3 ✓   |
| Ink text on light text selection (lilac)                        | Selected text, light                                      | 10.2        | 4.5 ✓ |
| White on the ink selected pill / ink on the white selected pill | Selected sidebar row                                      | 18.7 / 16.0 | 4.5 ✓ |
| Ink focus ring on paper                                         | Focus in light                                            | 17.3        | 3 ✓   |

The capture's contrast probe agrees. Signal has the full set of 23 screens: 26 misses in light
against today's 368, and 19 in dark against today's 15. The 4 extra in dark are the List/Board switch
labels, which sit on a pseudo-element thumb the probe cannot see, so it is not a real miss. Light has
no new misses at all. Mono and cobalt, on the first screens, show only the same switch-label
artefact.

The ban list is clean in all three palettes, light and dark: no gradient (the chat's fade mask is the
one allowed), no blur outside the glass layers, no shadow over 16px or 6%, no non-Geist font, and
never more than three blurred layers. Reduced motion takes dialogs to 0s, and reduced transparency
makes every surface solid.

## The native sidebar blur

**Result: not kept.** The CSS for it was written and reverted. Here is what I found.

- **The desktop app already has it.** On macOS the window is transparent with the system sidebar
  material behind it (`tauri.macos.conf.json`: `transparent`, `windowEffects: ["sidebar"]`), and
  `styles.css` lets it through when `data-window-inset` is set. So no shell or Rust change is
  needed. The Soft look painted over it: an opaque canvas, plus its own CSS blur on the sidebar.
- **The fix is CSS only.** In Soft with `data-window-inset`: a clear body, the canvas tone at 55%
  over the material, and the sidebar with no fill and no CSS blur. The work area stays solid. With
  reduced transparency, the canvas is solid.
- **How it was run.** I built the real app (`tauri dev`, debug) under its own identifier
  (`dev.concors.desktop.design-check`) and a sandboxed home folder. It ran against the
  design-language test daemon and scene, also sandboxed in `/tmp`. No real home folder, account or
  installed app was used, and the sandbox was deleted afterwards.
- **Why it was reverted.** I could not see the result. The app started and its web view loaded the
  page, but every capture of the window, including of another Concors window already open on this
  Mac, showed only the native material with no web content. Bringing the window forward did not
  bring it on screen. Without a light and a dark screenshot of the real window, I could not check
  that text over the material stays readable, so the brief says revert.
- **What is left for you.** Run `pnpm desktop:dev` on the Mac, open `?design=soft` in the window,
  and look at the sidebar. The CSS above is about ten lines, written up in the proposal below. The
  browser build keeps the CSS glass with its solid fallback.
- **One open question.** In dark mode the macOS sidebar material takes a tint from the wallpaper. If
  the native blur is kept, the sidebar in dark is no longer strictly neutral grey.

## Proposals

1. **Native blur.** Add the ten lines from the section above once someone has checked them in the
   real window, light and dark.
2. **Mono and cobalt.** Keep or drop them after the design system lands. Signal is the system's
   default, and the other two exist only for comparison.
