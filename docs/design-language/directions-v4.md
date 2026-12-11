# Design language, round 4: Soft with glass and brand palettes

EXPLORATION ONLY (branch `explore/design-language-v4`, never merged).

**How to try it.** Run `pnpm desktop:web:dev` and open the app with
`?design=soft&palette=mono`. The other palettes are `signal`, `cobalt`, `morph`, `petrol`,
`vermilion` and `fine`. `?design=off` shows today's look. Both choices are remembered in this
browser.

The comparison page is `screens/design-language-v4/index.html`. The walkthrough videos are in
`../design-language-videos/v4/`.

## How it is built

The look is CSS layered over today's tokens, the same as in rounds 2 and 3:

- `design/directions.css` is the shared layer.
- `design/look-soft.css` is Soft: tokens, glass, lines, the review fixes and the brand roles.
- `design/palettes.css` holds the six palettes besides mono.
- `design/reduced.css` comes last.

`design/direction.ts` reads `?design=` and `?palette=` and sets `data-design` and `data-palette` on
the root.

### Components touched

| File                             | Change                                                                                              | Why                                                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents/chat.tsx`                | The chat timeline's existing top inset is also passed as a `--chat-top-inset` custom property.      | Fix c. Without this, CSS cannot know the Supervisor header's measured height, so it cannot start the chat below it. Today's look ignores the property: nothing changes without `data-design`. |
| `design/direction.ts`            | Adds `pickDesignPalette` and `data-palette`.                                                        | Palette switch.                                                                                                                                                                               |
| Carried over from the bold round | `agents/deferred-delete.tsx` and `agents/pending-input.tsx` keep their one-line `exit-ghost` hooks. | Unchanged.                                                                                                                                                                                    |

No behaviour, copy, daemon or protocol change.

## 1. Glass

|                                                                                           | Light                                                              | Dark                                                             |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| Glass fill (menus, popovers, the toast, tooltips, the Needs-you popup and its reply line) | `rgb(255 255 255 / 0.76)`                                          | `rgb(38 38 38 / 0.8)`                                            |
| Composer fill                                                                             | `rgb(255 255 255 / 0.85)`; solid `--card` while an overlay is open | `rgb(44 44 44 / 0.85)`; solid `#2c2c2c` while an overlay is open |
| Sidebar fill                                                                              | `rgb(255 255 255 / 0.35)` over the canvas                          | `rgb(255 255 255 / 0.02)` over the canvas                        |
| Blur                                                                                      | 20px, no saturation boost                                          | 20px                                                             |
| Inner edge                                                                                | `inset 0 0 0 1px rgb(255 255 255 / 0.6)`                           | `inset 0 0 0 1px rgb(255 255 255 / 0.08)`                        |
| Ambient shadow (floating layers only)                                                     | `0 6px 16px rgb(0 0 0 / 0.06)`                                     | the same                                                         |
| Dim behind dialogs and the Needs-you popup                                                | flat `rgb(0 0 0 / 0.16)`, never blurred                            | flat `rgb(0 0 0 / 0.5)`                                          |

What stays solid: cards, rows, the reading area, dialogs, and the List's sticky group headers, which
sit inside a scrolling list.

There is no sticky page header that content scrolls under. On the Supervisor page the brief asks
that the chat never runs under the header (fix c), so no header is glass.

**At most three blurred layers.** The sidebar, the composer and one overlay can be blurred
together. While any overlay is open the composer turns solid, so a menu and its sub-menu still make
three. The capture probe counts blurred layers on every screen.

**Where glass shows.** It shows wherever the page passes beneath a layer: menus, popovers, the
toast, tooltips and the Needs-you popup. The sidebar and the composer have only a flat canvas or
page behind them, so there they read as a lighter tone. In the browser the desktop behind the window
never shows through.

**Reduced transparency.** Every glass layer takes its solid colour, and every backdrop filter is
removed.

**Cost.** A 20px backdrop blur is redrawn whenever what lies beneath it moves. On older Intel Macs,
and on any Mac on battery saver, scrolling under an open menu or the popup can drop frames, and
WebKit does more work for a blurred layer that animates in. Mitigations already in place:

- blur is never inside a scrolling list;
- at most three blurred layers at once;
- the composer drops its blur while an overlay is open.

If it is still slow, the next steps would be a lower blur (12px), or a solid sidebar, which costs
little to look at because the canvas behind it is flat.

## 2. Monochrome dark

Every grey has r = g = b and is the same for all palettes:

| Token                      | Value     |
| -------------------------- | --------- |
| Canvas (`--sidebar`)       | `#121212` |
| Work area (`--background`) | `#1a1a1a` |
| Card                       | `#222222` |
| Popover, muted             | `#262626` |
| Text                       | `#ededed` |
| Muted text                 | `#a6a6a6` |
| Sidebar text               | `#b8b8b8` |
| Selection                  | `#3a3a3a` |

