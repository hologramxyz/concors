# Design system audit (main, 2026-12-11)

This is the starting point for the Concors design system: what design values the app uses today,
where they live, and which ones are hard-coded outside tokens. It is also the to-do list for the
polish round. Nothing listed here was fixed in this branch unless it says so.

Method: a scan of `apps/desktop/src` (`.ts`, `.tsx`, `.css`; tests and stories excluded) for
literal values and Tailwind arbitrary values, plus a read of the shared components and of the
screens that build their own versions of them. Counts are uses / distinct values / files.

## 1. Values

### Colour

| Where                                                  | What                                                                                                                                                                                                                                                                | Hard-coded?                                                                                                              |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `styles.css` `:root` / `.dark`                         | The shadcn token set: background, foreground, card, popover, primary, secondary, muted, accent, destructive, border, input, ring, link, success, warning, sidebar, selection, raised fill. That is 31 names in light and 31 in dark, as hex and `oklch()` literals. | Tokens, but **literals live in the token block** with no primitive layer: 13 `oklch()` literals and about 20 hex values. |
| `theme/color-theme.ts` and `@concors/protocol` themes  | The seven bundled palettes and custom theme files, applied as inline `--token` values on `<html>`.                                                                                                                                                                  | Tokens (by name)                                                                                                         |
| `theme/terminal-palette.ts`, `theme/syntax-palette.ts` | ANSI and syntax colours per theme and mode, about 60 hex values.                                                                                                                                                                                                    | Hard-coded, **on purpose**: they are content colours, not UI. Out of scope for the UI tokens.                            |
| `startup/startup.css`, `theme/color-theme.ts`          | Startup background and text (`#eeede8`, `#20211f`, `#111111`, `#ededed`), repeated from `styles.css`.                                                                                                                                                               | **Duplicated literals**: three copies of the same four values.                                                           |
| `theme/color-math.ts`                                  | `#ffffff` and `#000000` as contrast targets                                                                                                                                                                                                                         | Fine (math)                                                                                                              |
| Components                                             | No hex in components. Colour comes through Tailwind token classes.                                                                                                                                                                                                  | —                                                                                                                        |
| Gradients (17 uses, 7 files)                           | `mobile/mobile.css` (scroll fades), `startup/startup.css`, `styles.css` (the chat's fade and `bg-raised-opaque`), `pull-requests/page.tsx` and `workspace/tab-strip.tsx` (`bg-linear-to` fades), `whats-new/previews.tsx` (a radial wash)                           | **Hard-coded.** `bg-raised-opaque` is a one-colour gradient (a solid fill). The rest are fades or washes.                |

### Type

| What            | Today                                                                                                                                                                                        | Hard-coded?                             |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Families        | Geist Variable and Geist Mono Variable, in `@theme`                                                                                                                                          | Tokens                                  |
| Root size       | 13px (`html`)                                                                                                                                                                                | Token-ish (in the base layer)           |
| Scale           | `--text-ui` 13 (line 1.4), `xs` 12, `sm` 14, `base` 16, `lg` 18, `xl` 20, `2xl` 24, `3xl` 30                                                                                                 | Tokens                                  |
| Arbitrary sizes | 45 uses, 11 distinct, 29 files: `text-[11px]` ×18, `[10px]` ×8, `[15px]` ×8 (dialog and command titles), `[13px]` ×3, `[9px]` ×2, `[17px]`, `[24px]`, `[22px]`, `[16px]`, `[14px]`, `[12px]` | **Hard-coded**                          |
| Weights         | `font-medium` ×172, `font-semibold` ×38, `font-normal` ×15, plus 16 `font-weight` literals in CSS                                                                                            | Tailwind steps; CSS literals hard-coded |
| Line heights    | `leading-relaxed` ×21, `leading-5` ×7, `leading-tight` ×3, `leading-6` ×3, `leading-snug` ×2, `leading-none` ×2, `leading-4` ×2, `leading-[18px]` ×1 (Button), plus CSS literals             | Mixed                                   |

### Spacing and size

| What                  | Today                                                                                                                                                                                                                                                                                             | Hard-coded?                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Scale                 | Tailwind's `--spacing` is `0.25rem`, and the root is 13px, so one step is **3.25px**: `p-2` is 6.5px. Buttons use pixels to escape this (`button-styles.md`).                                                                                                                                     | Token, but not a 4px grid                            |
| Arbitrary values      | 177 uses, 101 distinct, 71 files. The most common: `size-[5px]` ×14 (status dots), `size-[20px]` ×8, `px-[24px]` ×8 (chat), `p-[8px]` ×7, `max-w-[calc(100vw-24px)]` ×6, `px-[8px]` ×6, `ml-[7px]` ×5, `min-h-[32px]` ×4, `size-[16px]` ×4, `size-[18px]` ×3, `min-h-[44px]` ×3, `size-[10px]` ×3 | **Hard-coded**                                       |
| Layout constants      | `--sidebar-width` 216px, `--traffic-lights-width` 84px, `--container-chat` 768px, `--window-corner-radius` 16px                                                                                                                                                                                   | Tokens                                               |
| Touch targets (phone) | `mobile/mobile.css`: `min-height` 44px ×24, 46/48/52/64px; **below 44px**: 36px ×2, 32px, 28px, 24px, 20px                                                                                                                                                                                        | Hard-coded; several under 44px (see the polish list) |

### Radius

| What       | Today                                                                                                                                                                            | Hard-coded?             |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Scale      | `--corner-radius` 0.375rem (6px at 16px, 4.9px at the 13px root), with `xs` to `4xl` as multiples. The user preference `data-corner-style` sets square (0) or rounded (0.75rem). | Tokens                  |
| Concentric | `--concentric` 1 or 0                                                                                                                                                            | Token                   |
| Arbitrary  | 21 uses, 11 distinct, 14 files: concentric `calc()`s in menus and pickers, `min(var(--radius-md),12px)` in Button, `rounded-[4px]` in the pending input, input-group offsets     | **Hard-coded formulas** |

### Shadow, blur and elevation

| What    | Today                                                                                                                                                                  | Hard-coded?                                                     |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Shadows | `shadow-xs` ×11, `shadow-lg` ×11, `shadow-md` ×10, `shadow-sm` ×7, `shadow-none` ×5, `shadow-xl` ×1, plus two arbitrary rings (`machine-switcher.tsx`, `composer.tsx`) | Tailwind defaults (up to 25px and 25%), **over the Soft limit** |
| Blur    | `backdrop-blur-md` on the tooltip and the chat's floating controls, `backdrop-blur-xs` on the dialog scrim                                                             | Hard-coded                                                      |
| Z-index | 68 uses, 16 distinct, 35 files: `z-50` ×22 (overlays), `z-10` ×13, `z-30` ×5, `z-20` ×3, `z-40` ×3, CSS `z-index` 0, 1, 5, 10, 20, 30, 40, 50 and 70                   | **No layer scale**: every overlay is `z-50`                     |

### Motion

| What           | Today                                                                                                                                                                            | Hard-coded?                 |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| Durations      | `duration-200` ×10, `duration-100` ×5 (dialog, menu, hover card), `duration-150` ×4, `duration-300` ×1; CSS 120, 140, 150, 160, 180, 200, 220, 240, 260 and 280ms                | **Hard-coded**, 14 distinct |
| Easings        | `cubic-bezier(0.2,0.8,0.2,1)` ×12 (composer, mobile), `ease-out` ×10, `cubic-bezier(0.2,0,0,1)` ×8, `cubic-bezier(0.22,1,0.36,1)` ×6, `ease-in` ×4, `cubic-bezier(0.4,0,1,1)` ×1 | **Hard-coded**, 8 distinct  |
| Reduced motion | Handled per feature (collapse, composer motion, mobile)                                                                                                                          | No shared token             |

## 2. Shared components today (`components/ui`)

Button, Badge, Input, Textarea, InputGroup, Kbd, Tooltip, HoverCard, DropdownMenu, Dialog, Command,
Separator and `mobile-drawer` (a class helper). Stories exist for Button, Badge, the fields and the
overlays, plus `connection-status`.

There is no shared component for: surface or card, glass, segmented control, tabs, sidebar item,
count, status mark, list row, section label, toast, empty state, skeleton, composer shell, or a
scroll area with an edge fade.

## 3. Screens that build their own version (the polish to-do list)

Grouped by screen. Each line is a place that draws its own version of something the system now
provides.

**Chat (`agents/`)**

- `composer.tsx`: 18 raw `<button>`s, its own shell (`rounded-2xl border bg-background shadow-sm`),
  its own send button (`bg-primary` square), and an arbitrary inset ring. → ComposerShell, Button
  (icon).
- `chat.tsx`: floating controls with their own `backdrop-blur-md` and `shadow-md`, its own scroll
  fade (`.chat-timeline-shell::after` gradient), and `px-[24px]` spacing. → GlassSurface,
  ScrollArea.
- `timeline-item.tsx`: 15 raw buttons and its own cards for tool output. → Button, Surface.
- `pending-input.tsx`, `account-prompt.tsx`, `limit-prompt.tsx`, `billing-badge.tsx`,
  `context-meter.tsx`, `plan-progress.tsx`: their own bordered card boxes, `text-[11px]` labels and
  `rounded-[4px]`. → Surface, SectionLabel.
- `sub-agent-card.tsx`, `pinned-sub-agents.tsx`, `sub-agent-view.tsx`: their own cards,
  `animate-pulse` placeholders and a tablist. → Surface, Skeleton, Tabs.
- `slash-menu.tsx`, `control-picker.tsx`, `message-navigation.tsx`, `resume-chat.tsx`: their own
  menus and listboxes with `shadow-lg` and concentric radius formulas. → DropdownMenu or Command.
- `state.tsx`: its own status dots (`size-[5px] rounded-full`) and pulse. → StatusMark.

**Sidebar and workspace (`workspace/`, `components/`)**

- `sidebar-item.tsx` and `sidebar-tabs.tsx`: their own row, selected fill and tabs. → SidebarItem,
  Tabs.
- `tab-strip.tsx`: its own fade (`bg-linear-to`). → ScrollArea.
- `machine-switcher.tsx`: `min-h-[32px]` rows and an arbitrary 2px ring. → SidebarItem.
- `new-workspace-menu.tsx`, `new-tab-menu.tsx`: raw buttons. → DropdownMenu items.
- `account-menu.tsx` and `connection-status.tsx`: their own status dots. → StatusMark.

**Settings (`settings/`)**

- `appearance-settings.tsx` and `color-theme-settings.tsx`: bordered card groups with rows inside.
  → Surface, SectionLabel, ListRow.
- `subscriptions-settings.tsx`: `text-[9px]` and `[10px]` labels, `animate-pulse`. → CountMark,
  Skeleton.
- Toasts and inline notices in SSH keys, billing, plugins, providers, MCP and shortcuts. → Toast.

**Overview and Supervisor (`supervisor/`)**

- `overview.tsx`: its own count pills (`rounded-full` with tiny text), `leading-4`/`leading-5` rows,
  `min-h-[44px]`, and a `z-30` dock. → CountMark, ListRow.
- `overview-review.tsx`, `references.tsx`, `mention-menu.tsx`: their own rows and menus. → ListRow,
  DropdownMenu.

**Machines, host, pull requests, setup, What's new**

- `machines-view.tsx`, `create-machine-dialog.tsx`, `connect-server-dialog.tsx`: card boxes,
  `text-[10px]`/`[11px]` labels and `duration-150`. → Surface, SectionLabel.
- `host/process-row.tsx`, `resource-status.tsx`, `previews-sidebar.tsx`: their own dots and rows.
  → StatusMark, ListRow.
- `pull-requests/page.tsx`: its own tabs and a fade. → Tabs, ScrollArea.
- `setup/frame.tsx` and `where-step.tsx`: `text-[22px]`, count pills and a radiogroup. →
  SegmentedControl, CountMark.
- `whats-new/walkthrough.tsx` and `previews.tsx`: `text-[17px]`/`[24px]`, a radial gradient wash, and
  `z-40`. → type tokens; the wash is banned.

**Phone layout (`mobile/`)**

- `mobile.css`: its own durations (260, 280ms) and easings, gradient scroll fades, and z-index 50
  and 70. Touch targets under 44px: two at 36px, and one each at 32, 28, 24 and 20px. Some may be
  non-interactive (spacers, indicators); each needs checking in the polish round.
- `select.tsx`, `workspace-switcher.tsx`, `shell.tsx`: raw buttons and their own listbox.

**Shared components (accessibility defects found by the new stories)**

- `components/ui/command.tsx`: `CommandSeparator` inside the list puts a separator in a listbox,
  and an empty result leaves a listbox with no options. Axe flags both (`aria-required-children`).
  The Command stories document them and turn off only that rule on the empty story.

**Everywhere**

- Overlays are all `z-50` with no layer scale.
- Shadows come from Tailwind's defaults, up to 25px and 25%.
- `font-medium` is used as the default emphasis 172 times.

### More than one primary action on screen (rule: one per view)

Every `Button` without a variant is the primary (ink, white in dark), so these views show more
than one primary action today. Polish round: keep one primary per view and make the rest
`secondary`. Do not change them in this branch.

- **Overview (Supervisor):** every Needs-you card has a primary Allow (`supervisor/overview.tsx`
  via `QuickApproval`), so a board with three waiting chats shows three. The review pane adds the
  pending input's primary accept beside its own (`supervisor/overview-review.tsx`).
- **Chat, pending input:** the accept answer is primary on the Needs-you card
  (`agents/pending-input.tsx`), on desktop and on the phone (Allow once, `screens/design-system-fixes/app/07-phone-light.png`); answers should be secondary.
- **Schedules:** the header's New schedule, and in the form every chosen weekday is a primary pill
  plus Save (`schedules/schedule-form.tsx`).
- **Webhooks:** the header's New webhook plus a primary Get secret on each agent-made row
  (`webhooks/page.tsx`).
- **Pull request detail:** Merge and Comment both primary (`pull-requests/detail.tsx`).
- **Settings, SSH keys:** Set up SSH on this computer beside the add-key form's submit
  (`settings/ssh-keys-section.tsx`).
- **Model picker:** a provider can show a primary Update and a primary Connect in the same popup
  (`agents/provider-update.tsx`, `agents/provider-account-footer.tsx`).
- **Sign-in screen:** Continue with Apple and Continue with email (`auth/auth-screen.tsx`).
- **Phone, empty project list:** Open folder and Manage machines side by side
  (`mobile/shell.tsx`).

### Attention is yellow, but the app still draws its own

Yellow now means "this needs you" (the Needs-you count and label, needs-you marks, attention
notices), through `CountMark tone="needs-you"`, `StatusMark status="needs-you"` and
`bg-attention`. The app's screens still draw their own and do not use yellow yet. Polish round:

- **Sidebar attention badge and dots** (`workspace/sidebar-item.tsx`, `AttentionBadge`, and the
  agent dots): the destructive red, not the attention mark.
- **Supervisor count and Needs-you label** (`supervisor/overview.tsx`): counts in the destructive
  colour. Adopt `CountMark` and the attention fill.
- **Phone workspace switcher** (`mobile/workspace-switcher.tsx`): the same `AttentionBadge`.

### Density: rows the screens draw themselves

The design system's density: icon buttons 28, menu items 30 (padding 6 by 8, inside a 4px menu
padding), nav and sidebar rows 36, list rows with an avatar 52, section labels at row size in
medium weight. Shared menus follow it already. These screens draw their own rows at 28px and wait
for the polish round (adopt `SidebarItem`, `ListRow` and `SectionLabel`):

