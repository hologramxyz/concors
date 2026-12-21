# Bots, chats, channels and artifacts

Product decisions for the local integration branch, December 20, 2026.

## One example

In #launch, Maya asks `@scout` to prepare the website release. The bot replies in the thread with what done means: the release branch builds, the tests pass and a pull request is open for review. Maya selects **Start**. The bot starts a chat on Maya’s machine with her Claude subscription and drives it, posting short updates in the thread. When the build is green, it starts a second chat to review the pull request. Maya opens the thread on her phone: the job’s state, the branch and pull request so far, and the chats with what each is doing. She answers the approval pinned above the composer, then opens the build chat to read every tool call and diff. Tong, also in #launch, replies in the thread to ask the bot to bump the docs site too, then watches the review chat and forks it to try another approach on his own machine. When the pull request is open and reviewed, the bot posts the result and stops.

## What belongs where

| Item     | What it is                                                           | How it connects                                                                                                        |
| -------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Bot      | A reusable identity, instructions and provider connection            | Asked directly or mentioned where it has access. Takes on jobs.                                                        |
| Job      | One deliverable a bot works toward, with its goal and done condition | Lives in the thread that asked for it. Groups the chats the bot drives. Opens from the bot, the channel or Tasks.      |
| Chat     | One work session, with one history and a project                     | Runs on its host’s machine. Opens from its project, its job, its thread card or Tasks. Every view opens the same chat. |
| Channel  | A conversation, its members and the context selected for shared work | A person can start a chat from a thread, or ask a bot for a job. Members can watch what starts there.                  |
| Artifact | A saved output such as a note, link or preview                       | A channel card references the saved item. Opening it respects its audience and the underlying resource’s access rules. |

## Hosts and drivers

Every chat has a **host** and a **driver**.

- **The host** is the person whose machine and provider account run the chat. A bot asked by Maya runs its chats on Maya’s machine, so Maya hosts them. The host can always read everything, answer approvals and type into the chat.
- **The driver** pushes the chat toward a result. It is either the host or a bot. A bot drives only the chats it started for its job.

When a bot drives, the chat shows each message it sent with the bot’s name, so the host can tell the bot’s prompts from their own. When the host types into a chat the bot is driving, the bot stops sending to that chat and notes the hand-over in the job. The host can choose **Hand back** to let it continue.

The bot’s owner gets no access to the chats through the bot. The chats belong to the host.

## Who can see a chat or job

| Role      | Can                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------- |
| Host      | Everything: messages, approvals, the machine, the provider account, **Stop** and who can see it |
| Can view  | Watch the job and its chats live, and **Fork** a chat                                           |
| No access | See the card with the title, host, bot and status, and **Private**                              |

The place work starts decides its audience:

- **A direct message or personal work.** Private to the host. This includes asking a teammate’s bot in a DM.
- **A channel or a thread in it.** Everyone who can read the channel can view. Access follows the channel’s members: people who join can view, people who leave lose access. A private channel limits it to its members.

The host can make a channel job or chat private from its card. Membership is rechecked on every read.

Nobody but the host and the driving bot can send messages in a chat in this version. A teammate steering would spend the host’s personal subscription, which provider terms don’t allow. To change direction, reply to the bot in the job’s thread or fork the chat.

## The job is its thread

The job lives in the channel thread that asked for it, so there is one log and teammates talk to the bot where the work is. The bot’s replies are its updates. The thread opens beside the channel, with three additions:

- **Pinned at the top:** the job’s state, how many done conditions are met (the list opens from the count), whose machine runs it, what it has made so far (a branch, a pull request with its size, saved artifacts) and its chats, each with what it is doing now. A chat opens beside the thread.
- **Pinned above the composer, for the host:** what needs them, answered in place with the Tasks review: the chat with its provider, machine and wait, the request ("Wants to run a command"), why, the command, then **Open chat**, **Decline** and the chat’s one-time choice (**Allow once**). When the job is paused: **Stop** and **Continue**.
- **The composer:** anyone who can read the channel replies to the bot here.

