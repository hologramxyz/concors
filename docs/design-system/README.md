# The Concors design system

This is the one place the desktop app, the phone layout and the browser build take their look from.
It has two parts:

- **design tokens**, the single source of truth for every value;
- **shared components** built only from those tokens, documented and tested in Storybook.

The look is **Soft with the Signal palette**: neutral surfaces, a monochrome primary, yellow only for what needs you, groups
set apart by space rather than lines, and glass only on floating layers.

**To open Storybook,** run `pnpm --filter @concors/desktop storybook` and open
<http://localhost:6006>. Start with **Foundations** (colour, contrast, type, spacing, radii, motion,
layout, glass, the ban list, attention and the primary action), then the **UI** components. The page
frame (sidebar, gutters, header row, content widths, spacing roles) is in [layout.md](layout.md).
What was settled and why is in [decisions.md](decisions.md).

## Principles

1. **Minimal.** One surface per card and one colour that means something (attention). No decoration that carries no meaning.
2. **Soft.** Depth comes from tone (canvas, surface, raised, sunken) and from glass on floating
   layers. The only shadow is the floating elevation (`--ds-shadow-floating`: two faint layers in
   light, nearly none in dark) under menus, popovers, toasts and dialogs.
3. **Spacing over lines.** Groups are set apart by space (8px between related items, 16 between groups, 32 between sections;
   see [layout.md](layout.md)) and by a section label. Menus and popovers are the exception: a 1px divider (`--ds-border-default`), inset by the menu's padding
   with 4px above and below, sits between their groups, above a group's label and never inside a labelled group. Elsewhere only four lines stay: the split-pane seam (the same line between a pane and a side panel beside it), the files sidebar's
   edge, table cells, and the composer's faint edge (the composer has no focus edge: its raised surface sets it apart). Fields (inputs, textareas, input groups, selects
   and search fields) are marked by their fill (`--ds-fill-control`, a step above any surface)
   inside a faint 1px edge (`--ds-border-default`, `--ds-border-hover` under the pointer); the edge
   that reaches 3:1 is the full-ink focus edge (`--ds-focus-ring`). Checks and radios keep a 3:1
   outline (`--ds-border-field`); cards, rows and panels have no outline.
4. **One attention colour.** Attention uses one colour: the Supervisor bot's colour, yellow by default.
   Pill text is ink or white by perceived contrast. It marks what needs the person: the Needs-you
   count and label, the next step on a Needs you card, needs-you marks, Waiting for approval, the API
   key pill and attention notices. It is always a fill with text or an icon on it.
   (Perceived contrast is APCA: the larger Lc, at 60 or more. Where neither reaches it the pill alone
   is a little darker: `attentionPill`, `team/attention-colour.ts`. `useSupervisorAttention`,
   `team/supervisor-attention.ts`, sets another colour on the whole app. Foundations → Colour →
   Attention shows all twelve.)
   Small marks on light surfaces are darker, to reach 3:1 (`--ds-attention-mark`); on dark they are
   the colour itself. Lilac is only for text selection.
   Everything else is neutral grey; dark greys have red = green = blue.
5. **A monochrome primary, one per view.** The primary action is ink with white text in light and
   white with ink text in dark; the send button, the List/Board thumb and the focus ring follow
   it. In a bot's own chat Send alone is in the bot's colour, as your messages there are, with ink or
   white on it at 3:1 or more; Stop stays primary. The selected sidebar row is an ink pill in light and a lighter grey pill with white text in
   dark. No button but the next step on a Needs you
   card, and no switch, focus ring or selection, is in the attention colour. At
   most one primary action per screen, popup or dialog. Actions on rows and cards are secondary
   (neutral) by default, and so are the answer buttons on Needs-you rows and cards. Foundations →
   Rules → Primary shows right and wrong side by side.
6. **Readable.** Every text pair reaches 4.5:1 and every control 3:1, in light and dark. A test
   checks this.

### The ban list

