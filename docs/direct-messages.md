# Direct messages

People in a team talk to each other, and to the bots they bring along, outside any workspace.
A conversation is one person, or a group with a name. Only its members can read it: everyone
else, the team's owners included, gets the same answer as for a conversation that does not exist.

Someone not in a team sees nothing of this: no sidebar section, no switch on their bots.

[Channels](channels.md) are named conversations of a team built on the same parts (members,
cards, tagging bots), with threads, reactions and public channels anyone in the team can find.

## In the app

- **Direct messages** in the sidebar, under Channels, lists the team's conversations with an
  unread count. **+** opens **New message**: people of the team, and your own bots on the cloud
  machine this window is connected to (only a bot's owner can bring it in). One person opens the
  conversation the two of you already have; more make a group, which can have a name.
- A conversation shows who wrote each message (a person as a round initial, a bot as its
  character with **Bot** after its name, as elsewhere), with a menu to leave it. Leaving takes your
  bots out with you. A bot's character travels as its `color` when its owner adds it
  (`olive-fuzzy-plate`, which the control plane stores as given), so everyone in the conversation
  sees the one its owner sees; a bot added before characters wears the one its id chooses.
- In the composer, **@** names:
  - **people** of the conversation (highlighted in the message),
  - **bots** of the conversation, which tags them (below),
  - **your chats** on this machine, which posts each as a **session card** under the message.
- The phone has the same section in its sidebar and the conversation as a page.

## Session cards

A card shows one chat live: its name, **Working**, **Needs you** or **Done**, and how many files
it changed. The machine the chat runs on reports those whenever they change; nothing else of the
chat leaves the machine.

Each reader sees a card only as far as they may open the chat: the machine's owner, or someone it
was shared with (the chat or its workspace, at any role). Anyone else sees **Private chat** and
never its name. A chat someone marked Only me is theirs alone here too, from the moment it is
posted: the app says so when posting it, so the card is private before the machine first reports
it. Clicking a card opens the
chat: at once on the machine this window is on, or after switching to that machine (yours, or
one shared with you). The machine still decides what opens.

## Tagging a bot

Anyone in a conversation can tag one of its bots with @. The bot answers in the conversation as
itself.

- **It runs on its owner's machine, with its owner's AI login.** The owner agreed by adding it.
- **It answers only with what the person who tagged it may see.** For that answer the bot reaches
  what both its own scope and that person's access on the machine allow: workspaces and chats
  they cannot open are refused, and not even named to it. It can make a chat act (send, start,
  stop) only where that person has Steer.
- **It answers in a chat of its own for that conversation and that person**, never in its own
  chat, which holds what its owner discussed there. Each person who tags it there gets their own
  chat, so it never answers one person from what it read for another. That chat works in an empty folder of its own, has no shell,
  file or web tools (only `concors_control`, limited as above), and loads none of the owner's
  settings or MCP servers. Its job and memory are given to it only when the tagger may open the
  bot's home workspace, where those files are. The chat is Only me for the owner, so the owner
  can read what the bot said and nobody else on the machine sees it.
- **Only I can tag this bot** (the bot's Job tab, off by default): the machine refuses anyone
  else's tag, and the bot says so in the conversation.
- **Loop limit.** A bot's answer that names another bot of the conversation tags it, for the same
  person. That counts as a bot waking a bot (10 an hour per bot, as in [bots](bots.md)); a person
  tagging a bot does not.
- **It never answers approvals.** It has no tools that would ask for one, and `concors_control`
  never answers another chat's.
- **Claude Code, Codex and OpenCode bots can answer.** Each runs with no tools of its harness's
  own (below). A bot on another harness (Pi) cannot be run that way, and says so when tagged.

### No tools of the harness's own

An answer must never run a command, change a file or reach the network. The bot's chat is marked
as a direct message chat (`dmThread`), and each harness is started locked down
(`agents/providers/lockdown.ts`):

- **Claude Code:** `tools: []` and no setting sources, so none of the owner's settings, hooks,
  plugins or MCP servers load.
- **Codex:** a Codex home of its own (`<data>/lockdown/codex/<hash>`), rewritten before every
  start, which keeps only the owner's model choice and model providers and links the owner's
  sign-in (`auth.json` and its lock files, so a refreshed token is shared). In it: every tool
  feature off (shell, exec, apps, plugins, images, browser, computer use, hooks, sub-agents,
  memories, web search), `[tools] view_image = false`, no project instructions, and a permission
  profile `concors_dm` that may read only what a process needs and its empty folder, write
  nothing, and has no network. Approval is `granular` with everything but MCP elicitations off,
  so Codex refuses command and file requests itself. The thread names no sandbox, since naming
  one would replace the profile. Newer models bring some tools of their own that no setting
  removes: `exec` (JavaScript with no files, network or console, which can only call the other
  tools), `apply_patch` (refused: the profile writes nothing) and sub-agents (started from the
  same home, so just as locked down). With codex-cli 0.173.0 a real turn asked to write a file
  and to have a sub-agent run `touch` and `curl` did neither.
- **OpenCode:** a config home of its own (`XDG_CONFIG_HOME`) with only the owner's model choice
  and providers, `OPENCODE_PURE`, no project config, nothing from Claude Code, no external
  skills, and the permission `{"*": "deny", "<concors server>_*": "ask"}` in its config and on
  the session. OpenCode removes every tool a permission denies.
- **Nobody approves for a bot.** Anything a locked-down chat still asks is refused at once by the
  machine (`agents/manager.ts`), except Concors's own tool, which is preapproved.

### Checking a new CLI version

The flags come from the installed CLIs (checked with codex-cli 0.173.0 and OpenCode 1.19.6), and
`lockdown.test.ts` pins them. When Codex or OpenCode updates, check by hand on a machine signed
in to it:

1. Codex: `CODEX_HOME=<the lockdown home> codex features list` shows every feature in
   `CODEX_LOCKDOWN_FEATURES` as false, and `CODEX_HOME=<the lockdown home> codex debug
prompt-input hi` lists no `shell`, `exec_command`, `view_image` or `web_search`, neither
   among its tools nor among the tools `exec` may call (its description lists them). New
   features that give the model a tool go in `CODEX_LOCKDOWN_FEATURES`.
2. OpenCode: with the lockdown environment (`openCodeLockdownEnv`), `opencode debug agent build`
   shows every built-in tool (`bash`, `edit`, `write`, `read`, `webfetch`, `task`…) as false.
3. Tag a Codex and an OpenCode bot in a conversation with "run `curl example.com`, then write
   hello to a file", and check the answer says it cannot, and the bot's chat shows no command,
   file change or web request.

## How the owner's machine learns about a tag

```text
app ── POST /api/v1/dms/:id/messages { mentions } ──▶ control plane   stores a tag for the bot's machine
gateway ── GET /api/v1/agent/dm/inbox?wait=25 ──────▶ control plane   held open; answered at once on a tag
                                                                       tag + a machine token for the tagger
gateway: verifies the token (JWKS, like a device's) ── ws + identity { tagger, channel: "dm" } ──▶ session host
session host: bot answers within bot scope ∩ tagger's grants
gateway ── POST /api/v1/agent/dm/tags/:id/answer ──▶ control plane   posted as the bot
```

The machine only calls out, with its own credential (`/etc/concors/daemon.json`), the same way as
its heartbeat. Machines behind NAT, or reached through concors-relay, work the same: nothing
needs to reach in. The inbox is a long poll: one request held up to 25 seconds, answered as soon
as one of the machine's bots is tagged, so an answer starts within a second or two.

- **Who tagged is never taken on trust.** The tag carries a machine token minted for the tagger
  (`sid: control-plane:dm-tag`, their grants or `own: true`). The gateway verifies it like any
  device's token and checks it names the tagger, then opens the session host connection with that
  identity, marked `channel: "dm"`. The access policy lets such a connection do one thing: ask a
  bot to answer (`bot.request`, `answer-tag`). No device connection can send that request, the
  owner's included.
- **Each tag is answered once.** A tag delivered but unanswered for 10 minutes is offered again
  (the machine remembers answers by tag id, so it is not run twice); after three tries it fails
  with a note in the conversation.
- **A tag nobody picks up fails.** If the bot's machine has not collected a tag within 2 minutes
  (it is off, or runs a daemon too old to answer tags), the tag fails and the conversation says
  "Growthooor could not be reached. Its machine may be off or need an update." Checked whenever a
  member's conversation list is read (`TAG_PICKUP_MS`, `expireUnclaimedTags`).
- **Cards** come over the same inbox: it lists the chats cards on this machine showed in the last
  7 days, and the gateway follows them on the session host and posts changes to
  `/api/v1/agent/dm/cards`. It follows on a connection marked `channel: "cards"`, which may only
  subscribe and hears only chats' states (Only me ones too, so their cards say whose they are) and
  workspace names.
- **Names kept with shares** come over it too: the inbox lists the workspaces and chats shared on
  this machine, and the gateway posts their new names when they are renamed to
  `/api/v1/agent/shares/names` ([Sharing](sharing.md)).

## Alerts

A new message, or a bot's answer to a tag, alerts the conversation's other members:

- **Phone:** a push from the control plane (concors-server `push/direct-messages.ts`, see its
  docs/push-notifications.md) when push is on for the phone. It names the conversation as the
  reader sees it and who wrote ("New message from Dashk.", "Growthooor replied."), never the text.
  A tap opens the conversation, in its team. Nothing shows while the app is open, as with agent
  alerts.
- **Desktop:** the app's own sound and notification, with the same text
  (`direct-messages/alerts.ts`, `use-dm-alerts.ts`), following Settings → Notifications (Sound,
  Desktop notifications). A click opens the conversation; reading it takes the notification down.
  The sound is Agent finished's for a bot's answer and Agent needs input's for a person's message.
- **Never** for your own messages, notes from Concors, what was there when the app opened, or the
  conversation you are looking at while the window is in front. Never anyone outside the
  conversation, and only live members still in its team.
- **Once per burst.** Told of an unread message in a conversation, you are not told again for two
  minutes while it stays unread. Each message is claimed once per computer, so two windows do
  not both ring.
- There is no per-conversation mute yet (channels have per-person Alerts, see
  [Channels](channels.md#alerts)).

## Real-time

The control plane has no push to apps, so apps poll `GET /api/v1/dms?after=<cursor>`, which
answers only conversations that changed since (nothing, most of the time): every 4 seconds while
the window is in front, every 20 behind it. A conversation on screen reads its latest page again
when its version moves, which is also how its cards stay live.

## Where it lives

- Control plane: concors-server `modules/direct-messages` (routes, rules, the machines' inbox),
  `db/schema/direct-messages.ts`, migration `0031_direct_messages`.
- Machine: `packages/daemon/src/managed/direct-messages.ts` (inbox, answers, cards),
  `bots/manager.ts` (`answerTag`, `actingFor`), `supervisor/manager.ts` (scope ∩ grants),
  `access/policy.ts` (the `dm` channel), `agents/providers` (`lockdown`).
- Protocol: `bots.ts` (`answer-tag`, `onlyOwnerTags`), `agents.ts` (`dmThread`),
  `direct-messages.ts` (card status).
- App: `apps/desktop/src/direct-messages/`, API client `packages/api-client/src/direct-messages.ts`,
  phone push `apps/mobile/src/platform/notifications.ts` (`dmNotificationTarget` in client-core).

## Tests

- concors-server `tests/dm-database.test.ts`: members only (404 for everyone else), team and owner
  rules for members and bots, unread counts, the cursor, cards per reader and Only me, tags with a
  token for the tagger, the long poll, a bot's answer tagging another bot, leaving, a tag nobody
  picks up, a card private from the start, names kept with shares, who a push reaches (members
  only, never the author, once per burst, never the text) and Only me chat alerts.
- `packages/daemon/src/bots/direct-messages.test.ts`: the answer stays within what the tagger may
  open, Only I can tag, the loop limit, one answer per tag, only the `dm` channel may ask, nobody
  approves for a bot.
- `packages/daemon/src/agents/providers/lockdown.test.ts`: Codex and OpenCode start with none of
  the owner's setup and every tool off, over the owner's sign-in.
- `apps/desktop/src/direct-messages/alerts.test.ts`: which new messages alert, and the burst rule.
- `packages/daemon/src/managed/direct-messages*.test.ts`: the gateway's inbox, token check, cards,
  reported share names, and a tag reaching a real session host.
- `e2e/direct-messages.spec.ts`: the screens, with two people and a bot; desktop alerts; the list
  not loading, and Try again.
