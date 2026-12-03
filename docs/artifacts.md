# Artifacts

The sidebar's **Artifacts** section (it was called Previews) keeps what agents and people made at
hand. It lists, in order:

1. **Pinned** items from every open workspace, newest first: files and previews.
2. **Recent**: the previews this machine's chats started and run now, that nobody pinned, five
   at a time; **Show all** lists the rest. Only chats you can see count. A server no chat
   started (another app's, or one run by hand in a terminal) is not listed here; Resources still
   lists it. Each is named by its agent or a person, else after the chat that started it.

A preview opens in the browser, as before; its row still renames and stops it. A pinned file opens
as a file tab of its workspace, as opening it from the Files tree does, bringing that workspace up
first. A pinned preview whose server has stopped stays listed, in a quieter colour with "Not
running" in its tooltip, until it runs again on the same port or is unpinned.

## Which chat made it

The machine remembers which chat last wrote each file through its edit tools, and which chat
started each preview (every chat's processes carry `CONCORS_SESSION_ID`, which preview discovery
reads with `CONCORS_PREVIEW_NAME`). Files from before this, or made by hand, have no
chat and work as before; previews without a chat are left out of Recent (above).

- **In Artifacts**, a pinned file's or preview's tooltip says "From Write the plan". A file with a
  known chat opens beside that chat (the chat comes up, the file in a panel to its right, where
  Review changes and a sub-agent's details open); without one it opens as a file tab.
- **In the chat**, a small card above the composer lists what it made, newest first, up to four:
  its pages and tables (see [Pages](pages.md)), files of its that someone pinned, and the previews
  it started that still run. Each row is live: "Tong is editing", "You are editing" or "Updated 5m
  ago"; a preview says Running and leaves when it stops. A file row opens it beside the chat (again
  closes it); a preview opens in the browser. One panel sits beside a chat at a time, so opening a
  file there closes Review changes or a sub-agent's details, and the other way round.
- Teammates see only the files and chats they may see (`file.activity` is filtered per person); the
  machine's previews and processes stay the owner's.

The record is `artifact-origins.json` beside the workspace (path, chat, time; newest 1,000), sent in
`file.activity` (`packages/protocol/src/pages.ts`). Code: `agents/chat-artifacts.tsx`,
`agents/artifact-beside.ts`, `host/artifacts-sidebar.tsx`; daemon `files/origins.ts`,
`host/processes.ts`.

## Pinning

- A file pins from its toolbar (the pin button beside its path), for files in the workspace's own
  folder.
- A preview pins from its row in Artifacts. It is kept with the workspace its server runs in, or
  else the workspace open at the time.
- The same button unpins; pinned rows in Artifacts unpin from their row too.

Pins live in the daemon's workspace metadata, on the workspace (`pins` on a project, newest first,
at most 32), so every client of the machine lists the same ones and they survive restarts, closing
and reopening the workspace. They change through two workspace commands, versioned like other
project edits (see [workspace sync](workspace-sync.md)):

- `artifact.pin` with `{ id, kind: "file", path }` (a path inside the workspace folder) or
  `{ id, kind: "preview", port, name }`. Pinning a file or port that is already pinned changes
  nothing.
- `artifact.unpin` with the pin's `pinId`.

Daemons advertise them as `artifact-pins`. Against an older daemon the pin buttons are hidden and
Artifacts lists running previews only.

## The workspace page

The tab row starts with the workspace's name, then the session's own tab, so the header reads
"Workspace / Session" and names the session once. The name opens the workspace's page: what
belongs to the workspace rather than to one session in it. Today that is its Artifacts, the files
pinned in it and the previews its chats run. Choosing a tab, a file or another session leaves the
page; panes keep running underneath it.

Tabs still belong to the workspace, and splits work as before. Making tabs belong to each session
(its chat, terminals, previews and pull request in one row) is planned separately.