- the app sidebar's rows and section headers (`workspace/sidebar-item.tsx`,
  `workspace/sidebar-tabs.tsx`, `components/sidebar-section.tsx`)
- the Settings sidebar (`views/settings-view.tsx` and its navigation)

### Page titles drawn with `text-xl` (now 20, should be 16)

Page and dialog titles are 16, medium weight: the `ds-page-title` utility
(`--ds-page-title-*`). `DialogTitle` uses it. These screens draw their own title with Tailwind's
`text-xl`, which is 20 on the even scale; polish round: use `ds-page-title`. Empty-state
headings stay at 20 (`text-xl`) and are not listed.

- `schedules/page.tsx:113`: Schedules
- `webhooks/page.tsx:108`: Webhooks
- `pull-requests/page.tsx:192`: Pull requests
- `host/resources-view.tsx:71`: Resources
- `pull-requests/detail.tsx:114`: a pull request's title
- `schedules/schedule-form.tsx:429`: the schedule form's title on the phone
- `auth/auth-screen.tsx:95`: Sign in to Concors
- `App.tsx:122`: the card setup result window

### Composer: "API key" in amber

The composer's provider control shows "API key" in amber text (`styles.css`,
`.agent-control.agent-control-warning`, Tailwind amber 600 and 400). Polish round: make it neutral
(`text-fg-secondary`), or, if it asks for the user's action, follow the attention rule (a yellow
fill with ink text). Never amber or yellow text.

