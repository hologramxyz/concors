# Project files

The Files button beside project tabs opens a right-hand directory tree on the connected machine.
Opening a file adds a client-local file tab beside the existing agent and terminal tabs. The browser is a full-window-height second sidebar outside the inset workspace surface. Its
left edge supports pointer dragging, arrow-key resizing, Home/End limits, and double-click reset.
Width is remembered on this client. Opening/closing moves the workspace and Files toggle together;
reduced motion disables the transition. Narrow screens use a full-height overlay with room for the
toggle beside it. A separate toolbar below the Files heading provides new file, new folder,
hidden-file visibility, and refresh actions on the left, and on the right one that returns to the open
file and one that closes every folder, with the same icon size as the sidebar toggles.
Dotfiles are hidden by default; the visibility preference is remembered on this client. Folders
load on expansion. Expanded folders stay open when the sidebar closes and reopens or refreshes. The drawer omits the absolute project path footer.

Directory listings are cached in memory for the current connection (up to 64 recently used folders),
isolated by machine, workspace epoch, project, and project root. Reopening a folder within 30 seconds
reuses its listing; older cached rows remain visible while a new request runs. Collapsing a folder
during loading does not discard or duplicate its request. First loads leave the listing quiet instead
of flashing a loading message, with `aria-busy` exposing pending requests to assistive technology.
Refresh, file/folder creation, and reconnect invalidate listings, including collapsed folders; errors
still show Retry without hiding the last successful rows. Listings are not persisted to disk, and
there is no directory watcher. While the panel is open it asks git every ten seconds, and on window
focus, what changed; files coming or going there reload the listings. Use Refresh for anything else.

## Finding and moving around

- **Find a file** searches the whole project by name or path, from the machine (`search`). Letters may
  be skipped. The first letter walks the project and the next ones reuse that list for ten seconds;
  nothing is indexed on disk. Control+Shift+F, or Command+P (Ctrl+P outside terminals), opens the panel
  in the field with the files opened this session. Hidden files are counted but not listed.
- The tree is one stop for Tab and follows the tree keyboard pattern: arrows, Home/End, typing a name,
  Enter to open, Space to show a file and stay, F2 to rename, Shift+arrows to select more.
- Open folders stay pinned above their files while scrolling (five at most, not on phones). Clicking
  a pinned one scrolls back to it. A folder holding only a folder shares its row.
- **Go into folder** shows only that folder, with the way back above it. Search and new files stay
  inside. This, the open folders and the scroll position are kept for the session, per project folder.
- The tree opens to the file that is open, also when a chat link opened it.
- **Changed** lists what `git status` reports, latest first. The tree marks the same files, and closed
  folders count theirs. Without git neither is shown.

Rows read what they stand for from data attributes; the tree handles clicks, keys and drags once.
Selection lives in `TreeStore`, outside React, so moving the cursor redraws two rows, not the folder.

## Creating, renaming, moving and deleting

The file tree and open-file tabs share colored file-type icons on desktop and mobile. Icons match
extensions and familiar filenames such as `Dockerfile`, `package.json`, and `.gitignore`, with a
neutral fallback for unknown types. They are bundled with the client and adjusted for light and dark
themes; file labels remain the accessible names. Folders and symbolic links keep distinct icons.

A new entry is named in the tree, in the selected folder; a leading slash starts from the project. Folders
typed on the way are created with it. A new file opens in an editor tab; a new folder expands in the tree. The daemon advertises
`project-file-create` separately, so older machines keep browsing/editing and disable creation.
Creation uses exclusive file opens or directory creation, rejects linked/outside
parents, and never replaces existing entries. Duplicate names keep the field open with an error.

Right-click, or the "…" on a row, offers the rest. `project-file-manage` covers rename, move, copy,
delete and copying in files dropped from the computer (50 MB each); older machines do not offer them.
None of these replaces a file, follows a link, leaves the project or touches `.git`; dropping a file
over another asks first. An open tab and its unsaved draft follow a renamed or moved file. Deleting
moves to a `trash` folder in the daemon's data folder, kept for seven days, which is what Undo
restores from; a folder, several files, or a file with unsaved changes asks first. A row's path can
be added to the message being written, from its menu or by dragging it there.

## Viewing and editing

Text files open in a themed CodeMirror editor with syntax highlighting, line numbers, search,
word wrap, and optional Vim bindings. Save explicitly with the toolbar, Command/Ctrl+S, or Vim
`:w`. The editor module preloads when approaching or opening the Files button. If a slow
connection delays that module, the file's source is already visible while editing initializes.
Markdown opens as a rendered preview with an Edit source toggle. Raw HTML does not execute;
images are omitted, matching the existing safe chat renderer.

