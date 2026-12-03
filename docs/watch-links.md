# Watch links

A chat's **watch link** lets people in the team read that one chat, live, from a link, without
being added to it one by one. It is off until the chat's owner or a workspace Admin turns it on in
the chat's Share dialog. Turning it off kills the link for good; turning it on again makes a new
one.

**Who can open one: signed-in members of the chat's team, nobody else.** A link is not a public
page. Someone outside the team, or signed out, gets nothing, not even the chat's name. (Opening
links to anyone with the address would need its own decision: abuse, indexing, a sign-in-free
viewer.)

## What people see

- **Share dialog, This chat**: a Watch link row under the people list, with its switch. Off, it
  says "Anyone at <team> can read along."; on, Copy link (the address in its tooltip), then
  "Copied". Off again: "Link turned off. Anyone watching with it loses the chat within a minute."
  When the control plane cannot be read: "Not available right now." with Try again. Not shown for
  an Only me chat. Only on machines that advertise `watch-links-v1`.
- **Opening the link**: the chat with its name, whose machine it is on, a Watch badge, the timeline
  updating live, and "You are watching through a link. Only people this chat is shared with can
  send messages." in place of the composer. No files, terminal, previews or changes. Where it opens
  is below.
- **States**: "Opening the chat…", "Connecting to Tong's machine…", "Tong's machine is offline",
  "This link is for another team" (403), "This watch link was turned off" (404, or the machine
  cutting the socket), "This chat is gone" (deleted or made Only me).

## Opening a link today: inside the app

The link's address is the web one (`https://concors.dev/watch/<id>` in production, from
`WATCH_LINK_BASE_URL` on the control plane), but there is no web page behind it yet. So teammates
open it in the Concors desktop app, which catches it wherever it shows one
(`apps/desktop/src/team/open-watch-link.ts`). Only links on `concors.dev`, `www.concors.dev` or the
app's own address are caught; the same shape on any other site opens in the browser as before.

- **In a direct message**: a watch link in a message is a link. Clicking it opens the chat in the
  panel beside the conversation, where a chat card's chat opens, read only. Close (or Escape)
  closes it.
- **In a chat's text**: a watch link an agent or Supervisor wrote opens the same way: beside the
  conversation when it is in one, else on a page of its own in the window, with Close back to
  where you were.
- **Search**: a watch link pasted into Search offers "Open watch link", which opens that page.
- **Share dialog**: the address copied is still the web one; the help text says teammates open it
  in the Concors app.

Each of these shows the same states as the web page would: "Opening the chat…", "Connecting to
Tong's machine…", "Tong's machine is offline", "This link is for another team", "This watch link
was turned off" and "This chat is gone". The app opens it with a link token, as the web page
does, unless the person already sees that chat: on one of their own machines, or shared with them
at Watch or more. Then it opens as a chat card of it would, with their own access: in the panel
beside the conversation, or on its machine, the way "Shared with you" opens it.

The phone app shows watch links in direct messages as ordinary links, which open the browser. It
would need `openWatchLink` among the calls the phone may make, and a second, read-only connection
beside the one machine it keeps, to open them in its chat view.

The web build still opens `/watch/<id>` (or `?watch=<id>`) on its own: signed in, the chat alone,
no sidebar. That is the page a hosted address would serve.

## Later: a web address

For the link to open in a browser too:

- host the web build so `https://concors.dev/watch/<id>` serves that page;
- keep `WATCH_LINK_BASE_URL=https://concors.dev` on the control plane, so links already sent keep
  working;
- sign in in the browser before the page opens the chat, as the app's web build already does;
- optionally, an "Open in the Concors app" button on that page, through a `concors://watch/<id>`
  deep link the desktop app registers.

## The control plane (concors-server)

Table `watch_links`:

| column            | notes                                                             |
| ----------------- | ----------------------------------------------------------------- |
| `id`              | random, 22+ url-safe characters (`[A-Za-z0-9_-]{16,64}`), primary |
| `organization_id` | the team the chat is shared in; viewers must be its members       |
| `machine_id`      | the chat's machine                                                |
| `project_id`      | workspace id                                                      |
| `session_id`      | chat id; at most one live link per chat (partial unique index)    |
| `created_by`      | user id                                                           |
| `created_at`      |                                                                   |
| `revoked_at`      | null while on                                                     |
| `expires_at`      | optional; null for no end                                         |

