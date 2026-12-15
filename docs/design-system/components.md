# Components

Every shared component the app renders, its Storybook story, where the app uses it, and what is
left to do. Each story runs in light and dark with story tests (`pnpm --filter @concors/desktop
test:stories`). Paths are under `apps/desktop/src`.

## Controls

| Component                    | Story                                        | Where the app uses it                                                                                                                                                 | Gaps left                                                                                                                                                                                                 |
| ---------------------------- | -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button                       | UI/Button (Sizes, Shapes, Truncated, states) | 107 files, everywhere                                                                                                                                                 | The sign-in screen (`auth/`, a CODEOWNERS path) keeps its own 29px buttons.                                                                                                                               |
| Icon button                  | UI/Icon button                               | Header actions, rows, the composer, menus                                                                                                                             | None.                                                                                                                                                                                                     |
| Button group, split button   | UI/Button group / Group, Split               | Pull requests (Merge and its menu, `SplitButton`)                                                                                                                     | None.                                                                                                                                                                                                     |
| Switch                       | UI/Form controls / Switches                  | Fast mode (its track, `SwitchTrack`) and the plugin toggles                                                                                                           | The phone’s Push notifications and Settings → Notifications → Sound are checkboxes drawn as phone switches (`mobile-setting-toggle`); a switch role would change what a screen reader says, so they stay. |
| Checkbox, radio              | UI/Form controls / Checkboxes, Radios        | Every visible checkbox and radio: chat limits, tasks and channels, schedules, webhooks, shortcuts, providers, setup, machines, merge method                           | Card pickers (theme, bot look, machine tools) hide their native input and draw the card; they stay.                                                                                                       |
| Select                       | UI/Form controls / Selects, SelectOpen       | Every select: the task editor, automations, artifact sharing, settings, resources, sign-in method, Node.js version, shortcut scope, a personal channel’s conversation | None.                                                                                                                                                                                                     |
| Input, textarea, input group | UI/Fields                                    | 30, 13 and 1 files                                                                                                                                                    | None.                                                                                                                                                                                                     |
| Segmented control            | UI/Segmented control                         | The Tasks view switch draws the same look inline                                                                                                                      | Use the component on Tasks.                                                                                                                                                                               |
| Tabs                         | UI/Tabs                                      | Bot settings uses Radix tabs with its own classes                                                                                                                     | Use the component.                                                                                                                                                                                        |
| Kbd                          | UI/Fields / Keys                             | Shortcuts and the command palette                                                                                                                                     | None.                                                                                                                                                                                                     |

## Overlays

| Component     | Story                        | Where the app uses it                         | Gaps left |
| ------------- | ---------------------------- | --------------------------------------------- | --------- |
| Dialog        | UI/Overlays / ConfirmDialog  | 56 files                                      | None.     |
| Dropdown menu | UI/Overlays / Menu, MenuOpen | 24 files                                      | None.     |
| Tooltip       | UI/Overlays / Hint           | 6 files, and ControlTooltip in the composer   | None.     |
| Popover       | UI/Popover                   | The context meter                             | None.     |
| Hover card    | UI/Hover card                | Pull requests, settings                       | None.     |
| Command       | UI/Command                   | The search palette                            | None.     |
| Toast         | UI/Toast                     | Undo and notification toasts                  | None.     |
| Glass surface | UI/Glass surface             | Through `ds-glass` on menus, popovers, toasts | None.     |
| Mobile drawer | UI/Mobile drawer             | The phone layout                              | None.     |

## Content

| Component                                                                   | Story                                          | Where the app uses it                                                        | Gaps left                                                                   |
| --------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Avatar (person, bot), avatar stack                                          | UI/Avatars, code, tables and links / Avatars   | Sidebar, conversations, tasks, settings                                      | None.                                                                       |
| Code block                                                                  | UI/Avatars, code, tables and links / CodeBlock | Chat and bot answers (AgentMarkdown)                                         | Team messages draw code with their own classes (`team/parts.tsx`).          |
| Table                                                                       | UI/Avatars, code, tables and links / Tables    | Not yet: no screen shows a table                                             | Use it where usage or billing lists figures.                                |
| Link                                                                        | UI/Avatars, code, tables and links / Links     | Markdown links, link buttons                                                 | None.                                                                       |
| Spinner, progress                                                           | UI/Spinner and progress                        | Spinners everywhere; the usage, subscription, context and machine usage bars | The upload overlay on an attachment keeps its own bar across the thumbnail. |
| Notice                                                                      | UI/Notice                                      | Machines (errors, setup, updates), resources, the unreachable-daemon dialog  | Sign-in, account and limit prompts are cards with actions, not notices.     |
| Status mark, count mark, badge                                              | UI/Status mark, UI/Count mark, UI/Badge        | Sidebar, Tasks, settings                                                     | None.                                                                       |
| Empty state, skeleton, separator, section label, surface and card, list row | Their UI stories                               | Settings, Tasks, lists                                                       | Empty states in Schedules and Webhooks still draw their own.                |
| Scroll area, edge blur                                                      | UI/Scroll area / EdgeFade, AtRest              | The agent chat and team conversations (edge blur)                            | ScrollArea itself is not used by a screen.                                  |
| Composer shell                                                              | UI/Composer shell                              | The agent composer matches it in CSS                                         | The team composer draws the same shell itself.                              |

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
