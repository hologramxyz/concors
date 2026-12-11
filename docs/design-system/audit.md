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

### More than one yellow action on screen (rule: one per view)

Every `Button` without a variant is now yellow, so these views show more than one yellow action
today. Polish round: keep one primary per view and make the rest `secondary`. Do not change them
in this branch.

- **Overview (Supervisor):** every Needs-you card has a yellow Allow (`supervisor/overview.tsx`
  via `QuickApproval`), so a board with three waiting chats shows three. The review pane adds the
  pending input's yellow accept beside its own (`supervisor/overview-review.tsx`).
- **Chat, pending input:** the accept answer is yellow on the Needs-you card
  (`agents/pending-input.tsx`); answers should be secondary.
- **Schedules:** the header's New schedule, and in the form every chosen weekday is a yellow pill
  plus Save (`schedules/schedule-form.tsx`).
- **Webhooks:** the header's New webhook plus a yellow Get secret on each agent-made row
  (`webhooks/page.tsx`).
- **Pull request detail:** Merge and Comment both yellow (`pull-requests/detail.tsx`).
- **Settings, SSH keys:** Set up SSH on this computer beside the add-key form's submit
  (`settings/ssh-keys-section.tsx`).
- **Model picker:** a provider can show a yellow Update and a yellow Connect in the same popup
  (`agents/provider-update.tsx`, `agents/provider-account-footer.tsx`).
- **Sign-in screen:** Continue with Apple and Continue with email (`auth/auth-screen.tsx`).
- **Phone, empty project list:** Open folder and Manage machines side by side
  (`mobile/shell.tsx`).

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
- The yellow primary button with ink text (Connect, Allow once).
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
- **Composer:** the send button is the old ink square (`bg-primary`), not the yellow pill. Adopt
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
