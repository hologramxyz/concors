# Design language references

Exploration only (branch `explore/design-language`). Phase 1 of the design system upgrade: what other
agent and productivity tools do that feels smooth, friendly and alive, written in words. No
screenshots of other products are kept in this repository; the Mobbin links below open the screens
on Mobbin. Patterns are learned here, never copied: no colours, icons, characters, names or
distinctive styling come across.

**Source labels.** "Mobbin" means seen in a real product screen captured on Mobbin. "Official
site/docs" means read on the product's own pages, which is marketing copy or documentation, not a
screen of the product in use. Mobbin captures are still images, so **no motion timing on this page
was measured from another product**; where a finding is about motion, it says what the still shows
(an open menu, a hover state, a moving card) and the timing is ours to choose.

All findings were gathered on 2026-12-09 unless dated otherwise.

## Which tools were found

| Tool                   | Mobbin                                  | Used instead                                |
| ---------------------- | --------------------------------------- | ------------------------------------------- |
| Linear                 | Yes, many web screens                   | Plus our own 4 Dec measurements             |
| Cursor                 | Yes, the web agents app (cursor.com)    |                                             |
| Devin                  | No                                      | devin.ai, docs.devin.ai                     |
| Orca                   | No                                      | orca.dev (onorca.dev redirects), its README |
| Capy                   | No                                      | capy.ai, docs.capy.ai                       |
| GitHub agent sessions  | Yes (shown for "Devin" and "Capy" asks) |                                             |
| hilos (AI teammates)   | Yes                                     |                                             |
| Tines, Retool, Figma   | Yes, their agent surfaces               |                                             |
| Slack agents, Dovetail | Yes                                     |                                             |
| Productboard (Spark)   | Yes                                     |                                             |

Mobbin's own search for agent tools surfaced, besides Cursor: GitHub's agent sessions, hilos,
Tines, Retool agents, Figma's agent panel, Slack's "Agents & tools", Dovetail chat and Productboard
Spark. Those are the "others Mobbin shows as popular in this category" used below.

## Linear

Starting point, measured on 2026-12-04 in Linear's app: **two text sizes (13 and 12)**, hierarchy
from **weight and three text colours**, cards with a **hairline ring and a soft shadow instead of a
border**, **radius 8, padding 12, gap 8**, and **no lane backgrounds** on the board.