### Focus rings thicker than 1px

Every edge in the design system is 1px, focus included: shared components, the composer and
fields follow it. These screens still draw their own 2px (or 3px) focus ring with
`focus-visible:ring-2` and similar. Polish round: drop to `ring-1`, or use the shared control.

- `agents/attachment-preview.tsx`
- `agents/composer.tsx`
- `agents/control-picker.tsx`
- `agents/pending-input.tsx`
- `agents/resume-chat.tsx`
- `agents/timeline-item.tsx`
- `components/mobile-app.tsx`
- `components/sidebar-tooltip.tsx`
- `github/repository-picker.tsx`
- `host/previews-sidebar.tsx`
- `host/process-row.tsx`
- `host/resource-status.tsx`
- `host/resources-view.tsx`
- `machines/connect-server-dialog.tsx`
- `machines/create-machine-dialog.tsx`
- `machines/development-tool-picker.tsx`
- `machines/machine-icon-picker.tsx`
- `machines/machines-view.tsx`
- `schedules/page.tsx`
- `schedules/schedule-form.tsx`
- `search/workspace-search.tsx`
- `settings/appearance-settings.tsx`
- `settings/color-theme-settings.tsx`
- `setup/where-step.tsx`
- `supervisor/overview-review.tsx`
- `supervisor/overview.tsx`
- `window/controls.tsx`
- `workspace/machine-switcher.tsx`
- `workspace/sidebar-tabs.tsx`

