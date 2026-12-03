# Bots

A bot is a long-lived agent that owns one job: "grow search traffic for our site", "run the tests
when a pull request opens". It runs on this machine with a harness you already use (Claude Code,
Codex, OpenCode), lives in one workspace, and keeps its job and memory as files there. Supervisor
is the bot that comes with Concors and reaches every workspace; any bot you make is the same kind
of thing with a narrower reach.

## Making one

Open **New tab options → Bot** in a workspace (or **New bot…** in its row's menu). Say what it
should own in plain words, or start from a template (Chief of Staff, QA Engineer, SEO writer,
Release captain, Blank), give it a name, and pick where it lives and what runs it. **Create bot**
writes `bots/<name>.md` (its job) and `bots/<name>.memory.md` (its memory) in that workspace, opens
its chat and sends what it should own as the first message. A file already there is kept.

The bot then sets itself up in that chat, with cards you already know:

- **Access**: it asks for the workspaces it needs. **Allow** grants them, **Change** lets you pick
  fewer first, or decline. Only your answer changes what it reaches; the bot can only ask.
- **A schedule**: it proposes one with the schedule tool, which asks for your approval like any
  tool call. It shows under Schedules and the bot's Runs, labelled "Created by agent".
- **A decision**: the ordinary question card, with its recommended option first.

A bot's chat has four views: **Chat**, **Job** (its job file, with how often it speaks up, what it
can see and steer, and Delete bot), **Memory** (the notes it keeps) and **Runs** (its schedules,
and who started each recent run: you, a schedule, a webhook, a mention, or another bot).

Each bot wears one of Dekid's characters: a body in one of nine colours and three textures, with
one of five faces. **Look** in New bot picks it (it starts in a colour no other bot wears yet;
**Shuffle** draws another), and the bot keeps it (`look` on the bot). A bot made without one, by an
older app or by another bot, wears the character its id chooses (`bots/character.ts`), so it looks
the same on every device. Supervisor is yellow. The character stands for the bot in its sidebar row
(the harness in the corner), its tab and pane header, direct messages, mentions and member lists,
and on the phone, with **Bot** after its name where it could be taken for a person's or a chat's.
Small ones are still; a bot's message in a direct message and New bot's picture blink now and then
and look toward the pointer, except with reduced motion. The art is 27 small WebP bodies (about
61 KB in all) bundled with the app, with the faces drawn over them as SVG.

A bot's row stays in sight even when its tab is closed. Supervisor stays at the top of the sidebar.

## What wakes a bot

- **A message**: yours, in its chat.
- **An @mention**: mention the bot (by its chat) in Supervisor or in another bot's chat, and the
  daemon hands it your message, saying where it came from ("Mentioned in Pricing fix"). Only the
  machine owner's own words wake it: a teammate's message mentioning it does nothing, and so does
  any mention in a teammate's Only me chat, which a bot never reads.
- **A schedule** it or you made for its chat.
- **A tag in a direct message**: anyone in a conversation the bot is in can @ it. It answers
  there as itself, in a chat of its own for that conversation and person, reaching only what the person who
  tagged may open. **Only I can tag this bot** (Job tab, off by default; shown to people in a
  team) makes its machine refuse anyone else. Claude Code, Codex and OpenCode bots answer, with
  none of their harness's own tools; a Pi bot says it cannot yet. See
  [Direct messages](direct-messages.md).
- **A webhook**: Webhooks lists bots as targets. A bot keeps one conversation, so its webhooks use
  same-chat delivery.
- **Another bot** (or Supervisor) sending it work with `concors_control`.

**Loop limit:** bots can wake a bot at most 10 times an hour (`BOT_WAKE_LIMIT`,
`BOT_WAKE_WINDOW_MS`), including a bot's direct message answer that tags another bot. Wake-ups by
you, schedules, webhooks and people tagging it do not count. A refused wake-up
fails the sender's tool call and shows in the bot's Runs as stopped.

## Limits it works within

- **Scope.** A bot's `concors_control` lists, reads, messages, starts chats in and steers only the
  workspaces you allowed. Others are named to it (so it can ask for them) and nothing more. It
  cannot add workspaces, send work to its own chat, or reach Supervisor's conversation.
- **Approvals and permissions.** Like Supervisor, a bot never answers another chat's approvals or
  questions and never changes any chat's permissions, its own included. Its own shell and file
  tools follow its chat's permission mode; its schedule proposals need your approval.
- **Its chat.** A bot's chat cannot be moved to another workspace, forked, imported into or
  deleted as a chat; delete the bot from its Job tab. Its chat, files and schedules stay, as an
  ordinary chat. `/clear` and switching harness keep the bot.
- **Noise.** "Speaks up" (Only when @'d, Low, Medium, High) is part of its instructions, rebuilt
  for every turn; it does not mute notifications.
- 32 bots per machine; 20 recent runs kept per bot.

## How it works

The daemon keeps bots in a `bots` table of `workspace.sqlite`. A bot's chat is an ordinary chat in
its home workspace whose `AgentInfo` carries `botId`. When its harness starts, it gets Supervisor's
control tool server (preapproved, because the daemon enforces the bot's scope) with the bot's own
instructions in front, plus the schedule tool server (not preapproved). Each prompt in a bot's chat
records who started it (`AgentItem.startedBy`) and adds a run to the bot.

Supervisor is listed as a bot (`supervisor: true`, scope `"all"`) from the state it already keeps:
its container, conversation and behaviour are unchanged (see [Supervisor](supervisor.md)).

### Compatibility

- Clients negotiate `bots-v1`. Older clients never receive `bot.list`; to them a bot's chat is an
  ordinary chat in its workspace, and its access card reads as a line of text.
- The `bots` table is new and the database format version is unchanged, so an older daemon still
  opens the database. It ignores the table, its parser drops `botId` and `startedBy`, and a bot's
  chat becomes an ordinary one without the bot's tools.
- `concors_control` gained two operations, `scope` and `request-access`. Supervisor answers
  `scope` with "all" and refuses `request-access`.
- On iOS, making a bot asks for AI sharing first, since its job goes to its harness.

Protocol: `packages/protocol/src/bots.ts`. Daemon: `packages/daemon/src/bots/`. Client:
`apps/desktop/src/bots/`.

## Checks

- `pnpm --filter @concors/daemon exec vitest run src/bots` (making bots, scope limits, access
  answers, the loop limit, mention wake-ups, run labels, deletion, the database format, and
  answering direct message tags within the tagger's access)
- `pnpm exec playwright test e2e/bots.spec.ts` (New bot through setup, Job, Memory and Runs)
