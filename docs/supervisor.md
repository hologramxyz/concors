# Supervisor

Supervisor lives in **Overview**, which opens by default on desktop and mobile and sits above Schedules in the sidebar; there is no separate Supervisor row. Explicit session links still open their chat; `?view=workspaces` opens the last workspace. It uses the existing unified agent chat,
provider/model picker, permissions, attachments, and mobile voice composer. Its conversation
belongs to the selected machine and spans that machine's open and saved workspaces. Switching
machines selects that machine's Supervisor. Switching harnesses preserves the existing
provider-specific conversation, just as in an ordinary chat.

## Try it

Run the client and daemon from this branch together (an older daemon displays an update prompt).
Open two disposable workspaces and a unified chat in each. Use your existing Claude Code, Codex,
OpenCode or other configured harness and sign-in; Supervisor does not create another account.

1. Open **Supervisor** and choose an agent/model using the usual composer chip.
2. Ask: “Find the chat where we discussed the mobile release. Read it and summarize what is left.”
3. Ask: “Tell that chat to review the release checklist, and ask the chat in my other workspace to
   review its tests.” Name the workspace/chat when several matches are similar.
4. Ask: “Let me know when that agent finishes and bring its reply here.” Supervisor can watch an
   existing conversation as well as work it starts. Approval notices identify the workspace, chat,
   and action (for example, “Write style.css” or “node --test”); they also appear when its instruction
   is queued behind an approval. Completed replies arrive as bounded quoted text in this chat,
   without another user message or model turn. Follow the chat link for the full reply or to answer
   an approval; delegated prompts carry **From Supervisor**.
5. Choose Supervisor's permissions with the existing composer picker. "Always ask", the default,
   is enough: Supervisor's own `concors_control` calls need no approval, because the daemon enforces
   their limits, while its shell and file tools still ask. Bypass permissions also lets those run
   unchecked while Supervisor reads other chats' untrusted text. New targets keep normal
   permissions; Supervisor cannot expand another chat's permissions or answer its approval prompts.
   Ask “Which agents need my approval?” to inspect pending actions. While a target is busy, send
   another instruction. It queues by default. Explicitly ask to steer
   or stop a turn when that is what you want; steering right after sending waits for the turn to
   start, and the result says whether the instruction was sent, queued or steered. Tool approvals and questions remain in the target
   conversation for you to answer.
6. Navigate away, reload, or disconnect your phone. Work continues on the daemon. Reopen Supervisor
   to see persisted history and delivery updates. Ask it to read the results for a combined summary.
7. For a longer workflow, ask it to coordinate three or four agents across two workspaces, wait for
   their results, send dependent follow-ups, and have another agent review the final work. New
   agents open in named tabs without changing your focus. Its event-driven wait can continue after
   you resolve a target approval. Ask it to stop watching a chat when you no longer need updates.