### Watch list: text sizes (Tailwind `text-base`, `text-lg` and `text-xl` are all 15px now)

Page and dialog titles at 15px are the decision, so page titles that used `text-xl` (Schedules,
Webhooks, Pull requests, Resources) are as meant. What to look at in the polish round is where
the bigger size was the only thing that made something stand out; it no longer does. No shared
component in `components/ui` used `text-lg` or `text-xl`, so none needed a fix. Screenshots are in
`screens/design-system-fixes/app/` (light and dark).

| Where                                                                               | What it was                     | What to look at                                                                                                     | Screenshot                                                        |
| ----------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Chat empty state, "What should we build?" (`agents/chat.tsx:333`)                   | `text-lg` heading               | Same size as the composer text around it; only weight sets it apart                                                 | `01-chat-empty-composer`                                          |
| Empty states: Schedules, Webhooks, Pull requests, Resources, Machines, a workspace  | `text-lg` heading under an icon | Same size as the page title above it, so the page title and the empty state read as equals                          | `14-schedules`, `16-webhooks`, `17-resources`, `18-pull-requests` |
| New schedule form title (`schedules/schedule-form.tsx:429`, the phone form)         | `text-xl`                       | A dialog title at 15px, as decided; on the phone it is the page's only heading, check it there                      | `15-schedule-form` (desktop dialog)                               |
| Pull request detail title (`pull-requests/detail.tsx:114`)                          | `text-xl`                       | A long PR title at 15px over 13px meta; check it still leads                                                        | none: needs GitHub data                                           |
| Machine price and "Free" (`machines/create-machine-dialog.tsx:423`, `:429`)         | `text-xl` number                | The price was the largest thing in the plan card; now 15px                                                          | none: needs a signed-in cloud account                             |
| Machine icon emoji (`machines/machine-icon-picker.tsx:63`, `:154`)                  | `text-xl` emoji                 | The emoji shrinks from 20px to 15px inside a 20px and a 40px box; an icon, not text, so it should keep its own size | none: needs a signed-in cloud account                             |
| Sign-in screen title (`auth/auth-screen.tsx:95`), card setup result (`App.tsx:122`) | `text-xl` page title            | A standalone page title, now 15px like any page title; check it on the bare sign-in window                          | none: needs a signed-out window                                   |