Routes (all need a signed-in session):

- `GET /api/v1/machines/:machineId/watch-links?sessionId=` → `{ links: WatchLink[] }`, the live
  link (zero or one). Who: the machine's owner, or an Admin of the chat's workspace (the same check
  as `GET …/shares`).
- `POST /api/v1/machines/:machineId/watch-links` `{ organizationId, projectId, sessionId }` →
  `201 { link }`, or the live one if there is one. Who: as above. `organizationId` must be a team
  (not a personal organization) that the creator belongs to.
- `DELETE /api/v1/machines/:machineId/watch-links/:id` → `204`. Sets `revoked_at`. Who: as above.
  The next heartbeat answer to that machine lists the id (below).
- `POST /api/v1/watch-links/:id/token` `{}` → `{ token, link: { id, projectId, sessionId,
ownerName }, machine: { id, name, icon, hostname, connection, status, organizationId } }`.
  `403` when the caller is not a member of `organization_id`; `404` when revoked, expired or
  unknown (the same answer for each, so ids cannot be probed). Rate limit per user.

`WatchLink` is `{ id, organizationId, machineId, projectId, sessionId, url, createdBy: { userId,
name } | null, createdAt, expiresAt }`; `url` is `${WATCH_LINK_BASE_URL}/watch/<id>`. Schemas:
`packages/api-client/src/team.ts`.

**The token** is a machine token like any other (same keys, same audience) with:

- `sub`: the viewer's user id, `name`: their name;
- `grants: [{ p: projectId, s: sessionId, r: "watch" }]`, exactly one, no `own`, no `f`;
- `link: <id>`;
- a short life: 5 minutes. The app mints a new one for every socket and renewal.

The machine refuses any `link` token that is not exactly that shape.

**Revocation reaches the machine** in the answer to its heartbeat: `{ revokedWatchLinks: [id, …] }`
listing links revoked in the last 20 minutes (longer than any token lives). The gateway then cuts
every socket opened with those links (close 4401 "Watch link turned off") and refuses those tokens
and renewals; the app's next mint gets 404. So a revoked link stops within one heartbeat (30
seconds), and at worst when its 5-minute token ends if the heartbeat is down.

## The machine

- The gateway reads `link` from the token (`managed/auth.ts`) and hands the session host an
  identity on channel `link` (`access/identity.ts`).
- `access/policy.ts` lets a `link` connection do only: `hello`, `workspace.subscribe`, theme, and
  reading its one chat (`read`, `list-messages`, `read-attachment`, `child-history`, `seen`). Every
  file, terminal, preview, change, provider and agent action is refused. `file.activity` sends it
  nothing; processes are owner only anyway; the preview proxy refuses link tokens, and so does the preview access check (`canOpenPreview` refuses every gateway channel); HTTP routes are
  the owner's.
- `managed/watch-links.ts` keeps revoked ids from heartbeats; `managed-relay.ts` cuts the sockets;
  `hosting/gateway.ts` refuses revoked tokens at the door.
- Daemons with this advertise `watch-links-v1`; the app shows the switch only for them.

## Tests

- `packages/daemon/src/access/policy.test.ts` ("watch links"): every request kind for a link.
- `packages/daemon/src/managed/watch-links.test.ts`, `managed/auth.test.ts`: revocations from
  heartbeats; link claims.
- `packages/daemon/src/hosting/gateway.managed.test.ts`: a link token reads its chat, cannot do
  anything else, and is cut as soon as a heartbeat says the link is off.
- `packages/api-client/src/team.test.ts`: the routes above.
- `e2e/watch-links.spec.ts` (control plane faked as above): Tong turns the link on; Simone opens it
  and watches the chat update live with no composer or sidebar; the machine refuses her files,
  terminal and messages; someone outside the team gets nothing; Tong turns it off and Simone's view
  is cut and stays dead after a reload.
  Inside the app: Tong turns a link on and posts it to Simone in a direct message; she clicks it
  and the chat opens beside the conversation, read only and live; pasted into Search it opens on a
  page of its own; once Tong turns it off, both show "This watch link was turned off".
- `apps/desktop/src/team/open-watch-link.test.ts`: finding watch links in text and in a paste, and
  where one opens.

Not yet: links that expire on a date in the UI (the field exists), a list of a team's live links,
and naming who is watching through a link (they join `present` like anyone else).
