# Working in this repository

Concors is a client and runtime for orchestrating coding agents locally and on cloud machines.
This file is the short version; `docs/` holds the detail and is worth reading before changing an
area you have not touched before.

The control plane is a **separate repository**, normally checked out next to this one at
`../concors-server`. Changes that cross the two (an endpoint plus the client that calls it) need a
pull request in each, and the server one merges first.

## Running it locally

"Spin up Concors" means the native desktop app with hot reload, never a browser tab. From this
checkout, in the background:

```sh
pnpm desktop:dev
```

- **It is ready** when the output says ``Running `target/debug/concors-desktop` `` and the window
  opens. The first Rust compile takes about two minutes. Port 1420 must be free.
- **UI changes** (`apps/desktop/src`) hot reload. **Rust changes** (`src-tauri`) rebuild and restart
  the app by themselves.
- **Daemon changes** (`packages/daemon`) do not reload, because the app runs a bundled copy. Rebuild
  it, then restart `pnpm desktop:dev`:

  ```sh
  pnpm daemon:build && cp packages/daemon/dist/cli.js apps/desktop/src-tauri/target/debug/daemon/lib/cli.js
  ```

- **API**: `apps/desktop/.env.local` picks it. `VITE_CONCORS_API_URL=http://localhost:1420` with
  `CONCORS_API_PROXY_TARGET=https://api.concors.dev` uses production, so no local server is needed.
- **Data** goes in `~/.concors-dev`, apart from the installed app's.
- **A new worktree** needs `pnpm install`, a copy of `.env.local`, and one
  `pnpm desktop:package:macos --debug --bundles app` to create the bundled daemon.

## Checks

```sh
pnpm format:check && pnpm lint && pnpm typecheck && pnpm test
cargo fmt --check --manifest-path apps/desktop/src-tauri/Cargo.toml
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
```

CI (`ci.yml`) runs these fast checks on every push and pull request. The slow suites (browser
acceptance, Tauri/Rust, bundle smoke tests, macOS/Windows runners) live in
`.github/workflows/heavy-tests.yml` and run on every pull request that touches more than docs,
split across runners so they take about as long as the slowest shard. Confirm a failure also
happens on `main` before treating it as yours.

Anything the shared UI imports from `@/tauri` must also exist in
`apps/desktop/src/mobile/native-platform.ts`. The mobile bundle aliases one to the other, and a
missing export there breaks mobile releases while every test still passes. Rebuild it with
`pnpm --filter @concors/mobile assets` after adding an export.

## Design system

Read [docs/design-system/README.md](docs/design-system/README.md) before changing anything people
see. It has the principles, the ban list and the do and don't table. The reasons are in
[decisions.md](docs/design-system/decisions.md). The short version:

- **Tokens.** Values live in `apps/desktop/src/design-system/tokens.ts`. `tokens.css` is generated
  from it with `pnpm --filter @concors/desktop tokens`, and `tokens.test.ts` fails if the two differ.
  No new colours, sizes, fonts or one-off styles: use a token, and if none fits, ask.
- **Components.** Look in [components.md](docs/design-system/components.md) and in Storybook
  (`pnpm --filter @concors/desktop storybook`) before drawing your own. The ones most often redrawn:
  `EmptyState`, `PaneHeader` (the pane header), `SidebarCard` and `SidebarList`, `EdgeFade`, and
  glass (`ds-glass`, `GlassSurface`), which is only for layers that float.
- **Empty states.** Every empty state uses EmptyState (full or compact). Never draw your own.
  EmptyState sits in the same place on every page: centred on the content panel. The full one is only
  for a page with nothing else to show. A page with other content uses section headings with their
  action on the right (`PageSection`), and EmptyState's compact line in the empty section. Pages
  don't add descriptions under their header.
- **Layout.** [layout.md](docs/design-system/layout.md). The band above the content is the page's
  header. A side panel has the same pane header as a split pane. Messages and other content start
  and end where the composer does.
- **Motion.** [motion.md](docs/design-system/motion.md). Four durations and three curves, all tokens.
  A size change moves as one, with everything below it. Selection is instant. Reduced motion changes
  size and place at once.
- **Colour.** Buttons are monochrome, with one primary per view. There is one attention colour, the
  Supervisor bot's, yellow by default, for what needs the person and nothing else. Text on a pill is
  ink or white by perceived contrast (APCA); all other text keeps 4.5:1.
