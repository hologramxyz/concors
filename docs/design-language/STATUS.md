# Status: paused

Exploration only (branch `explore/design-language`). Paused on 2026-12-09 at about 17:42, on request,
in the middle of step 3's audits. Nothing is running.

## Done

- **Step 0.** Worktree, `pnpm install`, Mobbin confirmed, browser build plus a test daemon
  (`e2e/design-language/daemon.ts`, adapted from the bots demo daemon) confirmed.
- **Step 1.** [audit.md](audit.md): inventory and the 14-item clunk list.
- **Step 2.** [references.md](references.md): Mobbin and official-site findings, one row per tool, 11
  principles.
- **Switch.** `?design=a|b|c` (`off` for today), `apps/desktop/src/design/direction.ts` with a test,
  and the shared token layer in `directions.css`.
- **Tooling.** `e2e/design-language/capture.record.ts` (18 key screens, the walkthrough video, a
  contrast probe and a reduced-motion check) and `mobile.record.ts` (phone screen).
- **Comparison page.** `screens/design-language/index.html`.
- **[directions.md](directions.md)**: description, token and motion tables, clunk fixes, costs and
  proposals for all three. Its "Audit of each direction" section is still empty.

## Each direction

| Direction           | Built | Screens (light / dark)                                  | Phone | Audit                                                                                                                                                                                                                                                              |
| ------------------- | ----- | ------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A Quiet precision   | Yes   | Current, both themes                                    | Yes   | **Done.** Screens reviewed, no layout breakage; contrast adds no miss over today (light 203 misses vs today's 247, dark 13 = today); reduced motion takes every duration to 0s.                                                                                    |
| B Focused workbench | Yes   | Both themes, **from before the last B fix** (see below) | No    | Screens reviewed; two fixes made: the blue selected edge no longer doubles on the workspace row (committed into B), and the light raised fill drops from 9% to 6% so a selected option's description reads at 4.5:1 (in this pause commit). Recapture still to do. |
| C Warm and alive    | Yes   | Light current; **dark from before the C fix**           | No    | Screens reviewed; one fix made and committed into C (card padding 16 → 14px, spacing step 0.27 → 0.26rem, so Kanban actions stop wrapping). Contrast adds no miss over today; reduced motion passes. Dark recapture still to do.                                   |

Today's look ("baseline"): current screens, phone screen and checks.

Videos (outside the repository): `../design-language-videos/` has baseline, a, b and c in light and
dark. `b-*` predates B's fill fix and `c-dark` predates C's padding fix; the motion is the same.

## What was running when paused

`run-captures.sh b c` (a scratchpad wrapper around the capture config): B had just finished
recapturing (with the 9% fill, so the fill fix still needs a run) and C was part-way through its dark
take. It was stopped, along with its preview server (port 1459) and demo daemon (port 7459).

## Next step to resume

From the worktree `concors-design-system`:

```sh
DESIGN=b pnpm exec playwright test --config e2e/design-language/playwright.config.ts
DESIGN=c pnpm exec playwright test --config e2e/design-language/playwright.config.ts
pnpm exec playwright test --config e2e/design-language/mobile.config.ts -g "phone (b|c) "
```

Then compare `test-results/design-language-checks/{b,c}-*.json` with `baseline-*.json` (no new
contrast misses, reduced-motion durations all 0s), review the B and C screens once more, and fill
"Audit of each direction" in directions.md. After that, step 4 (the evidence commit already holds
most of it) and step 5: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, then the
report.
