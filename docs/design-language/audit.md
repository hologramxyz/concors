# Design language audit

Exploration only (branch `explore/design-language`, from `origin/prototype-bot-workflow`). Phase 1 of
the design system upgrade: what the current system is made of, and where the clunk comes from.
Written 2026-12-09.

Baseline screenshots are in [screens/design-language/baseline/](../../screens/design-language/baseline/),
light and dark, 1440 × 900 at 1x, all taken by `e2e/design-language/capture.record.ts` from the same
scripted story (`e2e/design-language/daemon.ts`). File names are `<screen>-<theme>.png`; the screen
codes are listed at the end.

## 1. What the system is made of

Sources read: `apps/desktop/src/styles.css`, `apps/desktop/src/components/ui/*`,
`docs/brand-theme.md`, `docs/button-styles.md`, `docs/dialog-styles.md`,
`apps/desktop/src/mobile/mobile.css`, plus a count of utility classes across the 200 desktop
component files (tests and `mobile/` left out).

### Colour

| Token                  | Light                               | Dark            | Notes                                                      |
| ---------------------- | ----------------------------------- | --------------- | ---------------------------------------------------------- |
| `--background`         | `#eeede8` paper                     | `#111111`       | Mobile overrides to `#f4f3ef` / `#141414`                  |
| `--sidebar`            | `#e2e1db`                           | `#0b0b0b`       | The sheet and sidebar differ by one tone step              |
| `--card`               | `#ffffff`                           | `#1b1b1b`       | Rarely used; most cards use `bg-background` and a border   |
| `--popover`            | `oklch(1 0 0)`                      | `#1f1f1f`       |                                                            |
| `--foreground`         | `#20211f`                           | `#ededed`       | Primary = foreground (ink); the brand's "accent" is ink    |
| `--muted-foreground`   | `#65665f`                           | `#a0a0a0`       | The only secondary text colour; no third step              |
| `--raised-fill`        | foreground 12%                      | foreground 10%  | Hover and selected fills, `--muted`, `--secondary`         |
| `--accent`             | `oklch(0.955 0 0)`                  | `#292929`       | Menu item highlight; a different grey from `--raised-fill` |
| `--border` / `--input` | `#d3d3cb`                           | white 8% / 10%  | Light borders are opaque and fairly dark on paper          |
| `--link`               | `#335dce` Concors blue              | `#7d98e3`       | The one colour in prose; kept in every direction           |
| status                 | success, warning, destructive oklch | lifted versions | Warning is the "Needs you" dot and count                   |

Hard-coded colours outside tokens: `#0002` in `.message-rail-preview`, `bg-black/10` dialog overlay,
brand marks for providers (expected), four hex shadows in `mobile.css`.

### Radius

One base, `--corner-radius` 0.375rem (about 4.9 px at the 13 px root), with seven multiples
(`xs` 0.4× to `4xl` 2.6×), and a user preference (square / subtle / rounded). In use across feature
files: `rounded-md` 105, `rounded-lg` 85, `rounded` 74, `rounded-full` 68, `rounded-xl` 39,
`rounded-sm` 21, `rounded-2xl` 8. Buttons use `min(var(--radius-md), 12px)`, menus
`radius-md + 0.25rem`, dialogs `rounded-xl`, chat code blocks `radius-xl`. So a menu, the button that
opens it, the dialog over it and a card under it all have different radii (about 3.9, 6.6, 6.8 and
4.9 px).

### Spacing

Tailwind's 0.25rem step at a 13 px root (3.25 px per step). Gaps in use: `gap-2` 236, `gap-3` 107,
`gap-1.5` 59, `gap-1` 58, `gap-4` 35, `gap-2.5` 18, plus 3.5, 5, 6, 7 and two pixel values. Card
padding is `p-3` (9.75 px) on Kanban cards and `p-6` (19.5 px) in dialogs.

### Type

