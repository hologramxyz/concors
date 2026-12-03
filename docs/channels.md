# Channels

A channel is a named place in a team where people and their bots talk about one thing, like
`#launch`. It works like a group [direct message](direct-messages.md) (members, live session
cards, tagging bots) and adds threads, reactions, a New line, per-person alerts, public channels
anyone in the team can find, and starting a chat from a thread with what it brings along.

Someone not in a team sees nothing of this.

## Public and private

- **Public** channels are listed in **Browse channels** with their topic and member count.
  Anyone in the team can open one and read it before joining; the composer is then a **Join
  channel** bar. Only members post, reply, react, set alerts, invite and leave.
- **Private** channels are their members' alone. Everyone else, the team's owners included, gets
  the same answer as for a channel that does not exist, and Browse never lists them. The sidebar
  shows them with a lock.
- Names are lowercase words joined by `-` (the dialog shows "It will be #pricing-launch"). Only
  public channels need a unique name in the team; private ones may repeat a name, and the
  sidebar tells them apart by the lock.

The control plane enforces all of this (concors-server `modules/direct-messages/channels.*`); the
app only shows what it is given.

## In the app

- **Channels** in the sidebar sits above Direct messages. Its **+** offers **New channel** and
  **Browse channels**. A channel with new messages is bold; @-mentions add a count.
- **New channel**: a name, a topic, and a **Private** switch.
- The channel's header shows `# name`, the topic, the members' faces with a count ("3 people,
  1 bot") and **Invite**. Below it are three tabs:
  - **Messages**: the conversation.
  - **Files & links**: links posted in the channel and the chats shown in it that you may open,
    each linking back to where it was posted. For a chat on the machine this window is on, it
    lists the files the chat changed; for others, how many.
  - **More**: **Alerts** (below), **Invite people** and **Leave channel**.

### Messages

- Full-width rows. A person's messages within five minutes of each other are grouped: only the
  first shows the face and name, the rest show their time on hover.
- Each day starts with a day line; its label (**Today**, **Yesterday**, or the date) stays at
  the top while that day scrolls.
- A red **New** line sits above the first message someone else wrote since you last read the
  channel. It stays put while you read and goes when you post.
- **Reactions**: hover a message for its tools, or click a reaction under it to add or take back
  your own. Hovering a reaction names who reacted. The picker offers 👀 ✅ 🙌 👍 🎉 ❤️.
- **Replies row**: the faces of who replied, "2 replies" and when the last one came. It opens the
  thread.
- Hover tools: a reaction, **Reply in thread**, and **…** with **Start a chat from this thread**.
- The composer's **+** offers **Start a chat** and **Tag people, bots and chats**. **@** names
  people, bots and your chats, as in direct messages.

### Threads

A thread opens in the one panel on the right (on the phone it covers the channel). Replies stay
in the thread; the channel shows only the replies row. The panel's composer has **Start a chat
from this thread**. When a chat is opened from the thread, it replaces the thread in the panel
and a back arrow returns to the thread.

### Bots

A bot is added like a person (by its owner, from their machine). Tagged in a channel, it answers
**in the thread it was tagged in** (a tag in the channel itself starts a thread on that message),
reading that thread as its context. Everything else about tagging, who it answers for and what
it may reach, is as in [direct messages](direct-messages.md#tagging-a-bot).

## Start a chat

From a thread's **…** menu, the thread panel, or the composer's **+**:

- **Where**: the workspaces you may steer, on the machine this window is on.
- **Agent**: the harnesses installed there (Codex, Claude Code, OpenCode).
- **What should it do?**
- **Bring along**: chips of what the agent gets. From a thread it starts with the thread (who
  said what) and the links in it; **Add** (always there; it waits once everything is brought
  along) offers the other links posted in the channel, the chats in it you may open, and the
  files those chats changed on this machine, each with its change. Only what you can see is offered, and the agent gets only the chips
  left in place.
- **People in #channel**: **Can watch** (the default), **Can steer** or **No access**.

**Start chat** then:

1. creates the chat in that workspace and sends the request, with each chip as an attached
   Markdown file, shown as chips on its first message with the icon each had (thread, link,
   chat or file);
2. shares the chat with the channel at the picked role (none for No access). The share names the
   channel, not its people, so whoever joins later can watch and whoever leaves cannot
   ([Sharing](sharing.md));
3. posts its live card back where it started ("Started a chat in Concors site."), in the thread
   when it came from one;
4. opens the chat beside the channel.

A teammate who opens the card watches or steers the chat, as the machine allows. Anyone the chat
is not shared with sees **Private chat** and never its name.

## Alerts

Per person, per channel, from **More → Alerts**:

- **@mentions and your threads** (default): a message that @-mentions you, or a reply in a
  thread you wrote in, tagged a bot in, or were mentioned in.
- **Every message**: also every message of the channel itself.
- **Off**: nothing.

The phone gets a push from the control plane (titled `#launch`: "Dashk mentioned you.", "New
reply from Dashk.", "Growthooor replied."); a tap opens the channel. The desktop gives its own
sound and notification with the same words, following Settings → Notifications. As with direct
messages: never your own messages, never the text, never for the channel you are looking at
while the window is in front, and once per burst.

## Real-time

Like direct messages, apps poll `GET /api/v1/channels?after=<cursor>`: every 4 seconds while the
window is in front, every 20 behind it. A channel on screen reads its latest messages again when
its version moves (a message, a reply, a reaction, a card changing), and an open thread reads
itself again.

## Not built

- Uploading files into a message: the control plane has no file storage yet. Files & links lists
  links and the files chats changed.
- A bot starting a chat with Bring along: only people start chats from a channel.

## Where it lives

- Control plane: concors-server `modules/direct-messages/channels.*`, migration `0034_channels`,
  push in `push/direct-messages.ts`.
- App: `apps/desktop/src/channels/` (store, model, page, thread, start a chat, browse,
  alerts), sharing with a channel in `packages/api-client/src/team.ts`, the phone's page in
  `apps/desktop/src/mobile/shell.tsx`, its allowed calls in `packages/client-core/src/mobile-bridge.ts`.
- Phone demo: `apps/mobile/src/demo/channels.ts` (`?demo-channels`).

## Tests

- concors-server `tests/channels-database.test.ts`: private channels hidden (404) from everyone
  else, public ones readable and joinable, members-only writes, threads, reactions, unread and
  mention counts, alerts per setting, sharing with a channel, and who a push reaches.
- `apps/desktop/src/channels/model.test.ts`: grouping, the New line, days, reactions, names,
  links, what Start a chat brings along, and desktop alerts.
- `e2e/channels.spec.ts`: making, browsing and joining; a thread, reactions and the New line;
  a teammate's view with Private chat; starting a chat from a thread with Bring along, its card
  in the thread, Files & links, and a teammate watching it; a private channel nobody else finds;
  a bot tagged in a thread answering there.
- `apps/mobile/e2e/channels.spec.ts`: the same on a phone at 375px, dark and light.