### Watch list: edges lost with the clear `--border`

`--border` is transparent app-wide (spacing over lines). These screens drew an edge with it that
told you where something starts or ends; with it gone they rely on space alone, or nothing. No
shared component needs one back: menus, popovers and dialogs keep the glass edge, fields now keep
their 3:1 outline, and the kept lines (pane seam, files sidebar edge, chat table cells, composer)
are untouched. Screens wait for the polish round.

| Where                                                                                          | Lost edge                                                                                 | Why it matters                                                                           | Screenshot                                   |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------- |
| Sub-agent panel beside the chat (`agents/sub-agent-view.tsx:108`, `border-l`)                  | The split between the chat and the panel, both on the same surface                        | A split between two areas; the panel's header and footer lines (`:116`, `:238`) went too | `13-sub-agent-split`                         |
| Schedule form selects (Workspace, Agent session, Provider, Model, Repeat)                      | The select's outline; they have no fill either, so they read as plain text with a chevron | Fields: where to click is not plain                                                      | `15-schedule-form`                           |
| Schedule form At and Time zone fields                                                          | Drawn by the screen with a fill only, so no 3:1 outline beside the Name and Prompt fields | Two field styles in one form                                                             | `15-schedule-form`                           |
| Tool output box in the timeline (`agents/timeline-item.tsx:842`, `rounded-lg border`, no fill) | The box around scrolling command output                                                   | A scrolling area with no edge: where it starts and stops is not visible                  | not in the fixture's run; file and line only |
| Timeline step trees (`agents/timeline-item.tsx:1088`, `:1306`, `:1537`, `:1654`, `border-l`)   | The guide line that ties sub-steps to their step                                          | Nesting now shows by indent only                                                         | `12-chat-steps` (Activity, collapsed)        |
| Code block header in chat markdown (`agents/markdown.tsx:86`, `border-b`)                      | The line between the language label and the code                                          | Minor: the block keeps its fill                                                          | not in the fixture's run                     |
| Nested blockquote in chat (`styles.css`, `.chat-markdown blockquote blockquote`)               | The 2px bar that marks a quote inside a quote                                             | Nothing else marks the nesting                                                           | not in the fixture's run                     |
| File viewer (`files/file-tab.tsx:116`, `:239`, `:350`)                                         | The lines between its toolbar, notices, the file and its status footer                    | Toolbar and footer run into the file                                                     | not in this capture                          |
| Terminal header (`terminal/terminal-surface.tsx:493`)                                          | The line under a terminal's notice bar                                                    | The bar runs into the terminal output                                                    | not in this capture                          |
| Pull request list and detail (`pull-requests/page.tsx:476`, `detail.tsx:178`, `:318`, `:390`)  | Cards on `bg-background` over the same background, with only a border                     | The cards disappear; the diff card's header keeps its fill                               | none: needs GitHub data                      |
| Standalone window card and title bar (`App.tsx:722`, `:729`)                                   | The window card's edge and the title bar's bottom line                                    | Title bar runs into the page                                                             | none: separate window                        |
| Resources process groups (`host/resources-view.tsx:176`, `:184`)                               | Each process group's box and its inner split                                              | A list of boxes with no box                                                              | none: needs a Linux machine                  |
| Keyboard shortcuts editor (`shortcuts/editor.tsx:106`, `:218`)                                 | Boxes around each shortcut group, with no fill                                            | Groups still read by space; check                                                        | not in this capture                          |

