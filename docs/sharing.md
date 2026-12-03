# Sharing a machine

Everything on a machine starts private to its owner. The owner (or a workspace Admin) can share a
workspace, one chat, or one file with a teammate or with everyone in a team, as **Watch**, **Steer**
or **Admin**. The control plane records who may do what; the machine enforces it on every request.
Each person's agents run on their own Claude or ChatGPT login, never someone else's.

The design works whether a team shares one machine or each person connects their own: identity and
grants belong to a person and a machine, not to a team box.

## Who is who

```text
app ── POST /machines/:id/token ──▶ control plane      token: sub, name, own:true | grants:[…]
app ── wss://<machine>/ws + token ─▶ managed gateway   verifies the token offline (JWKS)
gateway ── ws://127.0.0.1 + host credential + x-concors-identity ─▶ session host (daemon)
```

- **The token decides.** `own: true` is the owner; `grants: [{ p, s?, f?, r }]` is someone the
  machine was shared with (workspace id, session id or file path, role). A token with neither
  predates sharing, when only owners could mint one, so it is the owner's. Anything else is refused.
- **The gateway hands it over.** It opens the session host's socket with the host's private
  credential and the identity in `x-concors-identity`. The host reads that header only when its
  credential is required, the loopback gateway strips the header from anything a local client sends,
  and the managed gateway never forwards client headers. An unreadable identity closes the socket.
  A connection without one is the owner (the app on this computer).
- **Plain HTTP routes** (`/activity`) are the owner's; teammates use the socket only.
- **Revocation is bounded by expiry.** Grants are fixed for a token's 15 minutes. A renewal on the
  live socket with different grants closes it (4401) so the client reconnects with its new access.

Code: `packages/daemon/src/access/` (identity, policy, people, desks, denial),
`hosting/gateway.ts`, `hosting/managed-relay.ts`, `ws/protocol-endpoint.ts`. Control plane:
concors-server `modules/shares` and `modules/organizations`.

## What each role allows

The daemon checks every request kind against the sender's grants (`access/policy.ts`, deny by
default) and filters everything it sends. A chat or workspace that is not shared answers as if it did
not exist.