The request in the channel shows the job card, then the avatars of everyone in its thread (the bot, the host and whoever replied) and the reply count, as Slack shows a thread. The card and the count open the thread.

The bot never posts a job’s updates to the channel itself. They go in the thread, and the card under the request changes in place: its state, what needs the host and each chat’s line. The channel stays a conversation however many jobs run in it.

## Jobs and when the bot stops

A job starts with a goal and a **done when** condition. The bot proposes it from the request, such as “tests pass and a pull request is open”. The person asking can edit it before the bot starts. Prefer conditions the bot can check: a passing command, an open pull request, a working preview link.

After each chat finishes, the bot reads the outcome and decides the next step: follow up, start another chat, or finish. It stops in one of these states:

| State         | When                                                                                           | What happens next                                                                     |
| ------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **Done**      | The done condition is met                                                                      | The bot posts the result and any artifacts in the thread. It sends nothing more.      |
| **Needs you** | A chat waits for an approval or answer, the bot needs a decision, or the host took over a chat | The job appears in the host’s Tasks. The bot resumes when it is answered.             |
| **Paused**    | The job reached its safety limit of bot steps or time                                          | The bot summarizes progress and shows what it used. The host chooses **Continue**.    |
| **Waiting**   | The host’s machine is offline or the provider subscription hit its limit                       | The bot resumes when the machine or account is available. It never switches who pays. |
| **Stuck**     | The same step failed twice, or a follow-up repeats an earlier one without progress             | The bot explains what it tried and stops.                                             |
| **Stopped**   | The host chose **Stop**, or the host or bot lost access to the channel                         | The bot interrupts the chats it drives and sends nothing more.                        |

There is no cost estimate before a job starts. The chats run on the host’s own subscription, and the bot’s own steps cost a few cents each and can’t be predicted. A quiet safety limit stops a job that runs on: 20 bot steps or 2 hours by default. The host sees what the job used only when it pauses, and spending stays in **Settings → Usage**. Actions that are hard to undo, such as merging or deploying, always need the host’s confirmation, whatever the limits.

## Watching and forking

Watching reads a chat live from the host’s machine. The server checks access and gives the viewer a short-lived machine token that names that one chat with the watch role. The machine allows only reading that chat. It shows what the host sees, without the controls to answer approvals, send messages or stop the agent. When the host’s machine is offline, the job shows the last status, the thread and the outcomes the server already has.

**Fork** starts a new chat on the viewer’s machine with their own provider account. The visible turns go in as reference material for the first message, which the viewer writes. Nothing else is copied: no files, approvals, provider history, credentials or pending work. The fork belongs to the viewer, starts private and never syncs back. Its header ends with **Forked from** and a link to the original.

Fork asks where, in a popover above the button: the **machine** (this one first), the **project** there that is a clone of the same repository and the **agent** (the original’s, when the viewer has it signed in). When the repository is on this machine, everything is already chosen and Fork is one click. When it isn’t, the project is left empty with **Clone** among the choices. The new chat opens in that project, unsent: the teammate’s turns wait in the composer as a reference the viewer can remove, and the first message says what to try.

To get to a teammate’s chat: the job card in the channel opens the thread, and the chat in its pinned summary opens beside it. **Fork** is at the foot of the chat: a secondary button while the bot still works, since replying in the thread is how to change its direction, and the primary once the chat has ended, when forking is the only way to carry it on. **Save for later** in its header keeps the chat under its channel in the viewer’s sidebar after the job ends, for them alone, as saving a message does. A saved chat is a link, not a copy: it opens only while the host’s machine is on and the viewer can still view it. Fork is how to keep a copy. Pinning stays the channel’s: pinning a job’s request pins the job for everyone, and it appears under the channel’s **Pins**.

## Sharing your own chat