Also seen: on the Pull requests empty state, Clone repository has no visible fill and reads as
text beside the primary Open folder (`18-pull-requests`).

## 4. What this branch did with it

- The token layers (`apps/desktop/src/design-system/tokens.ts`) name every value above that the
  system keeps.
- The old names in `styles.css` are aliases (see README).
- The shared components in `components/ui` read only tokens.
- The new primitives exist, with stories.

The screens listed in section 3 are **not** changed; that is the polish round.

## 5. App check (browser build, after tokens and shared components)

Screens in `screens/design-system/app/`, light and dark: empty chat, chat running, chat finished,
model picker, sidebar, menu, search, dialog, toast, Settings, and the phone layout. Every story is
in `screens/design-system/components/`. The screens were captured with
`e2e/design-system/capture.record.ts` against the acceptance daemons, and with `mobile.record.ts`
for the phone demo.

### What the app inherited

These came through without touching a screen:

- Neutral surfaces: the canvas, the work area one step lighter, and raised cards.
- Dark mode with r = g = b everywhere.
- No dividers: the title bar, settings and menu rules are gone. The composer's edge stays.
- Chat text at 14px.
- The primary button (Connect, Allow once): yellow with ink text when captured; ink (white in dark) since the monochrome change.
- Pill buttons, and the fields' faint fill.
- Glass menus, the hover card and the tooltip.
- Solid dialogs on a flat dim.
- Lilac text selection, and the 15px dialog titles.
- The chat's 12px edge fade.

