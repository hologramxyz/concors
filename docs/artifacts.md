# Artifacts

The sidebar's **Artifacts** section (it was called Previews) keeps what agents and people made at
hand. It lists, in order:

1. **Pinned** items from every open workspace, newest first: files and previews.
2. **Recent**: the previews running now that nobody pinned, five at a time; **Show all** lists
   the rest.

A preview opens in the browser, as before; its row still renames and stops it. A pinned file opens
as a file tab of its workspace, as opening it from the Files tree does, bringing that workspace up
first. A pinned preview whose server has stopped stays listed, in a quieter colour with "Not
running" in its tooltip, until it runs again on the same port or is unpinned.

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
pinned in it and the previews its servers run. Choosing a tab, a file or another session leaves the
page; panes keep running underneath it.

Tabs still belong to the workspace, and splits work as before. Making tabs belong to each session
(its chat, terminals, previews and pull request in one row) is planned separately.
