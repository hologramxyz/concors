# Motion

How things move in Concors: four lengths, three curves and eight rules. The tokens live in
`apps/desktop/src/design-system/tokens.ts` (`motion`) and are generated into `tokens.css`. They are
drawn, with three working examples, in Storybook under **Foundations → Motion**. What moved before
these rules, entry by entry, is in [motion-audit.md](motion-audit.md).

## Lengths

| Token   | Enter | Exit  | For                                                                                           |
| ------- | ----- | ----- | --------------------------------------------------------------------------------------------- |
| `fast`  | 100ms | 70ms  | Hover, press, colour                                                                          |
| `quick` | 150ms | 100ms | Menus, tooltips, a change of icon, Send turning into Stop                                     |
| `base`  | 200ms | 140ms | Anything that changes size or place: folds, cards arriving, things landing above the composer |
| `slow`  | 240ms | 160ms | Dialogs, side panels, sidebars, a pane splitting or closing, page-level changes               |

In CSS: `--ds-motion-duration-base` to enter and `--ds-motion-duration-base-out` to leave; in a
class, `duration-(--ds-motion-duration-base)`. In code: `duration("base")` and
`duration("base", true)` from `lib/motion.ts`.

## Curves

| Token  | Value                          | For                        | Class          |
| ------ | ------------------------------ | -------------------------- | -------------- |
| `move` | `cubic-bezier(0.4, 0, 0.2, 1)` | Size and place             | `ease-ds-move` |
| `out`  | `cubic-bezier(0, 0, 0.2, 1)`   | Appearing                  | `ease-ds-out`  |
| `in`   | `cubic-bezier(0.4, 0, 1, 1)`   | Leaving, and folds closing | `ease-ds-in`   |

## Rules

1. **A size change moves as one.** The space, the content and everything below move together. Nothing
   snaps first and glides after.
2. **Content fades inside the move.** In during the last two thirds of an opening. When something
   closes, the fade and the collapse run together over the whole exit duration. A fold, a card or a
   row closes on `in`, which spreads so short a closing over all of its frames.
3. **A chat that sits at its foot glides.** The content above an opening item moves with it; the
   scroll is made up for a little each frame, never all in one.
4. **A panel's content keeps its final width** while the panel opens or closes, so the text inside
   does not wrap again on every frame.
5. **Reversing halfway carries on** from where it is, never from the end.
6. **A drag follows the pointer** with no animation. Letting go settles with `base` and `move`. A
   swiped phone panel carries on at the finger's speed and settles on `out`, at `slow`.
7. **Reduced motion:** size and place change at once. Fades stay, at `fast`, except one control taking
   another's place (`CrossFade`), which swaps at once.
8. **Selection is always instant.** The highlight, and the page or tab it opens, change at once.

## What to use

| For                                | Use                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------- |
| A fold                             | `Collapse` (`components/ui/collapse.tsx`)                                 |
| Something that comes and goes      | `Reveal` (`components/ui/reveal.tsx`)                                     |
| A list whose items come and go     | `RevealList` (`components/ui/reveal.tsx`)                                 |
| One control taking another's place | `CrossFade` (`components/ui/reveal.tsx`)                                  |
| Send and Stop in a composer        | `SendOrStop` (`agents/send-or-stop.tsx`)                                  |
| A panel beside a pane              | `SidePanelPresence` around a `SidePanel` (`components/ui/side-panel.tsx`) |
| A size CSS cannot animate          | `move` (`lib/motion.ts`)                                                  |

Keep the gap to the next item inside what opens (padding, not a margin on the neighbour), so it opens
and closes with it.

A glass card over a list (a Sidebar card) keeps its blur and its shadow while it comes and goes: the
card itself fades, in its place and over the whole move, as the cards above it make room (`glass` on
`Reveal`).

## Where the old tokens went

| Was                                         | Now                                           |
| ------------------------------------------- | --------------------------------------------- |
| `hover` (150), `fast` (120)                 | `fast`                                        |
| `menu-in` (80), `menu-out` (60)             | `quick`, `quick-out`                          |
| `enter` (220), in a dialog                  | `slow`, and `slow-out` to close               |
| `enter` (220) elsewhere, `exit` (180)       | `base`, `base-out`                            |
| `expand` (200), and the `ds-expand` utility | `base`, through `Collapse`                    |
| `pane`, `done`, `instant`                   | Removed: nothing used them                    |
| `ease-ds-standard`, `ease-ds-exit`          | `ease-ds-out` or `ease-ds-move`, `ease-ds-in` |
