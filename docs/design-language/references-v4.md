# Design language, round 4: references

EXPLORATION ONLY (branch `explore/design-language-v4`, never merged). Round 4 keeps Soft from round 3
and adds glass, a monochrome dark mode, spacing instead of lines, and brand palettes.

The reference boards sit outside the repository in `../design-references/` and are never committed.
Only colour values are taken from them: no logos, names, photos, phone mockups or fonts.

## 1. The palette boards (read 10 Dec 2026)

Source: `../design-references/README-v4.md` and `v4-palette-01` to `06`. Each board is one brand
system with five swatches: primary, secondary, ink, paper and neutral. On every board the brand
colour is a large flat fill with ink text on it, and ink panels carry the brand as a small accent.
The boards never set a light brand colour as text on paper.

| Palette   | Brand                | Secondary        | Ink       | Paper     | Neutral   |
| --------- | -------------------- | ---------------- | --------- | --------- | --------- |
| Signal    | `#FBFF53` yellow     | `#C1B7FE` lilac  | `#121212` | `#F5F6F8` | `#737780` |
| Cobalt    | `#002FA7`            | none             | `#121212` | `#F5F7FF` | `#737780` |
| Morph     | `#C9F34F` lime       | `#95A175` sage   | `#121212` | `#FFFFFF` | `#73746F` |
| Petrol    | `#D0FF71` lime       | `#092426` petrol | `#121212` | `#EDF7F5` | `#737780` |
| Vermilion | `#FB401B`            | none             | `#181818` | `#F8F8F9` | `#2A2A2A` |
| Fine      | `#6C77BC` periwinkle | none             | `#121212` | `#F7F7F7` | `#2A2A2A` |

### Contrast of the board colours (WCAG 2 ratio)

The dark reference is `#1a1a1a`, the dark work area. Pairs marked ✓ pass 4.5:1 for text, ◐ pass
3:1 (controls and large text only) and ✗ fail.

| Palette   | Brand on paper | Ink on brand | White on brand | Brand on dark | Neutral on paper | Secondary                                     |
| --------- | -------------- | ------------ | -------------- | ------------- | ---------------- | --------------------------------------------- |
| Signal    | 1.01 ✗         | 17.4 ✓       | 1.08 ✗         | 15.9 ✓        | 4.15 ◐           | ink on lilac 10.2 ✓; lilac on paper 1.69 ✗    |
| Cobalt    | 9.99 ✓         | 1.75 ✗       | 10.7 ✓         | 1.59 ✗        | 4.20 ◐           | none                                          |
| Morph     | 1.28 ✗         | 14.6 ✓       | 1.28 ✗         | 13.3 ✓        | 4.71 ✓           | ink on sage 6.81 ✓; sage on paper 2.75 ✗      |
| Petrol    | 1.05 ✗         | 16.3 ✓       | 1.15 ✗         | 14.8 ✓        | 4.11 ◐           | petrol on paper 14.9 ✓; lime on petrol 14.1 ✓ |
| Vermilion | 3.38 ◐         | 4.95 ✓       | 3.59 ◐         | 4.75 ✓        | 13.5 ✓           | none                                          |
| Fine      | 3.92 ◐         | 4.46 ✗       | 4.20 ◐         | 4.06 ◐        | 13.4 ✓           | none                                          |

### How each palette is used

The roles are: the primary action, the selected sidebar pill, the List/Board switch, focus rings,
the Needs-you count mark and links. A fill always carries the text colour named with it. A "line" is
a focus ring or link text, which must reach 4.5:1 on paper.

Where a board colour cannot pass, one shade of the same hue is derived and marked _derived_. Only
Cobalt, Vermilion and Fine need one. The neutral swatch is never used for text: at about 4.2:1 on
paper it misses 4.5:1. It sets nothing in dark mode either, because dark greys are neutral greys
shared by all palettes.

| Palette   | Light: fill / text on it          | Light: line (focus, links)                                  | Dark: fill / text on it         | Dark: line                                                    |
| --------- | --------------------------------- | ----------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------- |
| Mono      | ink `#1c1c1e` / white             | ink, links underlined                                       | `#ededed` / `#121212`           | `#ededed`, links underlined                                   |
| Signal    | yellow / ink                      | ink, links underlined (yellow can never be a line on paper) | yellow / ink                    | yellow                                                        |
| Cobalt    | cobalt / white                    | cobalt                                                      | _derived_ `#7a90ff` / ink (6.5) | `#7a90ff` (6.0)                                               |
| Morph     | lime / ink                        | ink, links underlined                                       | lime / ink                      | lime                                                          |
| Petrol    | lime / ink; links in petrol       | petrol `#092426` (14.9)                                     | lime / ink                      | lime                                                          |
| Vermilion | vermilion / ink (4.95)            | _derived_ `#c4300e` (5.2)                                   | vermilion / ink (5.2)           | _derived_ `#fb5a3a` (4.8 on menus; the board shade reads 4.2) |
| Fine      | _derived_ `#5560a8` / white (5.8) | _derived_ `#5560a8`                                         | _derived_ `#8a93d6` / ink (6.5) | `#8a93d6` (5.9)                                               |

Secondary colours are used only where they pass. Signal's lilac and Morph's sage tint the text
selection highlight, with ink text on it. Petrol's petrol is the light theme's link and focus colour.
In dark mode no secondary is used: the brand is the only colour there, besides the status marks.

The palettes also need care in a few places:

- **The Supervisor character is yellow.** Next to Signal's yellow sidebar pill and switch, it stops
  being the only yellow on screen. See the report in `directions-v4.md`.
- **Vermilion is close to the destructive red.** A primary button and a "Delete" now look alike, and
  only the label tells them apart.
- **Paper tints.** Cobalt's `#F5F7FF` and Petrol's `#EDF7F5` are tinted papers. They are allowed in
  light mode only. Dark mode uses the same neutral greys for every palette.

## 2. Mobbin research (searched 10 Dec 2026, web platform)

| Finding                                                                                                                                                                | Source                                                                                                                                                    | What we take                                                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| A floating composer over a dimmed, blurred page: a white panel, a faint edge, one soft shadow.                                                                         | [Ferndesk](https://mobbin.com/screens/0e209d9a-bd32-4bfc-9818-acd69949f45e)                                                                               | The composer as one clear surface, its edge visible. The dim behind it is flat.                              |
| The composer sits as a white card at the foot of a pale chat page, with one soft ambient shadow and no divider above it.                                               | [Unify](https://mobbin.com/screens/09c29920-400c-4d21-9eba-b057f8759c50)                                                                                  | Where to type is shown by surface and edge, not by a rule across the page.                                   |
| A pop-up composer that is clearly one surface over a page with lines still in it.                                                                                      | [Campsite](https://mobbin.com/screens/ad6cdd6b-49b3-4c11-a68a-d8add5553717)                                                                               | The counter-example: the lines in the page behind compete with the floating layer.                           |
| The command palette is a translucent dark layer over the app, which is still faintly legible through it. Its groups are set by small section labels, with no dividers. | [Vapi](https://mobbin.com/screens/593d7acd-2e16-4365-bcd6-02ce52f48f3b)                                                                                   | Neutral glass in dark. Grouping by label and spacing inside menus.                                           |
| A menu made of groups split by thin rules, with a coloured selection inside it.                                                                                        | [Trello](https://mobbin.com/screens/1583ec14-30be-4ca2-8696-e462aaa4b8ef), [Confluence](https://mobbin.com/screens/a40d948f-abcb-45c3-8d0e-7494c644b045)  | The counter-example: each rule is replaceable by 8px of space. A blue-tinted dark grey is what round 4 bans. |
| A dark account menu with groups split by space and short labels, and selection as a neutral pill.                                                                      | [Whop](https://mobbin.com/screens/14b22bc9-05e9-4e2a-bddf-b9c29803c065)                                                                                   | A neutral grey menu; a pill for the selected item.                                                           |
| Settings as a single column: section titles at about 15px with space above, rows separated by space only.                                                              | [Wise](https://mobbin.com/screens/7e7def86-cd0a-4342-9308-a0f2dc21bfa7)                                                                                   | Settings rows grouped by spacing, a 15px title per page.                                                     |
| Settings groups as small uppercase labels over rounded groups, with about 24px between groups.                                                                         | [Delphi](https://mobbin.com/screens/679daf4c-0308-43c8-addb-a49470fa383c)                                                                                 | 20–24px between groups and 8px inside, with labels instead of rules.                                         |
| Settings groups as tinted panels on a tinted canvas, with a hairline only around the inner group.                                                                      | [Tines](https://mobbin.com/screens/8aa45368-2fdf-428d-991e-0c39d33fbb54)                                                                                  | Tone steps between canvas and panel. The nested inner group is not taken.                                    |
| Settings rows divided by rules inside bordered groups.                                                                                                                 | [Navattic](https://mobbin.com/screens/9a8cf272-67e8-4782-8792-f2711dcb09d9), [Spellbook](https://mobbin.com/screens/0b128b78-18fc-4eb4-996f-c48557c1d602) | The counter-example to round 4: what removing the lines replaces.                                            |

What the research found:

- The pages that read calmest separate groups with space and a short label. Line-heavy pages read
  like spreadsheets.
- Translucent layers look like glass only where something passes beneath them: a page under a menu,
  a dialog or a palette. Over a flat canvas, a frosted sidebar is just a tone.
- No macOS-style frosted desktop sidebar came up in the web set. The browser build cannot see the
  desktop behind the window, so the sidebar's glass shows only the canvas.

## 3. Plan

| Part               | What changes                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Glass              | Glass is used on the sidebar, the composer, menus, popovers, hover cards, toasts, tooltips, and the Needs-you popup and its reply line. Each is translucent with a 20px blur, a 1px light inner edge, and one ambient shadow (16px, 6%). Cards, rows and the reading area stay solid. The composer turns solid while an overlay is open, so at most three layers are blurred. Reduced transparency makes every glass layer solid. |
| Monochrome dark    | Every dark grey has r = g = b, and the dark greys are the same for all palettes.                                                                                                                                                                                                                                                                                                                                                  |
| Spacing over lines | The border token is transparent in Soft. Lines come back only where two scrolling areas meet, in tables, and for fields and the composer.                                                                                                                                                                                                                                                                                         |
| Review fixes       | The composer gets a visible edge. The Needs-you popup gets a flat dim. The Supervisor chat runs between its header and the composer. Light surfaces are one clear step apart. Page and dialog titles are 15px.                                                                                                                                                                                                                    |
| Palettes           | `?palette=` sets `data-palette` on the root, remembered locally. Each palette sets brand, text on brand, line, paper and ink, for light and dark.                                                                                                                                                                                                                                                                                 |