A chat you start yourself is private. Sharing it gives a channel’s members view access, live, the same as a job’s chats: they can watch and fork, not steer. It always shares the whole chat; there is no sharing part of one. Two ways in, and both end in the same message in the channel:

- **From the chat.** Who can see it sits in its header, as one control: **Only you** with a lock opens a popover with the channel and an optional message. Once shared, it reads **Shared in #launch** with who is watching, and its menu has **Stop sharing**. The chat’s sidebar row gets the shared mark. It stays out of the composer: sharing is about the whole chat, and the composer’s tools are about the next message.
- **From the channel.** The composer’s **+** lists your chats the channel can’t see yet, live first: not a job’s chats, which are in its thread, and not chats already shared there. Picking one moves the cursor to the message. The one you pick sits in the composer as a chip, **Whole chat, live**, and goes out with what you type.

The message carries a card with the chat’s title and live status, which opens it beside the channel. Stopping sharing keeps the message and turns the card into “Batch tax quotes is no longer shared”; forks already made stay their owners’. For the channel’s other members, a shared chat appears under the channel in the sidebar while it is live, like a job’s; for its host it stays in its project, with the shared mark.

## Channel tabs

As Slack has Files & links and Pins beside Messages, a channel has four tabs under its name:

- **Messages:** the conversation.
- **Chats:** the channel’s jobs and the chats people shared to it, live first, then finished, each as the card it has in Messages. Private jobs show as private.
- **Artifacts:** what was made in the channel, newest first. Each says who made it and where: “@scout for Riley in Website release”, or the person who saved it. The job opens its thread; the artifact opens beside the channel. An artifact from a private job appears only to those who can see the job.
- **Pins:** the channel’s pinned messages, including pinned job requests.

The team-wide **Artifacts** page stays the place for everything, with the same source on each row and filters for channel, bot and person.

## Sidebar

Each thing appears once, where it lives:

- **Bots** lists each bot, animated while it works on a job. The row opens the direct conversation with the bot, as today. A job started there sits under the bot.
- **Channels** lists each channel. Under it are its live jobs (a job is a thread in the channel), the live chats people started from its threads and the chats you saved.
- **Projects** holds every chat on your machines, including the ones a bot drives, which show the bot’s avatar. A job’s chats are not repeated under the job: the job’s summary lists them.

What needs you is marked once, on the job. Only live jobs and chats appear under Bots and Channels, besides saved chats: working, needing someone or paused. Finished ones leave the sidebar. Find them in Tasks, the project and the channel’s **Chats** tab.

## Spending

- Each chat spends its host’s provider account. Each bot step spends the bot credits of the person who asked, until the job’s safety limit. Watching costs nothing. A fork spends the viewer’s account.
- Keep bring-your-own Devin and Grok Bot connections personal for the first pilot. A channel mention must never silently spend another member’s account.
- Sharing an artifact from Personal creates a team copy. Sharing the output does not grant access to the source chat, provider account or local machine.

## What exists and what is missing

- **Personal agent bots already drive chats.** They run on Supervisor, which watches and waits on chats, is notified when they finish or need approval, and marks the messages it sends (`origin`). They have no job record, done condition or job limits.
- **Managed bots act once per mention.** A finished chat posts its outcome to the room, but the bot takes no further turn. Only reads trigger a follow-up (`concors-server` `src/modules/team/routes.ts`).
- **Managed bot follow-ups look like the host’s own messages.** They are queued as plain text (`apps/desktop/src/team/machine.ts`).
- **Nothing groups chats into a job.** `botStart` tags one chat with the asking user and bot. The server keeps no session ID for it (`team_bot_action`).
- **Only the person who asked can see a bot-started chat.** The side panel checks the asking user (`apps/desktop/src/team/bot-start.ts`). There are no roles.
- **Artifacts don’t say where they came from.** A team artifact is a title with a link or text (`team_artifact`): no channel, job, chat, creator or audience. Every team member sees every one, so a private job’s output would leak. Channels have no tabs, and saved messages have no list.
- **Existing limits apply per reply:** 12 steps, 2 minutes and a $0.25 reservation, and a merge needs confirmation. Devin sessions have an ACU cap.