| Date       | Source                                                                                               | Pattern                                                                                                                                                           | Why it feels smooth or friendly                                                                                             |
| ---------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-09 | Mobbin, [issue list with sidebar](https://mobbin.com/screens/fd1b4d88-f021-49a3-98af-4cd3a87e1d29)   | The content sits on one raised sheet inset a few pixels from the window, over a slightly darker app background. The sidebar has no border, only the step in tone. | One edge does the work of a border, a background and a shadow. The eye reads "content" and "chrome" without counting lines. |
| 2026-12-09 | Mobbin, [issue list](https://mobbin.com/screens/fd1b4d88-f021-49a3-98af-4cd3a87e1d29)                | Rows are about 22 px apart at 13 px text; the selected sidebar item is a soft filled pill, not a bold colour.                                                     | Dense without feeling cramped, because every row has the same height and inset.                                             |
| 2026-12-09 | Mobbin, [dialog over list](https://mobbin.com/screens/f81c0f0b-aaf3-45a0-9985-d79c9b0c0cca)          | A dialog over a lightly dimmed page; inside it, settings rows sit in grouped, rounded wells with hairline dividers; no heavy footer bar.                          | The dialog reads as one object. Grouping by soft wells instead of rules keeps it calm.                                      |
| 2026-12-09 | Mobbin, [issue detail](https://mobbin.com/screens/f00cc4fb-4083-43fc-a0fb-703a6c4ef771)              | Properties in a right card with small headings in a muted colour; the title is the one large text on screen.                                                      | One clear focal point, everything else steps back by colour, not size.                                                      |
| 2026-12-09 | Mobbin, [grouped list](https://mobbin.com/screens/ef923b0e-9a40-4fdd-80f2-f3aafb4f36ce)              | Status groups have a tinted header strip with a count, and items have no card at all.                                                                             | Grouping without boxes: the list stays a list.                                                                              |
| 2026-12-09 | Mobbin, [context menu with submenu](https://mobbin.com/screens/f71cec1e-a119-485b-9164-969169030e1a) | Menus: about 8 px radius, a hairline ring and a soft shadow, 28 px items with icon, label and right-aligned shortcut in a muted colour.                           | Keyboard shortcuts are taught in passing, without help text. The menu looks lifted, not boxed.                              |
| 2026-12-09 | Mobbin, [move-to picker](https://mobbin.com/screens/f1e8745b-81b7-4a78-85e1-a325f4843f42)            | A filterable picker opens from the menu item, beside it, with the current value checked.                                                                          | Choices are made in place; nothing navigates away.                                                                          |
| 2026-12-09 | Mobbin, [board view](https://mobbin.com/screens/fc208a44-dbf9-4f79-b9b0-db57f9840964)                | Board cards: white on the grey sheet, hairline ring, faint shadow, about 8 px radius; lanes have no fill. A dragged card lifts with a larger shadow.              | The lifted card is the only object with depth during a drag, so the move is obvious and the rest stays still.               |
| 2026-12-09 | Mobbin, [new issue composer](https://mobbin.com/screens/ffa2e456-85c7-4005-b361-de79dc6b6dc7)        | The create dialog is a floating card at the top of the page, not centred; its properties are pill chips in one row, with the main button filled in the accent.    | Feels like a quick note, not a form. Properties are one click each.                                                         |
| 2026-12-09 | Mobbin, [settings](https://mobbin.com/screens/fbb07294-5214-4769-97e0-f2bd9f8cb36a)                  | Settings rows are grouped into rounded cards with a hairline ring; row descriptions in a muted colour at the same size.                                           | The same card language as the board and dialogs: one system everywhere.                                                     |

## Cursor (web agents app)

| Date       | Source                                                                                       | Pattern                                                                                                                                                  | Why it feels smooth or friendly                                                                    |
| ---------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 2026-12-09 | Mobbin, [new agent home](https://mobbin.com/screens/fef89c8a-bc7c-4167-9471-104efee61a6e)    | The composer is the page: one large input high on the page, repository and branch as quiet text above it, model and tools as small inline pickers below. | Starting an agent is one obvious place to type; nothing competes with it.                          |
| 2026-12-09 | Mobbin, [empty home](https://mobbin.com/screens/f56a32b4-77f5-4392-98eb-f4ecb24383a6)        | Empty state is three suggestion chips under the composer ("Run security audit"-style tasks), and "No agents yet" in the sidebar in muted text.           | The empty state is a starting point, not an illustration.                                          |
| 2026-12-09 | Mobbin, [inline setup hint](https://mobbin.com/screens/f3446a29-a899-4e74-93d4-8f2178f7c33b) | A small popover hangs from a status chip in the composer row, with one action.                                                                           | State is explained where it is shown, not in a banner.                                             |
| 2026-12-09 | Mobbin, [recent agents](https://mobbin.com/screens/fef89c8a-bc7c-4167-9471-104efee61a6e)     | Recent runs are small cards with a status chip (Branch, Merged) and a one-line meta row (models, repo, age).                                             | Status is a word in a chip, not a colour alone.                                                    |
| 2026-12-09 | Mobbin, [setup checklist](https://mobbin.com/screens/facfdb37-d755-40d8-b4c9-40f630d826f3)   | Finished setup is a checklist of green ticks, then the next step offered as a row with one filled button.                                                | Completion is shown as a list ticking off, and the next thing to do is right there.                |
| 2026-12-09 | Mobbin, [agent with diff](https://mobbin.com/screens/fa7df34d-7288-4c26-a0e9-95a84921e34e)   | Split view: conversation left, the diff right. "Worked for 37s" under the reply; changed files in a collapsible block with +/− counts.                   | The work and the chat sit side by side, so the result is never a click away. Flat panes, no cards. |
| 2026-12-09 | Mobbin, [walkthrough](https://mobbin.com/screens/f4154a68-cec3-4dbd-af91-837ba9843108)       | The finished agent shows a video walkthrough and screenshots inline, then "Review" and "Start new agent".                                                | The completion moment shows the result, not just says it.                                          |

Measured from the stills (approximate, at 1x): 13 px UI text and 12 px meta; inputs and cards at
about 8 px radius; panes separated by a single hairline with no shadow.

## Devin (official site/docs)

- 2026-12-09, [docs.devin.ai](https://docs.devin.ai/): sessions are a conversation with an embedded
  IDE, Shell and Browser; "you can find Devin's tools in the sidebar or by clicking any progress
  steps in the session". Progress steps double as navigation to the work they did.
- 2026-12-09, [docs.devin.ai](https://docs.devin.ai/): started from Slack or Teams @-mentions, the web
  app, a CLI or the API. Following the work "real-time" in the browser and IDE views.
- 2026-12-09, [devin.ai](https://devin.ai/) (marketing): "Devin reads the thread, responds to
  follow-ups"; review findings can be "assigned to Devin to fix in one click".
- Not stated on the pages read: how "needs your input" looks, motion, sound, mascot.

**Why it feels friendly:** the bot meets people where they already talk, and each step of its work
is clickable.

## Orca (official site/docs)

- 2026-12-09, [orca.dev](https://orca.dev/) (marketing screenshots): sidebar of projects grouped by
  machine, with workspaces under each; "Search, Tasks, Automations" at the top.
- 2026-12-09, [orca.dev](https://orca.dev/): status in words with a running time ("Working for 2m
  14s"); a bots page with groups "Needs you / In progress / Planned / Closed" and a "1 needs you"
  count.
- 2026-12-09, [orca.dev](https://orca.dev/): the completion moment on the phone is a question with
  the next step: "Both workers are done. Open the PR?"
- 2026-12-09, [README](https://github.com/stablyai/orca): chat and terminal can be switched; files
  dragged into the prompt; dictation.
- Not stated: motion, sound, tone, empty states.

**Why it feels friendly:** completion is phrased as an offer of the next step.

## Capy (official site/docs)

- 2026-12-09, [docs.capy.ai/welcome](https://docs.capy.ai/welcome.md): a planning agent "tells you
  only what needs you"; threads start from the app, Slack, Linear or the API.
- 2026-12-09, [capy.ai](https://capy.ai/) (marketing): status lines with personality while it
  starts; "48 PRs are ready / Merge all" as a batch completion with one action.
- 2026-12-09, [capy.ai](https://capy.ai/) (marketing): review findings sit on the lines they concern
  ("guided review"); live previews at a URL.
- 2026-12-09, [capy.ai](https://capy.ai/) (marketing): a mascot character in several poses, and a
  third-party quote praising its "whimsy". Its look and voice are its own and are not borrowed here.
- Not stated: boards, empty states, onboarding steps.

**Why it feels friendly:** waiting is given a voice, and finishing many things at once is one
action.

## Other agent surfaces on Mobbin

| Date       | Tool                  | Source                                                                                              | Pattern and why it works                                                                                                                                                                                     |
| ---------- | --------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-09 | GitHub agent sessions | Mobbin, [sessions list](https://mobbin.com/screens/4c6b8430-91b8-44c5-af53-4ea8da214d35)            | A "Needs attention" view sits beside "Created by me" in the left nav; sessions list with Active and Completed counts as tabs. The waiting things have a home of their own.                                   |
| 2026-12-09 | GitHub agent sessions | Mobbin, [session in progress](https://mobbin.com/screens/f621ecbc-de97-4a84-b0e0-0ca92fc3fdc3)      | Setup steps are a compact list of monospace lines; a faint "is working…" line under them; the composer stays live ("Steer active session while agent is working"). Work and steering are on the same screen. |
| 2026-12-09 | hilos                 | Mobbin, [teammate chat](https://mobbin.com/screens/81dfa128-e6e0-4262-9665-7a12b12d8807)            | AI teammates are listed as direct messages with small square avatars and a small bot badge; the bot's welcome message is plain and specific. Bots are people-shaped, not features.                           |
| 2026-12-09 | Tines                 | Mobbin, [composer with model menu](https://mobbin.com/screens/f2cb5b41-30bc-4690-b1d2-6c5cc4ae29da) | The model picker opens up from the composer as a roomy menu with two-line items (name, then who manages it), current one checked. Two-line items explain without help text.                                  |
| 2026-12-09 | Figma agents          | Mobbin, [agent panel](https://mobbin.com/screens/485db02a-efc0-4119-8eb9-574523ed997a)              | The empty agent panel offers three large, rounded rows of what to try, each with an icon; a one-line tip card can be dismissed. Friendly without illustration.                                               |
| 2026-12-09 | Slack agents          | Mobbin, [agents page](https://mobbin.com/screens/e181d198-0509-4e81-aa6b-057ebe1f6259)              | An installed agent shows a green dot and "Active in 3 channels and DMs": presence as a short sentence.                                                                                                       |
| 2026-12-09 | Dovetail              | Mobbin, [chat](https://mobbin.com/screens/e27731c1-7be2-4a58-8fc5-33895a3ecb49)                     | Under a reply: "Show thinking" collapsed, then small quiet icon actions. Secondary things stay folded.                                                                                                       |
| 2026-12-09 | Retool agents         | Mobbin, [deploy popover](https://mobbin.com/screens/c467f724-6814-46fc-b3dc-4c99ce69dd2b)           | A segmented control inside a popover for a small choice; the popover is anchored to its button with a hairline ring.                                                                                         |
| 2026-12-09 | Productboard Spark    | Mobbin, [agent skills](https://mobbin.com/screens/d223f693-a970-4b7b-9d2a-237a6dc4583c)             | A side sheet slides over the right of the page for detail, keeping the list behind it. Detail without losing place.                                                                                          |

## One row per tool

| Tool                  | Best at, for smoothness, friendliness and delight                                      | The one thing Concors should learn                                                                          |
| --------------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Linear                | One quiet surface language: hairline rings, soft shadows, two text sizes, even spacing | Replace borders with a hairline ring plus a soft shadow, and get hierarchy from weight and colour, not size |
| Cursor                | The composer is the centre; state lives inline where the work is; flat panes           | Put status beside the thing it describes (in the composer row, on the card), not in separate banners        |
| Devin                 | Every progress step is a link to the work behind it                                    | Make activity rows feel like doors: hover and press states that say "this opens"                            |
| Orca                  | Status as a sentence with a running time; "Needs you" as its own group                 | Phrase completion as the next step offered, in the same place the work was shown                            |
| Capy                  | Waiting and finishing have personality; batch completion is one action                 | Give the turn-finished and answer-submitted moments a small, visible reward                                 |
| GitHub agent sessions | "Needs attention" has a home; steering stays possible while the agent works            | Keep the composer fully alive and calm while a turn runs; no visual lock-out                                |
| hilos                 | Bots are teammates with faces and plain words                                          | Bot avatars should be the warmest thing on screen; chrome around them should be quieter                     |
| Tines                 | Two-line menu items explain without help text                                          | Menus with room: 28–32 px items, generous padding, a soft lifted surface                                    |
| Figma agents          | Empty states are a few large, friendly starting rows                                   | Empty states offer starting points in the same row language as the rest of the app                          |

## Principles for Concors

Each principle names the clunk items from [audit.md](audit.md) it answers.

1. **One elevation language.** Surfaces lift with a hairline ring and a soft shadow; borders are
   kept for dividers inside a surface. (Clunk 1, 2, 9)
2. **Every overlay enters and leaves.** Dialogs, menus, popovers, tooltips and toasts share one
   enter and one exit motion, from their origin, and leave faster than they arrive. (Clunk 3, 4, 8)
3. **One clock.** Durations and easings come from a small token set (fast, base, slow; standard,
   enter, exit, spring); no component picks its own milliseconds. (Clunk 4)
4. **Press means something.** Every clickable thing has a hover fill, a press response and a focus
   ring that look related, and they animate on the same clock. (Clunk 5)
5. **Fewer sizes, clearer weight.** Two or three UI text sizes; hierarchy from weight and three text
   colours. (Clunk 6)
6. **Even rhythm.** One spacing step for the gap between related items, one for groups; cards and
   rows share padding. (Clunk 7)
7. **Nothing pops in.** Things that appear in a list (a new row, a card in a lane, a tool call)
   fade and rise a few pixels; things that leave fade first. (Clunk 3, 10)
8. **Status where the work is.** Working, waiting and done are shown on the row, card or composer
   they belong to, and change in place without a jump. (Clunk 10, 11)
9. **Mark the finish.** A turn finishing, an answer submitted and a card reaching Done each get a
   small, quick acknowledgement. Calm, never a celebration. (Clunk 12)
10. **Panes switch, they don't swap.** Chat/Kanban and chat switches crossfade on the content area
    instead of replacing it in one frame. (Clunk 3, 13)
11. **Reduced motion is a first-class mode.** Every motion token collapses to an instant change or
    an opacity fade under prefers-reduced-motion. (All)
