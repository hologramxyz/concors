# Layout

The page frame every screen shares. The tokens live in `apps/desktop/src/design-system/tokens.ts`
(`layout`), are generated into `tokens.css` (`--ds-layout-*`) and are drawn in Storybook under
**Foundations → Layout**.

| Token                               | Value                                   | Tailwind                                  |
| ----------------------------------- | --------------------------------------- | ----------------------------------------- |
| Sidebar                             | 256, and 216 under 720 wide             | `w-(--sidebar-width)`                     |
| Gutter                              | 24, and 16 under 720 wide               | `px-ds-gutter`, `py-ds-gutter`            |
| Page header row, in the window band | 44, title 16 from the panel's left edge | `TeamHeader`, `ds-page-title`             |
| Narrow (Settings pages)             | 640                                     | `max-w-ds-narrow`, `max-w-ds-narrow-page` |
| Reading (conversations, row lists)  | 768                                     | `max-w-ds-reading` (also `max-w-chat`)    |
| Full (Tasks board and list)         | gutters only                            | `px-ds-gutter`                            |
| Control                             | 4, inside a control                     | `ds-control`                              |
| Related                             | 8, between related items                | `ds-related`                              |
| Group                               | 16, between groups and as card padding  | `ds-group`                                |
| Section                             | 32, between sections                    | `ds-section`                              |
| Empty                               | 48, above a page-level empty state      | `ds-empty`                                |
| Board column                        | at least 160, sharing the width         | `min-w-ds-board-column`                   |
| Board gap                           | 16                                      | `gap-ds-board-gap`                        |

`max-w-ds-narrow-page` is the narrow width plus a gutter each side, for a page that carries its own
gutters. Content is centred in the area left of any side panel.

A conversation lines up with its composer: avatars start at the composer's left edge, and text, cards and
your own bubbles end at its right one, in channels, direct messages, bot and agent chats, and threads. A
row's fill under the pointer reaches past both. Project replies keep equal side gutters even
in a split. A reply box stays at the foot of its pane wherever the bots are (Appearance, Bot
placement): with the bots in the bottom right corner, a box the launcher would cover ends beside
it, and nothing else on the page makes room; in a pane under 560px wide it keeps its width and
sits above the launcher instead. Chats there stand side by side and never scroll sideways: one
with no room left, beside another or beside the open Bots list, goes back to its icon, the oldest
first. Along the top right, a bot's chat is a sidebar the
full height of the page, 512px wide; the page makes room for it, or is covered by it when under
560px would be left.

## Desktop project sidebar

Use the shared sidebar utilities in `styles.css`. Machine names open resources and can be
reordered, so they have the same emphasis as the projects they contain.

| Role                                         | Type          | Utility              |
| -------------------------------------------- | ------------- | -------------------- |
| Section heading such as Projects             | 12px semibold | `ds-sidebar-heading` |
| Machine or project name                      | 14px medium   | `ds-sidebar-name`    |
| Chat or session name                         | 14px regular  | `ds-sidebar-chat`    |
| Connection status, age or pull request count | 12px regular  | `ds-sidebar-meta`    |

Indent projects 16px under their machine. Omit the machine row when there is only one.
Align chat titles with the project name and status icons with the project icon. Indent
individual sessions 16px under an expanded split chat. Use 36px rows for machines, projects
and chats. Keep the project's and its chats' hover and selection fills aligned, with actions
at the right edge.
Use secondary colour for supporting icons and metadata. Keep the phone drawer's touch layout.

## Spacing utilities

Numeric padding, margin, gap and space utilities use 4px per step. For example, `gap-2` and
`gap-ds-2` both give 8px. Prefer the role names above for new layouts. Use half steps for tight
control spacing. Widths, heights and icon sizes keep their own sizing rules.

## Side panels

The band is the page's header. Side panels are part of the page and use the split-pane header at the top
of the panel. The page's actions stay at the far right of the band, whether or not a panel is open. With bots
placed top right (Appearance), that end of the band holds only the bots, and the page's actions
follow its title and detail instead. A pane's actions follow its title the same way, with only Close at its end.

A panel that opens beside a page or a pane (a thread, a sub-agent's details):

- **Header:** a split pane's (`PaneHeader`, `components/ui/pane-header.tsx`): an icon, the title and
  what it is about on one line, then a "…" if it has a menu, and close. It is at the very top of the
  content area, so it is level with any split pane's header.
- **First line:** 16 below its header, or level with the pane's when the pane has a header too.
- **Foot:** its composer is the same height, with the same space under it. A read-only panel's last
  line ends where the pane's composer does.
- **Divider:** the split panes' line (`--ds-border-subtle`) between the two, the full height of the
  content area. For a desktop thread, drag the divider or use the arrow keys to resize. Double-click
  to reset to 520px. The app remembers the chosen width and keeps room for the main chat.

Where there is no room for both, the panel covers the page or the pane and has no line. `SidePanel`
(`components/ui/side-panel.tsx`) does this.

## Screens, before and after

Measured in the browser build at 1440 by 900. Widths are the content column; the gutter is the space
from the page's edge to the content.

| Screen                                                           | Width before                  | Gutter before | Width after                          | Gutter after |
| ---------------------------------------------------------------- | ----------------------------- | ------------- | ------------------------------------ | ------------ |
| App and Settings sidebars                                        | 216                           |               | 256                                  |              |
| Page header row (Tasks, Artifacts, Pull requests, conversations) | 39 tall                       | 13            | 48 tall                              | 24           |
| Tasks board                                                      | full, columns 12 apart        | 12            | full, columns 16 apart, at least 160 | 24           |
| Tasks list                                                       | full                          | 12            | full                                 | 24           |
| Bot DM                                                           | 761 (an 800 column)           | 19.5          | 768                                  | 24           |
| Person DM                                                        | full (composer 1177)          | 19.5          | 768                                  | 24           |
| Channel                                                          | full (composer 1177)          | 19.5          | 768                                  | 24           |
| Pull requests                                                    | 793 (an 832 column)           | 19.5          | 768                                  | 24           |
| Pull request detail                                              | 676 (a 728 column)            | 26            | 768                                  | 24           |
| Artifacts                                                        | 680 (a 728 column)            | 24            | 768                                  | 24           |
| Settings pages                                                   | 585 (a 624 column)            | 19.5          | 640                                  | 24           |
| Schedules                                                        | 780 (an 832 column), title 20 | 26            | 640, title 16                        | 24           |
| Webhooks                                                         | 780 (an 832 column), title 20 | 26            | 640, title 16                        | 24           |

Under 720 wide every gutter is 16 (it was 9.75 to 19.5 depending on the screen). Spacing roles
applied with the pass: Settings sections 32 apart (were 26), Settings rows and Schedules and
Webhooks cards padded 16 (were 13 and 16.25), Artifacts sections 32 apart (were 24).

The sidebars narrow to 216 under 720 wide: at 232 a 560-wide window left the agent chat its 320
minimum, where the composer's Fast mode switch no longer took a click. Board columns have a 160px
minimum and share the width inside the gutters.

## Left as they were

These would need a layout or behaviour change to take the tokens:

- **Pull requests on a phone** use an 8px edge. At 16 the Yours chip no longer
  fits beside the state switch (`pull-requests.spec.ts`, "on a phone the pull request filters stay in
  reach").
- **Page-level empty states** (Tasks "No matching tasks", Schedules and Webhooks "No … yet") stay
  centred in the page rather than 48 below its top.
- **Phone form pages** (a schedule or webhook on a phone) and the phone's Settings drawer keep their
  own widths.
