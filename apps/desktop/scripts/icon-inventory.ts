/**
 * Writes src/design-system/icon-inventory.json, every lucide icon the app draws with its sizes and
 * colours, for the Foundations → Icons page. Run it after adding or resizing an icon:
 * `pnpm --filter @concors/desktop icons`. icons.test.ts fails while the file is out of date.
 */
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { iconInventory, scanIcons } from "../src/design-system/icon-scan.ts";

const src = fileURLToPath(new URL("../src", import.meta.url));
const target = fileURLToPath(new URL("../src/design-system/icon-inventory.json", import.meta.url));
writeFileSync(target, `${JSON.stringify(iconInventory(scanIcons(src)), null, 2)}\n`);
process.stdout.write(`Wrote ${target}\n`);
