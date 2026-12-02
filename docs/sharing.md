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

| Can                                                            | Watch | Steer | Admin | Owner |
| -------------------------------------------------------------- | ----- | ----- | ----- | ----- |
| See the workspace, its chats, live progress, changed files     | yes   | yes   | yes   | yes   |
| Read files, except secrets (`.env`, keys, credentials)         | yes   | yes   | yes   | yes   |
| Send, queue, steer, stop; approve or decline; answer questions |       | yes   | yes   | yes   |
| Start chats, make and arrange their own tabs, pin artifacts    |       | yes   | yes   | yes   |
| Edit pages (Markdown and CSV files)                            |       | yes   | yes   | yes   |
| Terminal, every file and secrets, any file edit                |       |       | yes   | yes   |
| Change a chat's permission mode, rewind files, delete, import  |       |       | yes   | yes   |
| Commit, open or merge pull requests (owner's Git and GitHub)   |       |       | yes   | yes   |
| Rename or close the workspace; share inside it                 |       |       | yes   | yes   |
| Add workspaces, providers, MCP, schedules, webhooks, bots      |       |       |       | yes   |
| Supervisor, machine processes, terminal profiles               |       |       |       | yes   |

- A **session** grant gives its role on that chat only; a **file** grant opens that one file (exact
  path from the workspace folder).
- **Bots** can be watched in a shared workspace but only the owner messages them: a bot reaches
  across workspaces the teammate may not see. In a direct message, though, anyone in the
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
- **Selection and seen marks** are per person for teammates (in memory; a daemon restart clears a
  teammate's seen marks). The owner's devices share theirs as before.

## Only me

A chat's creator can mark it Only me (agent operation `privacy`, from the Share dialog). It is then
hidden from everyone else, the machine's owner included, even inside a shared workspace: lists,
states, items, and any tab that shows it. Only its creator can change it. The owner can still reach
the machine's disk and terminal, so Only me is privacy between teammates, not secrecy from the
machine's owner.

## Authors and approvals

- Every prompt, queued message, steer and answer records who made it (`by`). Messages from others
  show their name; answered approvals read "Allowed once by Simone" or "Declined by you".
- Chats record who started them (`createdBy`).
- An approval names who can answer it ("Needs approval from Tong or Dashk"): the owner and everyone
  with Steer on the chat that this machine has seen connect (`access.state.members`).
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
- Only Claude Code and Codex can run on a person's own login. The signed-in check reads the CLI's
  credentials file, which is where Linux machines keep it.

## In the app

- **Share** in the workspace header: this chat or the whole workspace. Invite by email with a role
  (each says what it allows), or everyone in the team; change or remove access; see "<name> will
  see" with what is and is not shared before inviting. Someone not yet in the team is invited, and
  their share waits until they join. A chat's creator finds Only me there.
- The header shows who else is on the workspace, with a dot for who is here now.
- Someone who can only watch reads the chat with a note in place of the composer, and cannot answer
  approvals.
- Machines shared with you are in the machine menu; team invitations wait in Settings, Account.

## Direct messages

Conversations between people of a team live on the control plane, not on a machine, and only
their members can read them. A session card in one shows each reader only what their grants on the
chat's machine allow (the chat or its workspace, at any role, and never someone else's Only me);
anyone else sees "Private chat". When a bot is tagged there, its machine gets the tagger's identity
from a machine token minted for them and answers within it, on a session host connection marked
`channel: "dm"` that may do nothing else. See [Direct messages](direct-messages.md).

## Tests

- `packages/daemon/src/access/policy.test.ts`: every request kind against Watch, Steer, Admin, the
  owner and an outsider (and fails when a new kind is left unclassified), snapshot filtering, Only
  me, desks, file grants.
- `packages/daemon/src/access/team.test.ts`: three people on one daemon over real sockets: what each
  sees, Watch refusals, per-person login, first-answer approvals, Only me, per-person selection.
- `packages/daemon/src/hosting/gateway.managed.test.ts`: identity from the token only, owner and
  pre-sharing tokens, conflicting claims, HTTP for teammates, reconnect on changed grants.
- `e2e/sharing.spec.ts`: Tong, Dashk (Watch) and Simone (Steer) in three browsers on one daemon.