- Gradients and colour washes. The one exception is the Edge fade, where a scroll area's content ends (Foundations → Edge fade).
- Big or hard shadows, and glows.
- Serif fonts, or any font other than Geist and Geist Mono.
- Cards inside cards.
- Tinted greys in dark mode.
- "·" as a separator, and added helper text or labels.
- A description under a page's header.
- An empty state drawn by hand.

## Token layers

All tokens live in `apps/desktop/src/design-system/tokens.ts`. `tokens.css` is generated from it,
and `tokens.test.ts` fails if the two differ, so no value is written twice.

| Layer         | What it holds                                                             | Examples                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Primitive** | Raw values. Only semantic and component tokens use them.                  | `--ds-color-yellow-500`, `--ds-color-dark-850`, `--ds-space-2` (8px), `--ds-radius-lg` (16px; radii are 8, 12, 16, 24 and a pill), `--ds-font-size-14`, `--ds-motion-duration-enter`, `--ds-blur-glass`, `--ds-z-modal`                                                                                                                                                                                                                                                                                                                                                                                                         |
| **Semantic**  | What a value is for, with a light and a dark value. Components use these. | `--ds-canvas`, `--ds-surface`, `--ds-surface-raised`, `--ds-surface-sunken`, `--ds-surface-disabled`, `--ds-glass` and `--ds-glass-solid`, `--ds-text-primary`, `-secondary`, `-tertiary` and `-disabled`, `--ds-action` (the primary: ink, white in dark) with `-hover`, `-pressed` and `--ds-text-on-action`, `--ds-attention` (yellow) with `--ds-text-on-attention` and `--ds-attention-mark` (darker on light), `--ds-selected` and `--ds-on-selected`, `--ds-needs-you` (yellow), `--ds-focus-ring`, `--ds-border-default` (8%) and `--ds-border-subtle` (4%), `--ds-status-*` with `-bg`, `--ds-scrim`, `--ds-edge-fade` |
| **Component** | A value only one component needs.                                         | `--ds-composer-*`, `--ds-sidebar-row-*`, `--ds-segmented-*`, `--ds-toast-*`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Using tokens

- **In CSS:** `var(--ds-surface-raised)`.
- **In Tailwind:** the semantic colours are Tailwind colours, for example `bg-surface`,
  `bg-surface-raised`, `text-fg-secondary`, `bg-action text-on-action` (the primary), `bg-attention text-on-attention`, `bg-attention-mark`,
  `bg-selected text-on-selected`, `bg-needs-you text-on-needs-you`, `ring-focus`,
  `bg-fill-hover` and `text-status-danger`. The scales are `p-ds-2`, `gap-ds-3` and `rounded-ds-lg`.
  Type sizes use Tailwind's own names, which resolve to the five even token sizes: `text-xs` (12),
  `text-ui`, `text-sm` and `text-base` (14), `text-lg` (16; page and dialog titles use `ds-page-title`, 16 medium), `text-xl` (20) and `text-2xl`
  (24, headings); line heights sit on the 4px grid. The app's `cn`
  merges Tailwind classes and does not know custom size or radius names: it reads a class such as
  `text-ds-14` as a colour and drops it beside `text-fg-secondary`, and it keeps two radius
  classes side by side instead of letting the later one win. To override a radius, use `!`
  (`rounded-ds-pill!`). Timing is `duration-(--ds-motion-duration-fast)` and `ease-ds-out`.
  Glass and floating surfaces are `ds-glass` and `ds-floating`.
- **In TypeScript:** `ds["text-secondary"]` gives `var(--ds-text-secondary)`, and
  `resolveSemantic("dark")` gives the literal values. The contrast check uses the literal values.

`action` is the primary action and `attention` is the yellow. Tailwind's `accent` stays shadcn's
hover fill (a deprecated alias); the design system has no `accent` token any more.

Radii are 8 (small parts), 12 (fields, the segmented track), 16 (cards, menus,
popovers, toasts), 24 (dialogs, sheets, the phone drawer, the composer) and a pill (buttons, sidebar rows,
counts). Tailwind's `rounded-*` names map onto them: `xs`, `sm` and `md` 8, `lg` 12, `xl` 16, `2xl`
and up 24. Square corners set them all to 0; rounded moves each one step up (xl to 32).