### Looks broken or wrong

- **Fixed in this branch:** the desktop terminal pane was still the protocol's old warm paper. For the
  default theme it now takes the design system's surface (`theme/color-theme.ts`), which also keeps
  the acceptance test "terminal and chat share one surface" true.
- **Still open: the phone's canvas** is the old warm paper (`#f4f3ef`) in light. It comes from the
  protocol (`mobileThemeBackground`), so that the native shell around the web view matches.
  Changing it is a protocol change, so it is a proposal, not done here.
- **Found by the story tests:** the two `Command` defects listed in section 3.
- **Found by the app check and fixed:**
  - The app's `cn` (a tailwind-merge) did not know custom size names (`text-ds-14`). It dropped
    them beside a text colour, so dialogs, fields and badges lost their size. Components now use
    Tailwind's own size names, which resolve to the token sizes.
  - The user's square-corner setting no longer squared dialogs and menus, until the `--ds-radius-*`
    tokens were made to follow it.

### Still drawn by the screen itself (adopt the shared primitive in the polish round)

- **Sidebar:** the selected row is the grey fill (`bg-sidebar-accent`), not the ink pill. Adopt
  SidebarItem.
- **Settings sidebar:** the same. Adopt SidebarItem.
- **Composer:** the send button is the old ink square (`bg-primary`), not the pill. Adopt
  ComposerShell.
- **Delete toast** (`agents/deferred-delete.tsx`): its own white card with a Tailwind shadow, not
  glass. Adopt Toast, which also gives it a real exit.
- **Status bar** (`host/resource-status.tsx`): a darker strip at the foot of the window. Make it the
  surface tone, with spacing.
- **Phone approval card:** its button row is a filled strip inside the card (a card inside a card).
- **The model picker and other pickers** (`control-picker.tsx`): their own popover with
  `shadow-lg`. Adopt DropdownMenu or GlassSurface.
- **Message bubbles:** their own fill, which is fine as a tone. Check them against the
  surface-raised token in the polish round.
