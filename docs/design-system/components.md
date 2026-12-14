# Components

Every shared component the app renders, its Storybook story, where the app uses it, and what is
left to do. Each story runs in light and dark with story tests (`pnpm --filter @concors/desktop
test:stories`). Paths are under `apps/desktop/src`.

## Controls

| Component                    | Story                                        | Where the app uses it                                                                                            | Gaps left                                                                               |
| ---------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Button                       | UI/Button (Sizes, Shapes, Truncated, states) | 107 files, everywhere                                                                                            | The sign-in screen (`auth/`, a CODEOWNERS path) keeps its own 29px buttons.             |
| Icon button                  | UI/Icon button                               | Header actions, rows, the composer, menus                                                                        | None.                                                                                   |
| Button group, split button   | UI/Button group                              | Pull requests (Merge and its menu)                                                                               | The split button is written inline in `pull-requests/page.tsx`, not a shared component. |
| Switch                       | UI/Form controls / Switches                  | Not yet: Fast mode (`agents/fast-mode-toggle.tsx`) and plugin toggles draw their own                             | Move Fast mode and the plugin toggles onto Switch.                                      |
| Checkbox, radio              | UI/Form controls / Checkboxes, Radios        | Not yet: about 20 files use native inputs with their own classes                                                 | Move them onto Checkbox and Radio.                                                      |
| Select                       | UI/Form controls / Selects                   | The task editor, settings and resources share the field class (`field.ts`); the component itself is not used yet | Use Select in those places.                                                             |
| Input, textarea, input group | UI/Fields                                    | 30, 13 and 1 files                                                                                               | None.                                                                                   |
| Segmented control            | UI/Segmented control                         | The Tasks view switch draws the same look inline                                                                 | Use the component on Tasks.                                                             |
| Tabs                         | UI/Tabs                                      | Bot settings uses Radix tabs with its own classes                                                                | Use the component.                                                                      |
| Kbd                          | UI/Fields / Keys                             | Shortcuts and the command palette                                                                                | None.                                                                                   |

## Overlays

| Component     | Story                        | Where the app uses it                                                | Gaps left                            |
| ------------- | ---------------------------- | -------------------------------------------------------------------- | ------------------------------------ |
| Dialog        | UI/Overlays / ConfirmDialog  | 56 files                                                             | None.                                |
| Dropdown menu | UI/Overlays / Menu, MenuOpen | 24 files                                                             | None.                                |
| Tooltip       | UI/Overlays / Hint           | 6 files, and ControlTooltip in the composer                          | None.                                |
| Popover       | UI/Popover                   | Not yet: the context meter uses Radix's popover with its own classes | Move the context meter onto Popover. |
| Hover card    | UI/Hover card                | Pull requests, settings                                              | None.                                |
| Command       | UI/Command                   | The search palette                                                   | None.                                |
| Toast         | UI/Toast                     | Undo and notification toasts                                         | None.                                |
| Glass surface | UI/Glass surface             | Through `ds-glass` on menus, popovers, toasts                        | None.                                |
| Mobile drawer | UI/Mobile drawer             | The phone layout                                                     | None.                                |

## Content

| Component                                                                   | Story                                          | Where the app uses it                                                          | Gaps left                                                          |
| --------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Avatar (person, bot), avatar stack                                          | UI/Avatars, code, tables and links / Avatars   | Sidebar, conversations, tasks, settings                                        | None.                                                              |
| Code block                                                                  | UI/Avatars, code, tables and links / CodeBlock | Chat and bot answers (AgentMarkdown)                                           | Team messages draw code with their own classes (`team/parts.tsx`). |
| Table                                                                       | UI/Avatars, code, tables and links / Tables    | Not yet: no screen shows a table                                               | Use it where usage or billing lists figures.                       |
| Link                                                                        | UI/Avatars, code, tables and links / Links     | Markdown links, link buttons                                                   | None.                                                              |
| Spinner, progress                                                           | UI/Spinner and progress                        | Spinners everywhere; three progress bars draw their own                        | Move the usage, subscription and context bars onto Progress.       |
| Notice                                                                      | UI/Notice                                      | Not yet: about ten notices draw their own boxes (`machines`, `host`, `daemon`) | Move them onto Notice.                                             |
| Status mark, count mark, badge                                              | UI/Status mark, UI/Count mark, UI/Badge        | Sidebar, Tasks, settings                                                       | None.                                                              |
| Empty state, skeleton, separator, section label, surface and card, list row | Their UI stories                               | Settings, Tasks, lists                                                         | Empty states in Schedules and Webhooks still draw their own.       |
| Scroll area, edge blur                                                      | UI/Scroll area / EdgeFade, AtRest              | The agent chat and team conversations (edge blur)                              | ScrollArea itself is not used by a screen.                         |
| Composer shell                                                              | UI/Composer shell                              | The agent composer matches it in CSS                                           | The team composer draws the same shell itself.                     |

## Team

| Component                 | Story                                                 | Where the app uses it              | Gaps left                                          |
| ------------------------- | ----------------------------------------------------- | ---------------------------------- | -------------------------------------------------- |
| Agent header              | UI/Agent header                                       | Bot conversations, floating        | The attention pill has no app state behind it yet. |
| Own message               | UI/Own message                                        | Your messages in bot conversations | None.                                              |
| Bot message with cards    | Team/Message with bot cards                           | Channels and bot conversations     | None.                                              |
| Work line                 | UI/Work line, Team/Message with bot cards / WorkLines | Under bot messages                 | None.                                              |
| Task card                 | Team/Task card / Board, List, States                  | Tasks board and list               | None.                                              |
| Channel row, sidebar item | Team/Channel row, UI/Sidebar item                     | The sidebar                        | None.                                              |
| Connection status         | App/ConnectionStatus                                  | The status bar                     | None.                                              |