Root 13 px. Tokens: `text-ui` 13, `xs` 12, `sm` 14, `base` 16, `lg` 18, `xl` 20, `2xl` 24. Chat
prose and the composer 15 px (line 24 and 21), reasoning 13, code 12. Feature files also use
`text-[11px]` 18 times, `text-[10px]` 6, `text-[9px]` 2, `text-[15px]` 8 and one each of 12, 13,
14, 16 and 22. Use counts: `text-xs` 358, `text-sm` 282, `text-ui` 138. **In practice the app uses
about eleven text sizes**, and 13 and 14 sit side by side as the two "body" sizes (`text-ui` in the
sidebar, `text-sm` in menus and buttons' base class). Weights: `font-medium` 170, `font-semibold` 36.

### Shadow and elevation

| Surface              | Edge                        | Shadow                     |
| -------------------- | --------------------------- | -------------------------- |
| Dialog               | `ring-1 ring-foreground/10` | none                       |
| Dropdown menu        | ring-1                      | `shadow-md`                |
| Submenu              | ring-1                      | `shadow-lg`                |
| Hover card           | ring-1                      | `shadow-md`                |
| Tooltip              | ring-1, blur, 60% fill      | none                       |
| Toast (chat deleted) | 1 px border                 | `shadow-md`                |
| Message rail preview | 1 px border                 | `0 4px 14px #0002`         |
| Kanban card          | 1 px border                 | none                       |
| Composer, approvals  | 1 px border                 | none                       |
| Mobile sheets        | none                        | four different hex shadows |

Feature files also use `shadow-xs` 12, `shadow-sm` 7, `shadow-xl` 1 and two arbitrary shadows.

### Motion

| Where                                    | Duration                  | Easing                           |
| ---------------------------------------- | ------------------------- | -------------------------------- |
| Dialogs, menus, hover cards (enter/exit) | 100 ms                    | tw-animate default (ease)        |
| Tooltips                                 | tw-animate default        | default                          |
| Buttons, inputs, badges                  | 150 ms (Tailwind default) | `cubic-bezier(.4,0,.2,1)`        |
| Sidebar collapse, workspace inset        | 240 ms                    | `cubic-bezier(.22,1,.36,1)`      |
| Files sidebar                            | 220 / 180 ms              | same, and `ease`                 |
| Sidebar lists, collapse panels           | 200 ms                    | `cubic-bezier(.2,0,0,1)`         |
| Tabs open / close / slide                | 180 ms                    | `cubic-bezier(.2,0,0,1)`         |
| Chat ↔ Kanban crossfade, avatar glide    | 240 ms                    | `ease` and the glide's own curve |
| Toast enter                              | 200 ms                    | default; **no exit**             |
| Message rail ticks                       | 140 ms                    | `ease-out`                       |
| Resize handle, tab fades                 | 120 ms                    | `ease` / `ease-out`              |
| Working shimmer                          | 2 s loop                  | `ease-in-out`                    |
| Mobile                                   | 140–280 ms (8 values)     | five curves                      |

**Nine durations and five easings on the desktop, none of them tokens.** Each is a literal in the
rule or component that uses it. Reduced motion is honoured in every CSS rule above and in the JS
glides (`reduced-motion.ts`, `collapse.tsx`, `kanban-glide.ts`).

### Where values disagree

- Text sizes 13 (`text-ui`) and 14 (`text-sm`) both act as body text; the shared Button sets
  `text-sm` then overrides to `text-ui`.
- Radii: button, menu, dialog and card differ (above).
- Hover fills: `--raised-fill` (buttons, sidebar), `--accent` (menu items, a different grey),
  `bg-muted` (= raised fill), `bg-accent/40` (Kanban cards), `bg-primary/80` (filled buttons).
- Overlays: some have a ring and no shadow, some a border and a shadow.
- Mobile keeps its own durations, curves, shadows and backgrounds.

## 2. Key screens

All exist on this branch.

| Code | Screen                                                                   |
| ---- | ------------------------------------------------------------------------ |
| a1   | Workspace chat mid-turn: reads, a command waiting for approval           |
| a2   | The same chat after the turn finished                                    |
| b1   | Composer with the model picker open                                      |
| b2   | Composer with the thinking menu open                                     |
| c1   | Sidebar with the team at work, Supervisor chat with three needs-you rows |
| c2   | Switched to another chat                                                 |
| d1   | Settings (Appearance; desktop settings are a page, not a dialog)         |
| d2   | A dialog: New bot                                                        |
| d3   | A menu: a bot row's context menu                                         |
| d4   | A toast: "Chat deleted" with Undo                                        |
| e1   | Search                                                                   |
| f1   | Needs you review, 1 of 3                                                 |
| f2   | Needs you review at the question, an option picked, Submit hovered       |
| f3   | After the answer was submitted (Supervisor chat)                         |
| g1   | Kanban with cards in Needs you and Done                                  |
| g2   | Kanban with everything in Done                                           |
| h1   | First run: the Supervisor alone                                          |
| h2   | Empty new chat in a workspace                                            |
| i1   | Phone width (the mobile workspace demo), captured separately             |

Video of the same story's walkthrough: `../design-language-videos/baseline-light.webm` and
`baseline-dark.webm` (outside the repository).

## 3. Top clunk sources

Numbered so the references and directions can point at them. Each has the screen where it shows
and a one-line cause.

1. **Borders everywhere, at full strength in light.** Composer, approval card, Kanban cards,
   settings rows, toast and the workspace sheet are all outlined in opaque `#d3d3cb` on paper.
   (c1, g1, d1, d4, a1) Cause: `--border` is an opaque mid-grey and cards use `border` rather than
   elevation.
2. **Four elevation styles for one idea.** Dialogs have a ring and no shadow, menus a ring and a
   shadow, the toast a border and a shadow, Kanban cards a border only. Nothing reads as "the same
   kind of lifted thing". (d2, d3, d4, g1) Cause: each component chose its own edge.
3. **Things appear in one frame.** Switching chats swaps the pane; new activity rows, tool calls,
   Needs-you rows and Kanban cards pop in; a finished turn's rows collapse into "Ran 2 commands" at
   once. (c2, a1 → a2, c1, g1; baseline videos) Cause: no shared enter/exit for list items or pane
   content.
4. **Nine durations, five curves.** 100 ms overlays next to 240 ms sidebars and 150 ms buttons; the
   same gesture feels quick in one place and slow in the next. (all; videos) Cause: motion values are
   literals, not tokens.
5. **Weak press and hover.** Filled buttons fade to 80% on hover and move 1 px on press; menu items
   and sidebar rows switch fill instantly with no transition; Kanban cards change to `accent/40`,
   which is barely visible in dark. (b2, d3, g1) Cause: no shared interaction states.
6. **Eleven text sizes, two body sizes.** 13 in the sidebar, 14 in menus, 15 in chat and dialogs,
   plus 9–11 px badges. Hierarchy comes from size steps that are too close to read as steps. (b1,
   d1, e1, f2) Cause: no type scale beyond Tailwind's defaults and local `text-[…px]` values.
7. **Uneven density.** Kanban cards pad 9.75 px, dialogs 19.5 px; gaps mix 3.25, 4.9, 6.5 and 9.75
   px; the Supervisor's needs-you rows use three layouts (stacked, one row, finished). (c1, g1, d2)
   Cause: spacing chosen per component on a 3.25 px step.
8. **Overlays leave abruptly.** Dialogs and menus exit in 100 ms with a zoom from the centre; the
   toast has no exit at all and is cut. (d2, d3, d4; videos) Cause: tw-animate defaults, and the
   toast unmounts.
9. **Dark surfaces are flat.** Sheet `#111`, sidebar `#0b0b0b`, popover `#1f1f1f` with a 10% ring
   and no shadow: menus and dialogs barely separate from the page. (b1-dark, d2-dark, e1-dark)
   Cause: elevation is carried only by a faint ring.
10. **Status changes jump.** A row going from Working to Needs you to Finished changes height and
    layout in one frame; the "Working" text pulses at 2 s; the needs-you count changes without any
    cue. (c1 → f3, a1 → a2) Cause: status is a re-render, not a transition.
11. **Unclear hierarchy in the Supervisor chat.** Filled "Allow once" buttons on every row compete
    with the reply text; the floating Supervisor name pill sits over the timeline. (c1) Cause: every
    action is a primary button and there is no quieter tier.
12. **Flat completion moments.** A finished turn ends with "Worked for 52s"; a submitted answer makes
    the card vanish; a card reaching Done simply appears there. Nothing says "done" in the moment.
    (a2, f3, g2) Cause: no completion state in the system.
13. **Segmented controls and tabs jump.** The Chat/Kanban switch and the tab strip move their
    selected fill in one frame, while the content under them crossfades over 240 ms. (g1, c2) Cause:
    no indicator motion.
14. **Toast placement fights the pane header.** "Chat deleted" sits over the chat's own header row.
    (d4) Cause: fixed `top-14` centred, outside any toast system. Layout, so noted only.

What is already good and stays in every direction: the Chat ↔ Kanban crossfade with the gliding
avatar, the sidebar list collapse, tab open and close, and reduced-motion handling in all of them.
