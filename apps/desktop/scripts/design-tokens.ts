/**
 * Writes src/design-system/tokens.css from src/design-system/tokens.ts, the tokens' one source of
 * truth. Run it after changing a token: `pnpm --filter @concors/desktop tokens`. The test beside
 * tokens.ts fails while the two differ, so a forgotten run cannot ship.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tokensCss } from "../src/design-system/tokens.ts";

const target = fileURLToPath(new URL("../src/design-system/tokens.css", import.meta.url));
writeFileSync(target, tokensCss());
process.stdout.write(`Wrote ${target}\n`);