The capture probe lists every coloured background and text colour in dark mode.

- **Expected and found:** the brand roles, and the status marks (the warning, success and
  destructive colours, and the amber API-key billing control).
- **Also found, and left alone:** the colour previews of the app's own colour themes in Settings,
  which show other themes on purpose.
- **Not found:** any tinted grey.

## 3. Spacing over lines

The shared border token is transparent in Soft, so every divider drawn with it is gone. Groups are
set apart by space: 8px inside a group, and about 24px between groups (the List adds 16px above each
group header after the first). Menu separators keep their 9px of space.

| Removed                                    | Now                               |
| ------------------------------------------ | --------------------------------- |
| The List's group header hairlines          | 24px between groups               |
| Rules between the Supervisor summary items | 4px gaps on one card-tone surface |
| The title bar's bottom border              | Spacing                           |
| The status bar's top border                | Spacing                           |
| Settings section underlines                | Spacing                           |
| Settings group outlines                    | The card tone                     |
| Settings row dividers (`divide-y`)         | Spacing                           |
| The Board's dashed empty-lane box          | Plain text                        |
| Menu separators                            | 9px of space                      |
| The request card's footer rule             | Spacing                           |
| Dialog footer rule, card section rules     | Spacing                           |
| The letter keys' outlines in a question    | A faint fill                      |

**Lines kept, and why** (`--dl-seam`, 12% of the text colour):

1. **The split-pane seam.** Two scrolling panes meet there, and it is also the drag handle.
2. **The files sidebar's left edge.** Two scrolling areas meet there.
3. **Table cells in chat Markdown.** A table needs its columns.
4. **The composer's 1px edge** (16%). Fix a: it shows where to type on any surface.

Fields keep their faint fill, not a line. Focus rings remain, as a state rather than a divider.

## 4. Review fixes

| Fix                                   | What changed                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a. The composer                       | A lighter surface than the page (85% white in light, `#2c2c2c` at 85% in dark) with a 1px edge. The edge turns into the brand line on focus.                                                                                                                                                                                                  |
| b. The dim behind the Needs-you popup | A plain flat dim, never blurred, the same for every dialog.                                                                                                                                                                                                                                                                                   |
| c. The Supervisor chat                | The chat's top inset becomes a margin, so the scroll area starts below the header and ends above the composer. No line passes under the name or the label any more. A line can still be clipped where it leaves the scroll area's own top edge: no scrolling list avoids that, and snapping to whole lines would change how the chat scrolls. |
| d. Light surfaces                     | Paper cards on a work area 5% darker, on a canvas 10% darker, all mixed from the palette's ink and paper. In mono: `#ffffff` cards, `#f3f3f3` work area, `#e8e8e8` canvas.                                                                                                                                                                    |
| e. Text sizes                         | 15px for page titles (the title bar, the Supervisor's name, an empty chat's greeting), dialog titles and the Needs-you item's title. Everything else is 13px or 12px, chat prose included (13px on 21px).                                                                                                                                     |

## 5. Palettes

Tokens per palette. In light, every surface is mixed from ink and paper: card = paper, work area =
5% ink, canvas = 10% ink, muted text = 70% ink. In dark, every palette uses the neutral greys
above. A fill always carries the text colour shown with it.

| Palette   | Ink       | Paper     | Light fill / text on it     | Light line          | Dark fill / text on it    | Dark line           | Text selection    |
| --------- | --------- | --------- | --------------------------- | ------------------- | ------------------------- | ------------------- | ----------------- |
| Mono      | `#1c1c1e` | `#ffffff` | ink / white                 | ink                 | `#ededed` / `#121212`     | `#ededed`           | 14% ink           |
| Signal    | `#121212` | `#f5f6f8` | `#fbff53` / ink             | ink                 | `#fbff53` / ink           | `#fbff53`           | lilac `#c1b7fe`   |
| Cobalt    | `#121212` | `#f5f7ff` | `#002fa7` / white           | `#002fa7`           | `#7a90ff` (derived) / ink | `#7a90ff`           | 14% ink           |
| Morph     | `#121212` | `#ffffff` | `#c9f34f` / ink             | ink                 | `#c9f34f` / ink           | `#c9f34f`           | sage 55% on paper |
| Petrol    | `#121212` | `#edf7f5` | `#d0ff71` / ink             | petrol `#092426`    | `#d0ff71` / ink           | `#d0ff71`           | 14% ink           |
| Vermilion | `#181818` | `#f8f8f9` | `#fb401b` / ink             | `#c4300e` (derived) | `#fb401b` / `#121212`     | `#fb5a3a` (derived) | 14% ink           |
| Fine      | `#121212` | `#f7f7f7` | `#5560a8` (derived) / white | `#5560a8`           | `#8a93d6` (derived) / ink | `#8a93d6`           | 14% ink           |

The brand appears only in its listed roles:

- the primary button;
- the selected sidebar pill, in the app's sidebar and in Settings;
- the List/Board switch;
- focus rings;
- links;
- the Needs-you count, as a small brand pill with the number on it.

The shared `--primary` token stays ink, because status dots, spinners and avatars draw with it, and
a light brand can never be a mark on paper. The first build used `--primary` for the brand, and
Signal's yellow showed up as status dots and spinners on paper. That is fixed.

## 6. Contrast per palette

The capture's contrast probe measured every text pair on screen. Mono covers the full set of 23
screens. The other six palettes cover Board, List, the Needs-you popup, the Supervisor page (idle
and running), a finished chat and Settings. Each was compared with today's look on the same screens.

| Palette   | Light misses (today on the same screens) | Dark misses (today) | New misses against today  | Brand pairs (fill and text, line on paper or dark)                               |
| --------- | ---------------------------------------- | ------------------- | ------------------------- | -------------------------------------------------------------------------------- |
| Mono      | 30 (368)                                 | 19 (15)             | List/Board labels only*   | ink and white 17:1; `#ededed` and `#121212` 15:1                                 |
| Signal    | 8 (125)                                  | 7 (5)               | List/Board labels only*   | ink on yellow 17.4; yellow on dark 15.9; ink line 17+                            |
| Cobalt    | 10 (125)                                 | 7 (5)               | List/Board labels only*   | white on cobalt 10.7; cobalt on paper 10.0; `#7a90ff` on dark 6.0, ink on it 6.5 |
| Morph     | 8 (125)                                  | 7 (5)               | none                      | ink on lime 14.6; lime on dark 13.3                                              |
| Petrol    | 8 (125)                                  | 7 (5)               | none (dark: labels only*) | ink on lime 16.3; petrol on paper 14.9; lime on dark 14.8                        |
| Vermilion | 8 (125)                                  | 7 (5)               | none (dark: labels only*) | ink on vermilion 4.95 (dark 5.2); `#c4300e` on paper 5.2; `#fb5a3a` on menus 4.8 |
| Fine      | 10 (125)                                 | 7 (5)               | List/Board labels only*   | white on `#5560a8` 5.8; `#8a93d6` on dark 5.9, ink on it 6.5                     |

\* The List/Board switch labels sit on a sliding pseudo-element thumb that the probe cannot see, so it
measures them against the track. The real pairs are the brand pairs in the last column.

**Other numbers:**

- The 7 dark misses are the same 5 as today, plus these two labels.
- **Hovered primary buttons.** The first build darkened the brand toward its text colour on hover,
  which dropped Vermilion's hovered Confirm to 4.07 and Fine's to 4.47. Hover now always moves the
  fill away from its text colour, and re-measured, neither is flagged.
- **Ban list.** Zero gradients, zero blur outside the glass layers, zero shadows over 16px or 6%, zero
  non-Geist fonts, and never more than three blurred layers, on every captured screen of every
  palette, light and dark. On the same screens, today's look has 19 gradients, 10 blurs and 58
  shadows.
- **Reduced motion.** Dialog transitions and animations take 0s.
- **Reduced transparency.** The media query matched, and the sidebar and popup were solid with no
  backdrop filter.

## Proposals that need a decision

1. **The Supervisor chat's top edge.** The chat no longer runs under the header. A line can still be
   clipped at the scroll area's own top edge while scrolling. Avoiding that needs either a 12px
   fade made with a mask (a gradient, so banned now), or snapping to messages, which changes
   scrolling. Pick one, or accept the edge.
2. **Signal and the Supervisor.** On the Supervisor page, the yellow character sits above a yellow
   Needs-you label and beside a yellow sidebar pill. It is no longer the only yellow on screen.
   Either drop Signal, or give Signal's count the lilac secondary (ink on lilac is 10.2:1).
3. **Vermilion and destructive.** A Vermilion primary and a red "Delete" look alike. Either keep
   destructive actions as red text only (no fill), or drop Vermilion.
4. **Concors blue in mono.** Mono is fully monochrome, so links and focus are ink, with underlined
   links. Today's blue is gone. Keep it that way, or keep blue for links in mono light only.
5. **Native glass.** In the browser, the sidebar and composer glass shows only the flat canvas. The
   desktop app could use the window's native vibrancy so the desktop shows through the sidebar.
   That is a Tauri window setting, not built here.
6. **A sticky page header.** No page has content scrolling under its header, so no header is glass.
   Making one would be a layout change.
7. **Chat prose size.** Three sizes put chat prose at 13px on 21px. Reading text at 14px would be a
   fourth size.
8. **Derived shades.** Cobalt dark (`#7a90ff`), Fine (`#5560a8` and `#8a93d6`) and Vermilion's lines
   (`#c4300e` and `#fb5a3a`) are not on the boards. They are the board hue moved until it passes.
9. **The app's colour themes.** Settings → Color theme (Cobalt, Dusk, and others) still exists beside
   these palettes. If a palette is adopted, it should either become one of those themes or replace
   them.
