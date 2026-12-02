# Pages and tables

A Markdown file (`.md`, `.markdown`) opens as a **page** and a `.csv` file as a **table**: the file
itself, rendered, that people edit in place and save back to the same file. Agents keep writing the
file as they always do; the page follows the disk while nobody is editing it. Anyone with Steer on
the file may edit pages (see [Sharing](sharing.md)); Watch reads them.

## What people see

- **A page** shows the rendered Markdown. Clicking it (not on a link) opens its source to edit, with
  Done to save and show the page again; Edit source does the same from the toolbar.
- **A table** shows the CSV as a table. A column's button sorts it (ascending, descending, off;
  numbers sort as numbers, empty cells last). Clicking a cell edits it; Enter or leaving the cell
  saves the file at once, Escape cancels. Only that line of the file changes; the rest is kept
  byte for byte. Edit source shows the CSV text.
- **Live.** While nobody here is editing, the page checks the disk every 1.5 seconds, and at once
  when the machine reports a new write, and shows the latest version.
- **One person edits at a time.** While someone edits, everyone else reads "Tong is editing this
  page. You can read it, and it updates as they save." Their source view is read only, Save is off
  and table cells do not open. The chat card says "Tong is editing" too.
- **Someone who may only read** sees "You can read this page. Ask Tong for Steer to edit it." and a
  View source button instead of Edit source.
- **An agent writes while you edit.** Agents never wait for a person: the file changes on disk.
  Your draft is kept and the page says "Write the plan changed this page while you were editing.
  Your version is kept.", naming the chat that wrote it, with Compare with disk, Use disk version
  and Keep my draft (the choice every file tab has).
- **Phone.** The phone's file view is the same component, so pages and tables read and edit there
  too; a table scrolls sideways.

## The machine's side

- **Claims.** File operation `editing` (`{ projectId, epoch, path, directory?, editing }`) takes or
  lets go of a page. The app takes it when someone starts editing (source open, a cell open, or a
  draft), renews it every 15 seconds and lets go when done. A claim lapses after 45 seconds without
  renewal and when its socket closes, so a closed laptop frees the page. One person holds a page;
  the same person may hold it from several windows. The owner counts as one person.
- **Saves are checked.** A `write` to a page someone else holds is refused with "Tong is editing
  this page. Your draft is kept; save it when they finish." The owner is refused too. Agents do not
  claim; their tools write the disk directly.
- **Who wrote what.** When a chat's edit tool changes a file, the machine records that chat as
  where the file came from (`artifact-origins.json` beside the workspace, newest 1,000). See
  [Artifacts](artifacts.md).
- **`file.activity`.** The machine sends `{ editing, origins }` after `workspace.subscribe` and on
  every change: who is editing which page, and which chat last wrote which file (newest 300). Each
  person gets only the pages and chats they may see; a watch link gets nothing.
- **Roles.** `editing` and `write` on a page need Steer on that file (`isPagePath` in
  `access/policy.ts`); any other file still needs Admin. Secrets are never pages anyone but the
  owner edits.
- Daemons with all of this advertise `file-pages-v1`. Against older ones the app still renders
  pages and tables and saves with the usual revision check, without claims or names.

Code: `packages/protocol/src/pages.ts`, `packages/daemon/src/files/editing.ts` and `origins.ts`,
`ws/protocol-endpoint.ts`; the app's `files/page-view.tsx`, `files/csv.ts`,
`files/page-activity.ts` and `files/file-tab.tsx`.

## Tests

- `packages/daemon/src/files/editing.test.ts`, `origins.test.ts`: claims, lapses, records.
- `packages/daemon/src/access/team.test.ts`: one person edits at a time over real sockets, Watch
  neither claims nor saves, `file.activity` is filtered per person.
- `packages/daemon/src/access/policy.test.ts`: `editing` on a page and on code, `file.activity`.
- `apps/desktop/src/files/csv.test.ts`, `document.test.ts` (following the disk).
- `e2e/team-pages.spec.ts`: an agent writes a page and a table; Tong edits while Simone (Steer)
  reads along and sees the agent's update; Simone sorts and edits the table; Dashk (Watch) only
  reads, and the machine refuses his claim and save.
