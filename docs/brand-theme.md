# Concors client brand

Reference: `concors-web` main, commit `7397675`, specifically `src/styles.css`,
`src/App.tsx`, `src/main.tsx`, and `public/favicon.svg`.

These rules describe the default **Concors** palette. Settings → Appearance also offers
optional color palettes and custom theme files; see [Color themes](themes.md). Selecting
Concors restores the original styles. Palette choices preserve the typography, spacing,
and geometric brand mark.

The default look comes from the design system (`docs/design-system/README.md`): Soft with the
Signal palette.

- Primary actions are ink with white labels in light and white with ink labels in dark. The
  attention colour is never on a switch, focus ring or selection; it is always a fill, never text or
  a thin line on paper.
- The selected sidebar row is an ink pill with white text in light, a lighter neutral grey pill
  with white text in dark. The Needs-you count is a pill in the attention colour, the Supervisor bot's, yellow by default: it means "this needs you", nothing else.
- Focus rings are ink in light and white in dark. Links are ink (white in dark) and underlined.
- Surfaces are neutral greys mixed from ink and paper in light, and neutral greys with red = green =
  blue in dark. Groups are set apart by space, not lines. Text selection is lilac in light and
  neutral grey in dark.
- Geist typography and the geometric brand mark stay. Cobalt and the other palettes remain
  optional colour themes.
- Geist and Geist Mono are bundled locally for offline desktop/mobile use.
- The sign-in wordmark and browser favicon reuse the current geometric brand mark.

The dense workspace keeps its current tabs, pane geometry, and controls. Landing-page
reveal effects, large uppercase marketing headings, and decorative grids aren't applied
inside work panes.

Terminal colors are explicit ANSI palettes for light and dark themes, with ANSI blues,
readable red/green/yellow/cyan/magenta colors, matching pane chrome, and a 12px Geist Mono
font. Normal output uses weight 400; ANSI bold uses weight 600 so prompts and CLI headings retain
emphasis without the heavy default 700. A 1.1 line-height keeps rows compact (17px with the bundled
font in Chromium at 1× scale). Switching the app theme updates the renderer without restarting its session.
Application-specified indexed and true-color values are preserved.

## Desktop text sizes

The root remains 13px to preserve the compact rem-based spacing. The type scale is five even sizes
from the design system: 12px for metadata, counts and captions; 14px (`text-ui`, `text-sm`) for UI
text, buttons, inputs, the sidebar and chat; 16px for page and dialog titles; 20 and 24px for page
and empty-state headings. Line heights sit on the 4px grid. Terminal text uses 12px with a block cursor; the code editor uses 14px. Inline code may use a
relative size, but fenced code inherits its block's full size.