Excel and OpenDocument spreadsheets open in a read-only grid with a switcher for workbooks
with several sheets. CSV and TSV open in the same grid and can still be edited as source.
The grid shows up to 250 rows and 64 columns per sheet. Word (`.docx`) previews show text
without images or formatting. PDFs and common images open inline, and SVGs can still be
edited as source. Audio and video use the device's player, so codec support varies by
platform. Unrecognized binary files show their size and the first 256 bytes in hex.

Agent Markdown file links and file paths in tool results open the same file tabs. Project-relative
paths, absolute paths inside the project, local `file://` URLs, and `:line` / `#Lline` suffixes are
supported. Markdown links resolve relative to the document. External web links stay external.

Draft text belongs to the file document, not the mounted editor. Switching tabs, projects, or
machines does not throw it away. File tabs are scoped to the machine, workspace epoch, and project;
opening the same path selects its existing tab. Closing a dirty tab or signing out asks before
discarding changes. Browser reload/close uses the browser's unsaved-changes warning.

## Saving on the machine

`file.request` / `file.result` use the existing subscribed daemon connection. The daemon advertises
`project-files`; older daemons leave the Files button disabled. The service resolves paths from the
registered project directory, checks the workspace epoch, and rejects traversal, symbolic links,
special files, non-UTF-8 data, binary data, and files larger than 1 MiB. Listings stop at 2,000 entries
and say when truncated. There is no additional HTTP filesystem endpoint.

Reads return a SHA-256 revision. Saves compare that revision, serialize Concors writes per path,
write and sync a sibling temporary file, preserve ordinary permission bits, recheck the revision,
and rename into place. An agent or another client's intervening edit produces a conflict instead
of silently replacing their work. The client retains its draft and offers the latest disk text to
review, reload, or explicitly replace. Typing during a save or reload does not disappear when the
response arrives. Repeated identical saves can acknowledge an earlier save whose response was lost.

The active file checks disk on focus and every five seconds. Checks flag changes without replacing
the text being read or edited. This is optimistic conflict detection: unrelated processes do not
participate in the write queue, and the filesystem does not provide a cross-process compare-and-swap
between the final revision check and rename. Project path checks are not an OS security boundary
against another process deliberately changing directories during an operation.

## Deliberate limits

- File tabs and unsaved drafts live in this client session; they are not synchronized or restored
  after an app restart. Save before leaving. Undo/cursor history resets when an editor remounts.
- The editor supports text files. It has no language server or search inside files.
- A search stops after 200,000 entries or four seconds and says so. Folders cannot be downloaded.
- Vim uses CodeMirror keybindings, not an embedded Neovim process.
- Mobile shares this tree, document model, editor and file protocol. Its Files button opens a
  full-page view with a local open-file strip instead of the desktop resizable sidebar. Mobile
  uses in-app discard dialogs and defaults to word wrap; no filesystem access is added to the
  embedded renderer. See the [mobile walkthrough](../apps/mobile/README.md#browse-and-edit-the-projects-real-files).
- Native Tauri close-dialog behavior still needs a packaged-app check; browser behavior is covered.

## References and validation

The file panel uses CodeMirror/Vim, a Markdown preview toggle, and explicit
version-aware saves through the existing tabs and daemon transport. Source
provenance is recorded in [third-party notices](../third-party/source-notices.md).

Unit coverage exercises traversal and symlinks, read limits, UTF-8/BOM/CRLF, executable permissions,
concurrent saves and creation, safe parent paths, duplicate names, agent edits, lost acknowledgements,
draft retention, and link resolution.
`e2e/files.spec.ts` exercises real daemon file reads/writes, Markdown and agent links, switching file
tabs, discard protection, conflict review, Vim `:w`, full-height sidebar resizing, remembered width,
reduced motion, text and icon sizes, file/folder creation, hidden-file visibility, refresh preserving
expanded folders, cached folder reopening, a delayed editor download, and a narrow viewport.
`e2e/files-panel.spec.ts` covers finding, the keyboard, pinned folders, going into one, creating,
renaming with a draft, the menu, undo, moving, drops from the computer, adding to a chat and changes.
`apps/mobile/e2e-direct/files.spec.ts` also holds directory requests to verify quiet first loads,
in-flight request reuse, cached rows during refresh, collapsed-folder invalidation, and error/retry.
The browser tests mock
control-plane account responses and agent inference, as the existing acceptance suite does; file
operations use real temporary projects on the daemon.