## Build plan

The watch role, machine-side enforcement and the start dialog already exist on the unmerged `feat/multiplayer` branch (December 3). It is built on organizations rather than teams and its migrations clash with `main`, so port the pieces instead of merging it.

1. **Server: jobs.** Add a job record: team, room, thread, host, bot, done condition, limits, steps used, state and outputs, with its chats (machine, project, session ID, title, status, last outcome). Fill the chats from the existing start claims and completion reports. Add a `job` card kind. Give artifacts their source and audience: room, job, chat, creator or bot, and who it was made for, so the channel’s **Artifacts** tab and the team page can say where each came from and hide a private job’s.
2. **Server: the loop.** When a chat in a job reports its outcome, run the bot’s next turn with the job’s goal, done condition and outcomes so far. Charge the person who asked, enforce the job limits and record the state transitions above. Give the bot a `finish_job` tool with the result and a `need_decision` tool for questions.
3. **App: mark the driver.** Send the bot’s follow-ups with the bot as their origin and show its name on them. Detect when the host types into a driven chat and report the hand-over.
4. **Server: watch tokens.** Add a route that checks room access and mints a machine token for the viewer with one `{ project, session, role: "watch" }` grant. Port the role ranks from `feat/multiplayer` (`src/modules/shares`) without steer, admin or organization grantees.
5. **Daemon: enforce watch.** Port the deny-by-default policy from `feat/multiplayer` (`packages/daemon/src/access`, `packages/protocol/src/access.ts`), limited to reading one session’s history and updates.
6. **App: the job thread and sidebar.** Add the pinned summary to the existing thread panel (`team/conversation.tsx`) and the pinned Needs you, using the Tasks review (`personal/task-responses.tsx`). Reuse `BotStartedChatPanel` for each chat, connected through the watch token on someone else’s machine. Add **Stop**, **Continue** and **Hand back**. Add jobs, live chats and saved chats under their channel, the reply avatars under a request, and the channel’s **Chats**, **Artifacts** and **Pins** tabs. Show driven chats in Tasks with the bot’s name. The mockup is in Storybook under **Team → Jobs (mockup)** (`apps/desktop/src/team/jobs`); its **Prototype** story puts every piece together, clickable.
7. **Server and app: share a chat.** Record a share (chat, room, who shared it, when, stopped) and post its card as a message; the watch token route accepts a share as well as a job. Add the header’s visibility control with **Stop sharing**, and the channel composer’s **+**. The mockup has the **ShareFromChat** and **ShareFromChannel** stories.
8. **App: fork to my machine, and save.** Add **Fork** with its machine, project and agent picker to the chat panel (match the project by its git remote; the server needs the chat’s repository, not its path), and **Save for later**, which the server keeps per person (a watch link, not a copy). Keep the bot and the original chat when forking on the same machine too (the daemon clears `botStart` today).
9. **Fixes found on the way.** Handle `concors://session` links in messages (the outcome report’s **Open session** link does nothing). Recheck room access when claiming an action and team membership when following up. Update `managed-teams.md`, which still mentions **Group agent chats**, and the server’s `managed-team-pilot.md`, which says outcomes aren’t posted to the room.

Personal agent bots can show the same job thread early, since Supervisor already runs the loop on the host’s machine. They need the job record, the done condition and the limits.

## What can be tested now

The local branches combine the personal provider picker, floating chat launcher, managed bot reply cards, the read-only side panel and session outcome reports. The side panel opens only for the person who asked the bot. Devin uses one capped session per bot. Grok Bot returns a webhook receipt and keeps results in Grok. The provider tests simulate delivery.
