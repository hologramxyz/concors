# Status: round 5 built, captured and audited

**Round 5** (branch `explore/design-language-v5`, from `-v4`, never merged; 2026-12-11): Soft with
Signal as the default, mono and cobalt for comparison (`?design=soft&palette=signal | mono |
cobalt`). See [directions-v5.md](directions-v5.md); comparison page
`screens/design-language-v5/index.html`, also copied to `../design-review/v5/`; videos in
`../design-language-videos/v5/`. These values are what `feat/design-system` builds the design system
from.

**Round 4** (branch `explore/design-language-v4`, from `explore/design-language-v3`, never merged;
2026-12-10): Soft is the only look, refined with glass, a monochrome dark mode, spacing instead of
lines, the review fixes, and seven brand palettes: `?design=soft&palette=mono | signal | cobalt |
morph | petrol | vermilion | fine` (`?design=off` for today). See
[directions-v4.md](directions-v4.md) and [references-v4.md](references-v4.md); comparison page
`screens/design-language-v4/index.html`; videos in `../design-language-videos/v4/`. Re-run with
`DESIGN=soft PALETTE=<palette>` or `DESIGN=off`; checks land in
`test-results/design-language-v4-checks/`.

**Round 3** (branch `explore/design-language-v3`, from `explore/design-language-bold`, never merged;
2026-12-10): Glass, Midnight and Bright are removed, with their fonts, screenshots and videos. Three
minimal looks replace them: `?design=linear | terminal | soft | off`. See
[directions-v3.md](directions-v3.md) and [references-v3.md](references-v3.md); comparison page
`screens/design-language-v3/index.html`; videos in `../design-language-videos/v3/`. Re-run with
`DESIGN=linear|terminal|soft|off` as below; `DL_ONLY=n2,n3` takes only those screens. Checks land in
`test-results/design-language-v3-checks/`.

The bold round's notes ([directions-bold.md](directions-bold.md)) and the v2 status below are kept
as history.

**Bold round** (branch `explore/design-language-bold`, from `explore/design-language-v2`, never
merged; 2026-12-10): looks A, B and C are replaced by Glass, Midnight studio and Bright workbench,
`?design=glass | midnight | bright | off`. See [directions-bold.md](directions-bold.md) and
[references-bold.md](references-bold.md); comparison page `screens/design-language-bold/index.html`;
videos in `../design-language-videos/bold/`. Re-run with `DESIGN=glass|midnight|bright|off` as below;
`DL_ONLY=n2,n3` takes only those screens.

The rest of this page is the v2 round, kept as it was.

## v2: phase 1 done on the new screens

Exploration only (branch `explore/design-language-v2`, from `feat/supervisor-customize`, never
merged). Finished on 2026-12-10.

- **Prototype screens** (`explore/design-language`): all three directions built, captured and
  audited. See that branch's STATUS.md.
- **New screens** (this branch): the same layer carried over with `git checkout`, three hooks
  remapped, Board card edges kept, and Overview's own card motion left alone. Today's look, A, B and
  C captured in light and dark on the twelve new screens and the earlier key screens, plus the
  phone screen; audited in [directions.md](directions.md#new-screens). No direction adds a contrast
  miss over today, every duration is 0s with reduced motion, no screen breaks, and the walkthrough
  behaves the same in every look.

## Where things are

- Comparison page: `screens/design-language/index.html` (open from disk), new screens first.
- Screenshots: `screens/design-language/<baseline|a|b|c>/`.
- Videos, outside the repository: `../design-language-videos/v2/<look>-<theme>.webm`.

## Re-running

From the worktree `concors-design-system-v2`:

```sh
DESIGN=off pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=a pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=b pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=c pnpm exec playwright test --config e2e/design-language/playwright.config.ts
pnpm exec playwright test --config e2e/design-language/mobile.config.ts
```

Each take starts its own daemon on port 7459 (a copy of the acceptance daemon) and seeds the scene
in `e2e/design-language/scene.ts`, in a fake home under `/tmp/concors-design-language-v2/`.
Checks land in `test-results/design-language-checks/<look>-<theme>.json`.