8. Open **Overview** from the sidebar to triage your sessions without opening each one. Its row
   carries the number of cards you can act on, and the Supervisor's own state (working, waiting on
   you, or news). Anything that pointed at the Supervisor (a notification, a session link, **Go to
   Supervisor** in search, **Ask Supervisor**) opens Overview with the Supervisor panel unfolded.
   The page lists every session as a card, grouped as **Needs you**, **Working**, **Ready for
   review** and **Done**, with the Supervisor chat in a panel at its right. A card shows
   "Workspace / Chat" (the chat's name opens the chat), then what the session needs in plain words
   under Needs you, with the command in monospace for an approval or the first waiting instruction
   for a paused queue. Its state line follows: files changed opens Review changes, **In a pull
   request** opens Pull requests, then how long ago. Last come its model and, on a machine shared
   with teammates or when Overview lists other machines, whose chat it is (a bot's face or a
   person's initial). Under Needs you, a card
   answers in place: **Allow once** and **Decline** for an approval, **Pick answer** for a question,
   **Review queue** for a paused queue, and **Ask Supervisor** at its right, which mentions the chat
   in the panel's message. The plain words are the Supervisor's written explanation when there is
   one, else the agent's own description of the request, its question, or the action it wants.
   Select a Needs you card for its review card, with full details and answers; the previous and
   next buttons step through the others ("Needs you 1 of 3"), and the chat's name takes over in the
   original conversation. **Ready for review** holds a finished session that left files changed
   and not yet committed; it needs a daemon that reports each session's changes (`changes.files`
   on the session), and without one finished sessions stay under Done. A paused queue is listed
   under Needs you until it resumes; an open request takes precedence over it in the same chat.
   Once resolved, the chat goes back to where it belongs.
   **Done** starts folded, with a dot while a finish nobody opened is inside. It shows the last
   day's finishes and any not yet opened; older ones fold under **Earlier**. The **In** menu
   narrows Overview to one workspace, and **List** and **Board** switch the page's layout: the
   board has a column per group, with compact cards, and Done as a thin folded column. A group
   comes from what each session is doing, so cards are not dragged between columns. Concors
   remembers the layout, List by default. Fold the Supervisor panel to give the cards the room;
   while it is folded, **Ask Supervisor** in the title bar opens it again. It starts folded on the
   board, and open on the list unless you folded it there. Drag the panel's left edge, or focus
   **Resize Supervisor** and use the arrow keys, to change its width. The panel's header shows the
   Supervisor's yellow face and the **Bot** label; folded, its edge shows the face and its state.
   While activity is first being fetched, Overview shows a loading indicator. While Overview is
   open in a window in front, the sessions it lists raise no banner. Home and End set the panel's
   limits; double-click resets it. Concors remembers its width.
   On a phone, Overview is where the app opens. It has no columns: a row of stage chips that
   scrolls sideways shows one group at a time, and tapping the chosen chip again shows them all.
   A card opens its chat, and **Ask Supervisor** (on a card, or in the header) goes to the
   Supervisor's page, with the chat mentioned; **Overview** at that page's top right comes back.
   **Everything you can see.** On desktop, Overview also lists the chats on teammates' machines
   shared with you (a whole workspace, or one chat) and on your own other machines, each reached
   as a shared chat's pane reaches it, so each machine decides what it sends. The **In** menu then
   starts at **Everything**, followed by **My machine**, **Shared with me**, and each workspace
   under the machine it is on ("Tong box (yours)", "Dashk's machine"). Where a card goes follows
   what you may do on its machine: answering an approval or question, or resuming a paused queue,
   needs Steer on the chat (the owner may do anything; only the owner runs a bot's chat). A card
   you cannot act on shows under Working instead, saying whom it waits on ("Waiting on Dashk to
   allow npm run build"), with no buttons, and is not counted. A card from another machine opens
   beside what is in view, as **Shared with you** opens it, and its answers go to that machine.
   When a machine stops answering, its cards stay where they were last seen this session, faded,
   saying "Dashk's machine is offline", and do nothing; a machine not seen this session shows
   nothing. Supervisor still reads this machine only: asked about a chat on another machine, it
   says it can only read chats on this machine for now. A phone reaches one machine at a time and
   lists the machine in view. A teammate's own Overview follows the same rules.
   Overview shows a teammate only the chats shared with them, never a bot's, the Supervisor's or
   anyone's Only me chat but their own, and what they cannot act on waits on the owner under
   Working; the Supervisor panel and **Ask Supervisor** are the machine owner's alone. Saved-turn context needs a daemon with `supervisor-briefs-v1`. A chat
   you closed (no open pane shows it) stays out of Working and Done, and of the button's count and
   dot, unless Supervisor sent it work; it still shows under Needs you while it waits on you.
9. Type **@** in the message to mention an agent or workspace, as **/** lists commands, the
   sessions most recently active first. The message reads `@Name`, and carries the agent's ID, so a
   rename doesn't change what it refers to. Closed chats come last, folded under **Closed**; a
   typed name that matches one shows it without unfolding. The phone's Mention drawer does the same.
10. Change the harness, then switch back. Each harness's conversation returns in the same chat UI.

The mobile browser acceptance test runs the real shared UI through the native protocol relay.
A native iOS development build is still needed to check the OS keyboard, microphone permission and
App Store sharing drawer on a device. No store release is part of this change.

## Supervisor and other bots

Supervisor is the bot that comes with Concors: the one that reaches every workspace and lives
outside them. Other [bots](bots.md) use the same `concors_control` tool, limited to the workspaces
the person allowed, and live as chats in a home workspace. Supervisor keeps everything described
here; the bot list shows it first, with scope "all". When you @-mention a bot in Supervisor, the
daemon hands that bot your message itself, and Supervisor is told not to forward it again. Work
Supervisor sends to a bot counts toward that bot's loop limit.

## Runtime and boundaries

The daemon stores one internal chat container in `workspace.supervisor`, outside `projects`.
It uses the normal agent lifecycle, session binding, queues and provider adapters. Ordinary
workspace operations cannot move or delete that container. `/clear` starts a fresh Supervisor
conversation while preserving its special role. Clients negotiate `supervisor-v1`; older clients
receive neither the internal container nor Supervisor agents. Opening Supervisor advances the
workspace database format to v5 so an older daemon rejects it instead of converting the internal
conversation into an orphaned user workspace. Machines that have not opened Supervisor stay on v4.

**Only me stays private.** On a shared machine, `concors_control` never reaches a teammate's Only
me chat, for the owner's Supervisor and bots too: such a chat is missing from sessions, search,
status, layout and workspace lists, and reading, sending to, watching or waiting on it answers
"Agent session no longer exists". Overview briefs leave it out. The owner's own Only me chats stay
visible to the owner's tools ([Sharing](sharing.md)).

Only a selected Supervisor runtime receives the `concors-supervisor` MCP server. Its single
`concors_control` tool exposes a typed operation union: list workspaces/layout/sessions, search
saved message text, read bounded saved transcripts, create sessions, send/queue/steer, open chats,
change workspace layouts, remove queued instructions, explicitly interrupt turns, and read delivery
status, inspect capabilities/permissions, watch/unwatch saved sessions, and wait up to 25 seconds for
a lifecycle change. `scope` describes the caller (for Supervisor, every workspace), and
`request-access` is how a bot asks for more; Supervisor refuses it. Wait returns current pending actions and replies without prompting workers;
`on:change` can wait for an already reported approval to be resolved, and a chat deleted or
removed with its workspace during the wait is reported as unavailable. Harnesses without native MCP use the same authenticated loopback JSON endpoint through
their shell. Gateway credentials are never passed to this endpoint. It checks a random session
token, Host, Origin, input schema and request size. The scope is the existing daemon/machine access
boundary, not a new multi-user authorization system.

Read/search calls query local saved history without waking providers. Transcript text is labeled
untrusted context. Operations do not answer other agents' approvals, change their accounts or
permissions, execute terminal keystrokes, remove workspace folders, or change selection directly.
Creating a chat opens its named tab without taking focus by default (`open:false` keeps it saved only). Sending work is a separate operation. Workspace edits use the existing epoch
and version checks and preserve the user's selection when it still exists.

Prompt provenance is durable. The daemon chooses the IDs of everything it creates; a model's
`requestId` is optional and only names a change (send, start, workspace, open-session,
queue-remove, interrupt) so that retrying it returns the original result. Its receipt belongs to
the calling conversation and is kept for a week; different payloads cannot reuse an ID. Reads
always answer from current state. After restart, uncertain deliveries are marked
interrupted and uncertain mutations are not replayed. The user can inspect the target before
issuing a new instruction. A completion describes the target turn's lifecycle, not proof that the
requested code change was correct.

Claude, Codex and OpenCode already normalize native lifecycle events in their adapters. Supervisor
observes these events for queued/working/input-needed/completed/failed/interrupted updates, without
installing global CLI hooks or repeatedly asking models for progress. It posts durable approval and completion updates in the Supervisor timeline, including a bounded
excerpt of the final reply. Watches persist across reconnects and restarts. Each Supervisor
conversation follows at most 64 chats; at the limit, the settled chat idle longest stops being
followed. Only work still in flight keeps a followed chat from retirement, and conversations left
behind by `/clear` retire like any closed chat. Progress and results
stay in the conversation; there is no separate delegation panel. A running Supervisor can wait and
continue the requested multi-step workflow, while background notices do not schedule extra model
turns for summarization.

The native iOS host attaches the recipient IDs and registry revision covered by its sharing drawer.
Delegation, including queued delivery, checks those recipients; withdrawal revokes the daemon grant
and configuration changes require another review. Existing target turns retain their usual lifecycle.
Desktop, Android and web retain their existing permission behavior.

## Checks

- `pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`
- `pnpm exec playwright test e2e/supervisor.spec.ts`
- `pnpm exec playwright test --config apps/mobile/playwright.direct.config.mts supervisor.spec.ts`

Unit integration coverage includes saved-history reads, duplicate delivery, busy queues, native
approval states, withdrawal, restart recovery, and the authenticated HTTP/MCP contract.