- **Copy.** Short, with no added helper text. No "·" between things: use space. Say "project", not
  "workspace".

Before committing a visual change, look at it in light and dark and run the fast checks above, then
`pnpm --filter @concors/desktop test:stories` and the browser specs in `e2e/` that cover the screens
you changed. Screenshots go in `screens/`. Recordings never go in the repository.

## Releasing

**Actions → Release → Run workflow**, on `main`. Start
`python3 .github/scripts/open_release_pr.py RUN_ID` with the numeric run ID from the URL to open
the version PR when checks finish. Alternatively, open it from the run summary. Review and merge
the PR within an hour of preparation, once CI passes. Keep `main` unchanged until it merges.
See [release recovery](docs/desktop-releases.md#recovering-a-release) if the run times out.
The form asks:

| Input                | What it decides                                                           |
| -------------------- | ------------------------------------------------------------------------- |
| **component**        | `both` by default; `desktop` or `daemon` to release only one (see below)  |
| **bump**             | `patch` or `minor`, from the version on `main`                            |
| **notes**            | shown in the app's update dialog, so write them for the people reading it |
| **roll_out_desktop** | on by default: offer the release to every copy, and to new downloads      |
| **roll_out_daemon**  | on by default: each cloud machine installs it once no agent is busy       |

Or from a terminal:
`gh workflow run release.yml -f component=desktop -f notes="What changed, in plain words."`

The workflow runs the build and runtime checks from `heavy-tests.yml` (the browser suites
already ran on every pull request that reached `main`), prepares the version branch, waits for
its PR to merge, tags the result, builds and publishes Linux packages, a notarized Mac disk
image and a daemon tarball. It checks the downloads, then sets
`DESKTOP_VERSION`/`DAEMON_VERSION` on the control plane and marks the desktop release Latest, which
is what the website's download button follows. If a build fails, "Re-run failed jobs" retries the
same version.

The desktop app and the daemon keep separate versions, so each is released only when it changed.
Installing a daemon restarts a machine's agents, so the control plane does it only while none is
working or waiting for an answer, or when the machine's owner presses Update now in the app.

**Roll out later, or roll back:** Actions → **Roll out** with the version to offer. It is the same
step the release ends with, and naming an earlier version rolls back to it.

What the app does with a release, and how the Mac build is signed, is in
[docs/desktop-releases.md](docs/desktop-releases.md). The workflow needs these repository secrets:
the five Apple ones listed there, and `AUR_SSH_PRIVATE_KEY`, which
rolling out uses to publish `concors-bin` to the AUR (without it, that one step is skipped with a
warning); and `CONCORS_WEB_TOKEN`, a fine-grained token with Contents read and write on
`hologramxyz/concors-web`, which rolling out uses to add the release to the website's changelog
(without it, that step is likewise skipped with a warning). The changelog shows the release notes
as written, so they are public.

Rolling out signs in to AWS through GitHub OIDC as the `concors-prod-github-release` role (defined
in hologramxyz/concors-infra, so no AWS keys are stored here), sets `DESKTOP_VERSION` and
`DAEMON_VERSION` in SSM under `/concors/prod/server/`, and redeploys the `server` ECS service so it
reads them. Production has not run on Railway since 2026-12-11: never pin versions there, since that
restarts the old server against its stale database.

**Once a pull request is ready for review, stop pushing to it.** Anything else, such as a
follow-up fix, gets its own pull request. A commit pushed to a branch someone is already merging is
simply not in the merge, and the result looks merged while missing the very thing it was for.

Two habits worth keeping, both learned the hard way:

- **CI never exercises the release workflows.** They run only when someone releases; their
  container steps can be run locally with Docker, and `actionlint` catches most mistakes in them.
  Check after changing them rather than finding out during a release.
- **Read back what you wrote.** Both bugs in the first release — a pacman flag that skipped the
  wrong checks, and release notes that silently became "Merge pull request #124" — were invisible
  until someone looked at the actual output.

## House style

Comments explain _why_, at the altitude of the decision — a module's opening comment says what it
is for and what it deliberately does not do. Prefer a pure function plus a thin wrapper that reads
files or calls the network, so the decision can be tested without the world. New behaviour that can
break quietly gets a test that would catch it.

Do not add `Co-Authored-By` trailers, `--author`, or "Generated with Claude Code" lines to commits
in this repository.
