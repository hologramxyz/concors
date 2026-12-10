# Status: phase 1 done on prototype screens

Exploration only (branch `explore/design-language`, never merged). Finished on 2026-12-10.

All three directions are built, captured in light and dark with the phone screen, and audited on
the prototype screens (the bots prototype this branch started from). The audit is in
[directions.md](directions.md#audit-of-each-direction): no direction adds a contrast miss over
today, every duration is 0s with reduced motion, and no screen breaks.

| Direction           | Built | Screens (light / dark) | Phone | Audit                                                        |
| ------------------- | ----- | ---------------------- | ----- | ------------------------------------------------------------ |
| A Quiet precision   | Yes   | Current                | Yes   | Done, no fixes needed                                        |
| B Focused workbench | Yes   | Current                | Yes   | Done; selected edge no longer doubles, light fill down to 4% |
| C Warm and alive    | Yes   | Current                | Yes   | Done; card padding 14px so Kanban actions stay on one line   |

Videos (outside the repository) are in `../design-language-videos/`: baseline, a, b and c, light and
dark, all current.

## Next

The same three looks carried onto the new screens (Overview, the Needs you dialog, the Supervisor
page and Customize) are on `explore/design-language-v2`, from `feat/supervisor-customize`. Nothing
here is merged anywhere.

## Re-running the captures

From the worktree `concors-design-system`:

```sh
DESIGN=off pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=a pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=b pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=c pnpm exec playwright test --config e2e/design-language/playwright.config.ts
pnpm exec playwright test --config e2e/design-language/mobile.config.ts
```

Checks land in `test-results/design-language-checks/<look>-<theme>.json`.