| Can                                                                   | Watch | Steer | Admin | Owner |
| --------------------------------------------------------------------- | ----- | ----- | ----- | ----- |
| See the workspace, its chats, live progress, changed files            | yes   | yes   | yes   | yes   |
| Read files, except secrets (`.env` files, keys, credentials, `.git/`) | yes   | yes   | yes   | yes   |
| Send, queue, steer, stop; answer questions; approve ordinary steps    |       | yes   | yes   | yes   |
| Approve commands and secret files (see below)                         |       |       | yes   | yes   |
| Start chats, make and arrange their own tabs, pin artifacts           |       | yes   | yes   | yes   |
| Edit pages (Markdown and CSV files)                                   |       | yes   | yes   | yes   |
| Terminal, every file and secrets, any file edit                       |       |       | yes   | yes   |
| Change a chat's permission mode, rewind files, delete, import         |       |       | yes   | yes   |
| Commit, open or merge pull requests (owner's Git and GitHub)          |       |       | yes   | yes   |
| Rename or close the workspace; share inside it                        |       |       | yes   | yes   |
| Open previews (dev servers) running in what is shared                 | yes   | yes   | yes   | yes   |
| Add workspaces, providers, MCP, schedules, webhooks, bots             |       |       |       | yes   |
| Supervisor, machine processes, terminal profiles                      |       |       |       | yes   |

- A **session** grant gives its role on that chat only; a **file** grant opens that one file (exact
  path from the workspace folder).
- **Bots** are the owner's, chats included: a bot runs on the owner's login and reaches across
  workspaces the teammate may not see, so a bot's chat is not shared even inside a shared
  workspace, and a tab holding one is left out. In a direct message, though, anyone in the
  conversation can tag a bot its owner added; that answer reaches only what the person who tagged
  may open here (the bot's scope and their grants together), and its owner can turn tagging off
  for everyone else ([Direct messages](direct-messages.md)).
- **Schedules, webhooks and bots stay the owner's** for now: they run on the owner's AI login. They
  can open to Admins once a schedule runs on the login of whoever set it up.
- **Tabs.** The owner arranges the workspace as before. A teammate makes tabs of their own
  (`desks.json` beside the workspace) and can only move, split, close or start chats in those, so
  nobody rearranges someone else's. Teammates still see the owner's tabs they have access to. Fully
  personal desks, where each person starts from no tabs and the same chat can sit in several
  people's panes, need the workspace store to allow one chat in more than one pane (closing a pane
  stops a chat no pane shows, and a pane records the chat's names); that is the next step.
- **Previews** (a dev server's page on `<port>.<machine host>`, through the managed gateway) open to
  a teammate only when the server runs in a folder shared with them at Watch or higher: inside a
  shared workspace's folder, or inside the folder of a chat shared with them on its own. The gateway
  asks the session host before serving each one (`/internal/preview-access`, `canOpenPreview` in
  `access/policy.ts`, by the listening process's folder); anything else, a guessed port included,
  gets "This preview is not shared with you". A chat that runs at its workspace's root brings that
  workspace's previews with it, so the Share dialog says "Previews running in this chat's folder".
  The owner opens every preview as before. A yes is remembered for 5 seconds, so a revoked share
  stops previews within seconds.
- **Selection and seen marks** are per person for teammates (in memory; a daemon restart clears a
  teammate's seen marks). The owner's devices share theirs as before.

## Only me

A chat's creator can mark it Only me (agent operation `privacy`, from the Share dialog). It is then
hidden from everyone else, the machine's owner included, even inside a shared workspace: lists,
states, items, and any tab that shows it. Only its creator can change it. The owner can still reach
the machine's disk and terminal, so Only me is privacy between teammates, not secrecy from the
machine's owner.

The machine's own tools keep it too. The owner's Supervisor (`concors_control`: sessions, search,
read, send, watch, wait, status, layout, workspaces), overview briefs, and bots never see a
teammate's Only me chat, and a bot is never woken by a mention in one, nor by a teammate's words
anywhere (only its owner's). The owner's own Only me chats stay visible to the owner's tools. The
gateway that keeps session cards live listens on its own `cards` channel, which may only subscribe;
it reports an Only me chat's card as private from the start, so the control plane shows it only to
its creator. A teammate's Only me chat that finishes or needs input pushes to that teammate's
phone alone, and the owner's own Only me chats to the owner alone
([mobile backend](mobile-backend.md)).

## Authors and approvals

- Every prompt, queued message, steer and answer records who made it (`by`). Messages from others
  show their name; answered approvals read "Allowed once by Simone" or "Declined by you".
- Chats record who started them (`createdBy`).
- An approval names who can answer it ("Needs approval from Tong or Dashk"): the owner and everyone
  with Steer on the chat (Admin, for a command or a secret file) that this machine has seen
  connect (`access.state.members`).
- **Commands and secret files need an Admin to approve.** Steer answers questions and approves
  ordinary steps (plans, file changes, MCP tools), but only an Admin or the owner may allow
  running a shell command (Claude Code's Bash, every Codex command approval, OpenCode's and Pi's
  bash, an ACP agent's execute) or reading or changing a secret file (any path `isSecretPath`
  matches, in the tool's path or the command's words). The daemon marks such a request when it
  arrives (`adminOnly` on the pending request, `agents/admin-approvals.ts`) and refuses an answer
  to it from anyone below Admin ("Only an Admin can allow commands in this chat."). A Steer
  teammate sees "Waiting on an Admin to allow this command." in place of the buttons, the approval
  names only Admins and the owner, and Overview keeps the card out of their Needs you, under
  Working with whom it waits on.
- **A turn from someone below Admin asks before it reaches a secret.** When a teammate below Admin
  sends (or queues, or steers), the turn runs so that a secret file is not read without asking:
  - Claude Code asks first, through a `PreToolUse` hook, for any tool whose path is a secret and
    any Bash command that names one, in every permission mode (`claude.ts`, `secretGuard`). The
    request is then a secret-file approval.
  - Codex runs the turn in a permission profile like the chat's sandbox, with secret files hidden
    from its commands (`codex/teammate-permissions.ts`): globs for secrets under the workspace's
    folders, the home folder's keys and sign-ins, and this machine's per-person AI logins. A
    command that needs one fails in the sandbox and asks to run outside it, a command approval.
    Two limits: `.env.example` is hidden with the other `.env.*` files, and `.git/` is not hidden
    (every git command reads it). It relies on Codex's own sandbox (bubblewrap on Linux, Seatbelt
    on macOS) and on a Codex that knows permission profiles; an older one, or Windows for now,
    runs the chat's usual sandbox.
  - OpenCode, Pi and ACP agents run only on the owner's login, so a teammate never sends a turn to
    one; their command and secret-file approvals still need an Admin.
  - What neither covers: a command Claude Code or the project's settings allow without asking
    that reaches a secret without naming it, and an Admin's or the owner's turns, which are
    unchanged.
- **First answer wins.** Settling an approval checks and resolves it without a pause, so a second
  answer gets "Already allowed by Simone."

## Each person's own AI login

A teammate's prompt runs the chat's CLI on their own credential home on this machine:
`<data>/accounts/<engine>/person-<hash of user id>` as `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, with the
owner's environment credentials (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, …) removed. Claude homes link
the machine's shared history like any account's, so the chat continues whoever sends to it.

- Switching person closes the idle CLI; a busy chat answers "This chat is working on Tong's AI
  login. Send when it finishes." Steering a running turn needs the same login.
- Someone who has not connected an account here is asked to ("Connect your ChatGPT account on this
  machine…") and never falls back to another login. The chat's account prompt and Settings sign-in
  address their own home.
- Only Claude Code and Codex can run on a person's own login. The signed-in check looks only in
  that person's home (`agents/providers/signed-in.ts`): Codex's `auth.json`; Claude's
  `.credentials.json`, or on macOS its login keychain item, which Claude Code names
  `Claude Code-credentials-<first 8 hex of sha256(CLAUDE_CONFIG_DIR)>`, so each home has its own.
  It looks the item up without reading the secret, so macOS shows no prompt.

## In the app

- **Two levels, each with its own Share** (below). "Add people by email" with a role (the role
  menu says what each allows), then **People with access** (the owner, then each person with
  their role, "through <workspace>" for a chat reached from its workspace) and **General access**
  (everyone in the team). Under a hairline, one row each with a switch: the chat's watch link, and
  for its creator Only me ("Hide it from everyone else."). An Only me chat's dialog shows only the
  invite row, "Only you can see this chat. Turn off Only me to share it." and the switch. Someone
  not yet in the team is invited, and their share waits until they join.
- The workspace header shows who else has the whole workspace, with a dot for who is here now.
  Clicking someone opens their **member panel** (below). Someone with one chat shows on that
  chat's pane instead.
- A chat's Share dialog also has its **watch link**: a read-only link to that chat for anyone in
  the team ([Watch links](watch-links.md)).
- A chat started from a channel is shared **with the channel** at the role picked there: every
  member holds it, whoever joins later gets it and whoever leaves loses it
  ([Channels](channels.md#start-a-chat)).
- Someone who can only watch reads the chat with a note in place of the composer, and cannot answer
  approvals.
- Someone the machine is shared with sees no Supervisor, Schedules or Webhooks rows, no Resources,
  no New bot, no "+" or "New workspace" or "Open folder…" (the machine refuses `project.add` and
  `project.request` from them anyway), and none of them in search; a page of theirs left open turns into the workspaces
  (`isMachineOwner` and `viewFor` in `team/access.ts`, on desktop and phone).
- Machines shared with you are in the machine menu and under Shared with you (below); team
  invitations wait in Settings, Account.

## Two levels

Sharing happens at two levels, and the app keeps them apart so a desk of several chats never looks
shared as one:

- **The workspace**: everyone added sees every chat in it (except Only me ones), its files and its
  previews. Its Share is **Share <workspace>** at the right of the workspace header and in the
  workspace's sidebar menu ("…").
- **One chat**: its pane header shows that chat's own access next to its name: the faces of who
  can see it (its own shares and its workspace's, the higher role kept), or **Only me** with a
  lock. The tooltip says each one's role and where it comes from ("Simone can steer this chat",
  "Dashk can watch all of Concors site", "Tong owns this machine"). Whoever may share opens the
  chat's Share dialog from there or from the pane's menu (**Share chat**); a chat nobody else can
  see shows a plain Share button instead of faces. Two chats side by side each show their own.
  Bots, Supervisor and a teammate's chat on another machine show none: they are never shared
  from here.

Where the faces come from: someone who may share reads the control plane's list of the machine's
shares (`team/machine-shares.ts`, once for every pane, again after any change in a Share dialog and
every minute); anyone else reads the people the machine reported (`access.state` members, the
machine's owner first). It only shows what the device was already told, and decides nothing: the
machine still checks every request (`access/policy.ts`), and a tab still shows only when every pane
in it is visible to that person. On the phone, the chat in view shows the same faces in its tab,
from what the machine reported (the app's relay passes `access.state` on to the phone's screens).
Code: `team/chat-access.ts` (tested in `chat-access.test.ts`),
`team/chat-access-badge.tsx`; e2e in `e2e/share-split.spec.ts`.

## Member panel

Clicking a teammate's avatar in a shared workspace's header, or in a direct message's header, opens
their panel: their name, whether they are here now, their role here ("Steer on Concors site",
"Watch on 2 chats", "Owns this machine"), then their **Running** chats and up to six **Recent**
ones, each with its status, how many files it changed and how long ago. Choosing one opens it as
your role allows: Steer gets the composer, Watch the note, and a chat on their own machine opens
beside yours as under Shared with you. A row you may only watch says Watch.

- **It never shows more than you may see.** The panel only sorts the chats the machines already
  sent you, and they send only what your grants allow, so a chat that is not shared with you (Only
  me, a workspace you are not in, Supervisor, bots) cannot appear. The machine is what enforces it.
- In a direct message, the panel lists the person's chats on the machine in view, and on their own
  machine when they share it with you (through the connection Shared with you keeps).
- The machine's owner also has the chats from before chats recorded who started them.

Code: `team/member-panel.tsx`, `team/member-chats.ts` (tested in `member-chats.test.ts`); e2e in
`e2e/team-pages.spec.ts`.

## Shared with you, and a teammate's chat on your desk

The pilot: each person has their own always-on machine, connected through Concors. Teammates share
chats or workspaces from theirs, and each person keeps working on their own desk.

- **Shared with you** in the sidebar (`team/shared-with-you.tsx`) lists, from `GET /shares`, every
  machine someone shared with you, except the one in view. The names come from the machine itself:
  the app keeps one connection per shared machine (the same pool as the machine in view, with your
  own machine token), and that machine sends only what your grants allow. Each workspace shows the
  owner's initial; under it, the chats open in its tabs plus any chat shared on its own (never
  Supervisor or bots). Nothing is shown until something is shared, so someone working alone sees no
  change.
- **Names kept with shares.** Each share stores the workspace's name, and a chat share the chat's
  (sent by the Share dialog, `workspaceName`/`sessionName` on `POST /machines/:id/shares`).
  `GET /shares` returns them as `names`. When a shared workspace or chat is renamed, the machine
  reports the new name (`POST /agent/shares/names`, from the gateway, which learns what is shared
  from the direct messages inbox; an Only me chat's name is never reported). So while a machine is
  off or still connecting, Shared with you lists its workspaces and chats by those names, with
  "Offline" on the workspace; a chat still opens as a pane that says the machine is off. Shares made
  before names were kept fall back to "Dashk's machine" and "Offline" until renamed or shared again.
- **A chat opens as a pane** beside the one in view (`pane.split`), or in a tab of its own when no
  tab is open (`tab.create`), on your own machine's desk. The pane only points at the chat
  (`remote` on a chat pane: machine, workspace, chat, whose it is, its name; daemon capability
  `remote-chat-panes`), so it survives reloads and syncs like any pane. Opening the same chat again
  focuses its pane. The pane reaches the teammate's machine itself (`team/remote-chat.tsx`), and
  inside it the chat, its status and its composer are that machine's: Watch shows "You can watch
  this chat…" instead of a composer, Steer sends (on your own AI login there), Admin sees more. The
  header says whose machine it is and your role.
- **When it cannot be shown**, the pane says so instead: "Connecting to Dashk's machine…",
  "Dashk's machine is offline" with Try again (it also keeps retrying, and reconnects by itself
  after a network drop), "Dashk stopped sharing this chat" when the shares list or the token says
  so, and "… is no longer shared with you" when the machine answers without it.
- **A workspace** row opens the teammate's machine itself on that workspace, as the machine menu
  does. So does a chat when the machine in view is not yours (a teammate's desk is not yours to
  change) or no workspace is open.
- **Enforced by the machines, not the app.** The teammate's machine checks every request against
  your token's grants as before. Your own machine keeps remote panes to its owner: teammates
  neither see them (their tab is left out) nor add one (`tab.create`/`pane.split` with `remote` is
  owner only), and it never starts or attaches a session of its own in one.
- **Phone.** The phone reaches one machine at a time, so its Shared with you lists the machines
  shared with you, each with the chats shared there on their own (by their kept names, without
  connecting). Tapping a chat opens that machine on it; opening a machine shows what was shared
  there, full screen, in the usual sidebar
  (the managed connection finds a shared machine's address in your shares). A remote pane from your
  desk shows "This chat is on Dashk's machine" with a button that opens it there. The demo shows a
  shared machine with `?demo-shared`.

Limits, for now:

- Each shared machine holds one socket while the sidebar is open; fine for a small team.
- Revocation shows within a minute (the shares list is refreshed every minute) or at the next
  token renewal, whichever is first, as with any grant change.
- Notifications, search and Overview cover the machine in view only, not remote panes.
- File links in a remote chat do not open files (the files belong to the other machine).
- A pane's remembered name of the chat is from when it was opened; the live name shows while the
  machine is reachable.

## Direct messages

Conversations between people of a team live on the control plane, not on a machine, and only
their members can read them. A session card in one shows each reader only what their grants on the
chat's machine allow (the chat or its workspace, at any role, and never someone else's Only me);
anyone else sees "Private chat". When a bot is tagged there, its machine gets the tagger's identity
from a machine token minted for them and answers within it, on a session host connection marked
`channel: "dm"` that may do nothing else. See [Direct messages](direct-messages.md).

## Tests

Pages, artifacts from chats, member panels and watch links have their own tests too: see
[Pages](pages.md), [Artifacts](artifacts.md) and [Watch links](watch-links.md).

- `packages/daemon/src/access/policy.test.ts`: every request kind against Watch, Steer, Admin, the
  owner and an outsider (and fails when a new kind is left unclassified), snapshot filtering, Only
  me, desks, file grants, and answers to command and secret-file approvals.
- `packages/daemon/src/agents/admin-approvals.test.ts`: which requests need an Admin, per harness;
  `codex/teammate-permissions.test.ts`: the hidden files follow `isSecretPath`;
  `access/team.test.ts` and `providers/adapters.test.ts`: a turn from someone below Admin asks
  before a secret.
- `packages/daemon/src/access/team.test.ts`: three people on one daemon over real sockets: what each
  sees, Watch refusals, per-person login, first-answer approvals, Only me, per-person selection.
- `packages/daemon/src/hosting/gateway.managed.test.ts`: identity from the token only, owner and
  pre-sharing tokens, conflicting claims, HTTP for teammates, reconnect on changed grants, previews
  open only in what was shared (shared, not shared, revoked, a guessed port; page and live reload).
- `packages/daemon/src/supervisor/manager.test.ts` and `bots/manager.test.ts`: the owner's
  Supervisor, briefs and bots never reach a teammate's Only me chat, and keep the owner's own.
- `e2e/sharing.spec.ts`: Tong, Dashk (Watch) and Simone (Steer) in three browsers on one daemon;
  Dashk sees no Supervisor, Schedules, Webhooks or "+".
- `e2e/shared-panes.spec.ts`: two machines. Dashk shares a Steer and a Watch chat with Tong, who
  opens both as panes beside his own chat, sends in one, is refused in the other, reloads, sees
  Dashk's machine go offline (Shared with you keeps the names) and come back, and then sees Dashk
  stop sharing. A narrow pane keeps the initial and the role, with the machine in the tooltip.
- `e2e/share-split.spec.ts`: the two levels. Tong's desk has two chats side by side, one shared
  with Simone (Steer) and Dashk (Watch), one Only me, and each pane header says so; Share in the
  workspace header and the workspace's menu shares the workspace; Dashk, with Watch on one chat,
  sees that chat's header (Tong and Simone), no Share, and nothing of the Only me chat.
- `team/chat-access.test.ts`: who a pane header lists, from shares or from what the machine
  reported, roles kept from the higher grant, Only me, and no sharing for bots or Supervisor.
- `apps/mobile/e2e/shared.spec.ts`: the phone's Shared with you, and none when nothing is shared.
- `team/shared.test.ts` (kept names), `managed/direct-messages.test.ts` (reporting renames),
  `access/policy.test.ts` (remote panes, previews, the `cards` channel), `agents/sessions.test.ts` (no
  session in a remote pane), `client-core/managed-host.test.ts` (reaching a shared machine).
