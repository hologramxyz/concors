# Storybook

[Storybook](https://storybook.js.org) shows the desktop app's shared UI one component at a time,
in every state, without a daemon, an account or the Tauri shell. It reuses the app's Vite setup
(Tailwind, the `@` alias, `styles.css`), so a story looks the way the component does in the app.

```sh
pnpm --filter @concors/desktop storybook        # browse at http://localhost:6006
pnpm --filter @concors/desktop test:stories     # run every story as a test in headless Chromium
pnpm --filter @concors/desktop storybook:build  # static build in apps/desktop/dist/storybook
```

The toolbar's **Theme** switch toggles light and dark the way the app does, with the `dark` class
on the root element.

## Stories are tests

`test:stories` (the **Storybook stories** job in `heavy-tests.yml`) renders every story twice, in
light and in dark, and fails when:

- the story throws while rendering;
- its `play` function fails. `play` drives the component like a user (click, type, press Escape)
  and asserts on the result; see `src/components/ui/overlays.stories.tsx`;
- [axe](https://github.com/dequelabs/axe-core) finds an accessibility violation: contrast, missing
  labels, wrong roles.

Overlays (dialogs, menus, tooltips) render in a portal outside the story, so find them with
`screen` rather than `canvas`. They also fade in: wrap visibility checks in `waitFor`, or the check
lands mid-animation and fails at random. Close a menu or dialog before `play` ends: while one is
open, Radix hides the rest of the page from assistive technology, and the accessibility check that
runs after `play` reports the hidden trigger.

The checks after `play` read the story at rest. Storybook finishes CSS animations and transitions
before them, and `.storybook/script-animations.ts` does the same for the ones made in script
(`element.animate`), which it leaves running: a story that ended during a fade was measured
part-way through it, and failed on contrast only when the runner happened to catch the last frames.

## Writing a story

Put `name.stories.tsx` beside the component. Cover the states that are hard to reach in the running
app (errors, empty lists, long text, disabled, loading) rather than only the happy path, and give
anything interactive a `play` function. Components that read app state through hooks are easiest
to cover through a presentational part that takes props, as `ConnectionStatus` does.

A known accessibility issue that cannot be fixed yet can be marked on its story with
`parameters: { a11y: { test: "todo" } }` and a comment naming the issue: the a11y panel still shows
it, but the run passes. Remove the marker with the fix.