### Glass and the native sidebar blur

Glass (`ds-glass`, `--ds-glass`) is a translucent raised surface (white at 48% in light, the raised
grey at 64% in dark, so it is lighter than what it floats over) with a 32px backdrop blur that also lifts what is behind it: 180% saturation, and
106% brightness in light, 112% in dark (`--ds-glass-brighten`). Its rim is one hairline, drawn once on the border:
half a pixel (`--ds-glass-rim-width`), so one device pixel on a sharp screen, and one pixel on a 1x
screen. It is a gradient (`--ds-glass-rim`): a glint at the top left corner (white at 70% in light, 22%
in dark), fading along both sides to a faint line at the far one. On a 1x screen, where it is twice as
wide, it has half the light (`--ds-glass-rim-1x`: 35% in light, 11% in dark), so it looks as thin. Inside its foot is a soft shade
(`--ds-glass-shade`). Dialogs (`ds-floating`) are solid and only have a faint line along their top
(`--ds-floating-edge`); the Needs you popup's ask box has the rim (`ds-glass-rim`). The Sidebar card has a lighter blur (8, `--ds-blur-edge-4`) and, in dark, a light tint in place of the grey
(`--ds-fill-control`), so the list is still there through it, and no brightening, or the text on it would fall under 4.5:1. Glass needs something behind it: the
list goes on under all the cards, dimmed as far as 4.5:1 for their text takes, and nothing around
them may cut off their shadow. The
contrast check measures text on it over busy content (the surface with 25% of the text colour on
it): every text level stays at 4.5:1 or more. With reduced transparency it is solid
(`--ds-glass-solid`). Glass is never laid over photos: over a large, dark, solid area such as a dark
photo, secondary text on light glass falls to about 3:1, and that case is accepted because the app
puts glass only over its own interface.

On the macOS desktop app the sidebar uses the system's own blur: the window is transparent with
the sidebar material behind it, and `styles.css` lays the canvas tone over it at 55% when
`data-window-inset` is set. In dark that is lighter than the canvas, so
the Sidebar card's tint is 4% there and the list under it dimmer. Everywhere else, and with reduced transparency, the canvas is solid.
To check it, run `pnpm desktop:dev` on a Mac and look at the sidebar over a busy wallpaper, in
light and dark, with the window active and inactive.

### Text strengths

Text is one ink (`--ds-text-ink`: ink in light, white in dark) at three strengths: primary 90%,
secondary 55% (62% in light, where 55% misses 4.5:1 on every surface) and disabled 40%. Tertiary
is the same as secondary. Fills and lines mix from the same ink. UI text is spaced -0.005em; mono
keeps its own spacing.

### Density

Icon buttons 28px; menu items 32px (14px text on a 20px line, padding 6 by 8, menus padded 4; command items the same); tabs 28px, in the band across the top of the window, where every other page has its title (at the panel's left edge) and its actions (at the right), so the panel starts with the page's content; icons 14px in menus, or 16px throughout a menu that lists agents, so their marks match the composer and every label lines up; a chat's activity row and its steps are 12px on a 16px line, secondary, with 14px icons; nav and sidebar rows 36px;
list rows with an avatar 52px (avatar 36, medium title, one-line preview in secondary). Section
labels are the size of the rows under them, medium weight and primary text: hierarchy comes from
weight and text strength, not size.

### Motion

Four lengths, each with a shorter one for leaving: `fast` (100 and 70ms) for hover, press and colour,
`quick` (150 and 100) for menus, tooltips and icons, `base` (200 and 140) for anything that changes
size or place, and `slow` (240 and 160) for dialogs, side panels, sidebars and panes. Three curves:
`move` for size and place, `out` for appearing, `in` for leaving. The rules, and the components that
follow them, are in [motion.md](motion.md).

### Naming

- Every token is `--ds-` followed by a kebab-case name.
- A primitive is named by what it **is**: `color-dark-850`.
- A semantic token is named by what it is **for**: `surface-raised`.
- A component token starts with its component: `composer-edge`.
- Text colours are `text-*` in CSS and `fg-*` in Tailwind, so the class does not read
  `text-text-primary`.

### Light, dark and colour themes

- Light values sit on `:root` and dark values on `.dark`, the app's existing light/dark switch.
- Settings → Appearance colour themes map onto the semantic tokens at run time
  (`theme/color-theme.ts`). Each theme's accent becomes the primary action and the focus ring; no theme changes the attention colour.
- **Concors**, the default, sets nothing: its look is the tokens themselves, which is Signal.

### Old names are aliases

The names the app used before (`--background`, `--foreground`, `--primary`, `--muted-foreground`,
`--border`, `--sidebar`…) remain in `styles.css` as aliases of the semantic tokens, each marked
deprecated. Screens that still read them take the new look without changes.

Two of them change meaning:

- `--border` is now `--ds-divider`, which is transparent. That is spacing over lines.
- `--primary` stays ink (white in dark), because status dots, spinners and avatars draw with it.
  The primary button reads `--ds-action`.

### The phone layout

The phone layout uses the same tokens. Shared primitives grow to the 44px touch target
(`--ds-size-touch`) under a coarse pointer. One exception: the phone's work area colour comes from
the protocol (`mobileThemeBackground`), so the native shell around it matches, and it is still the
old warm paper in light until that value changes.

## Components

Everything is in `apps/desktop/src/components/ui`, with a story beside each component. The story
tests render every story in light and dark and fail on an accessibility violation, contrast
included.

| Component                          | What it is for                                                                                                                                                                                                                                                                                                               |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button                             | Primary (ink, white in dark), secondary and outline (a faint fill), ghost, destructive, link. Text actions are pills; icon-only buttons are square.                                                                                                                                                                          |
| Badge, Kbd                         | Labels and keys                                                                                                                                                                                                                                                                                                              |
| Input, Textarea, Input group       | Fields: a faint fill, no outline; focus draws the ring                                                                                                                                                                                                                                                                       |
| Tooltip, Hover card, Dropdown menu | Glass overlays                                                                                                                                                                                                                                                                                                               |
| Dialog, Mobile drawer              | Solid floating surface on a flat scrim; a bottom sheet on a phone                                                                                                                                                                                                                                                            |
| Command                            | Search and command list                                                                                                                                                                                                                                                                                                      |
| Separator                          | Keeps its place, draws nothing                                                                                                                                                                                                                                                                                               |
| Surface, Card                      | Tones; one surface per card                                                                                                                                                                                                                                                                                                  |
| Glass surface                      | A frosted floating layer                                                                                                                                                                                                                                                                                                     |
| Segmented control                  | List/Board style, with a sliding ink thumb (white in dark)                                                                                                                                                                                                                                                                   |
| Tabs                               | One sliding indicator                                                                                                                                                                                                                                                                                                        |
| Sidebar item                       | Icon, label and trailing count. Selected is an ink pill, or a lighter grey pill with white text in dark.                                                                                                                                                                                                                     |
| Count mark                         | The yellow Needs-you count, or a neutral count                                                                                                                                                                                                                                                                               |
| Status mark                        | Working, needs you, ready, done, failed                                                                                                                                                                                                                                                                                      |
| List row, List group               | Rows grouped by space under a section label                                                                                                                                                                                                                                                                                  |
| Section label                      | The label that replaces a dividing line                                                                                                                                                                                                                                                                                      |
| Toast                              | A glass toast with a real exit (it stays mounted while it leaves)                                                                                                                                                                                                                                                            |
| Empty state, Skeleton              | Nothing yet; loading                                                                                                                                                                                                                                                                                                         |
| Sidebar card                       | A notice floating on glass at the foot of a sidebar's list: radius 16, 12 inside, one small button, the × in its top right corner                                                                                                                                                                                            |
| Composer shell                     | The soft hero: raised surface, 24px corners, 16px inner gaps measured to what is seen (99 tall empty, its text area two lines and 8; the send circle 10 from the right and the bottom), one faint edge, no shadow and no focus edge (the caret shows focus); 28px round tool buttons and a filled send button                |
| Edge fade                          | The one way a scroll area fades at an edge: the content goes to nothing over 32 (lists, menus, popovers, tabs, sidebars) or 48 (conversations; 32 on a phone, under its header) on one curve, with a 1, 2, 4 and 8px blur; only while there is content past that edge; without the blur under reduced transparency or motion |
| Scroll area                        | Scrolling with the Edge fade                                                                                                                                                                                                                                                                                                 |

## How to add a token

1. Add it to `tokens.ts` in the right layer. Point a semantic or component token at a primitive
   (`"{color.dark.850}"`), never at a new literal, unless it is a translucency.
2. Run `pnpm --filter @concors/desktop tokens` to regenerate `tokens.css`.
3. If text or a control is drawn in it or on it, add the pair to `design-system/contrast.ts`. The
   contrast test also fails if a new colour token is measured nowhere.
4. To use it in Tailwind, map it in the `@theme inline` block of `styles.css`.

## How to add a component

1. Build it in `components/ui` from tokens only: no hex, no `rgb()`, no Tailwind default shadow, no
   arbitrary duration.
2. Keep every state: hover, pressed, focus (`ring-focus`), selected, disabled, loading where it
   applies, reduced motion (`motion-reduce:`) and reduced transparency (use `ds-glass`, which turns
   solid).
3. Write a story file with every state. The story tests run it in light and dark, with axe.
4. If a screen already draws its own version, list it in the polish to-do
   ([audit.md](audit.md)) rather than changing the screen in the same change.

## Do and don't

| Do                                                                                             | Don't                                                                                      |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Use attention as a fill, with `text-on-attention` on it, and `attention-mark` for small marks. | Use yellow text, a yellow icon or a thin yellow line on light paper (1.4:1).               |
| Show the selected sidebar row as an ink pill, or a lighter grey pill in dark.                  | Make it, or any button, switch or focus ring, yellow.                                      |
| Give a view one primary action; make row and card actions secondary.                           | Put a primary button on every row or card, or two in one dialog.                           |
| Show everything that needs the person in the one attention colour.                             | Give a bot its own attention colour, or use it on a link, focus ring, switch or selection. |
| Show a disabled primary in neutral grey (`bg-surface-disabled text-fg-disabled`).              | Fade or dim the primary.                                                                   |
| Give a card one surface and group its contents by space and a label.                           | Put a filled box or a strip inside a card.                                                 |
| Separate groups with 16px of space, sections with 32.                                          | Draw a line between list rows or settings rows.                                            |
| Use glass on menus, popovers, tooltips, toasts and the cards at a sidebar's foot.              | Use glass on cards in a page, rows, the reading area, or inside a scrolling list.          |
| Read timing from `--ds-motion-*`, and let reduced motion make it instant.                      | Hard-code `duration-200` or a `cubic-bezier`.                                              |
| Use the status colours as marks and text.                                                      | Fill a row or card with a status colour.                                                   |
| Use Geist, at 12, 14, 16, 20 or 24px.                                                          | Add a size or a typeface.                                                                  |
| Size a desktop button to its label, lined up with the text above it.                           | Stretch a button to the full width on desktop (a phone's may fill it).                     |

## Where things are

|                        |                                                                     |
| ---------------------- | ------------------------------------------------------------------- |
| Tokens                 | `apps/desktop/src/design-system/tokens.ts`, generating `tokens.css` |
| Contrast check         | `apps/desktop/src/design-system/contrast.ts` and `.test.ts`         |
| Foundations pages      | `apps/desktop/src/design-system/foundations/`                       |
| Components and stories | `apps/desktop/src/components/ui/`                                   |
| Audit and polish to-do | [audit.md](audit.md)                                                |
| Screenshots            | `screens/design-system/`, one folder per area, light and dark       |
