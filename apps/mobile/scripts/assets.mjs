import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import sharp from "sharp";
import { build } from "../../desktop/node_modules/vite/dist/node/index.js";
import { providerIconPath, providerSvg } from "./provider-assets.mjs";
import { sourceRevision } from "./source-revision.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const assets = path.join(root, "assets");
await mkdir(assets, { recursive: true });
// The app icon, launch marks and notification icon are checked in, not made here, so a hand-tuned
// one from brand/incoming/mobile/ survives builds. `pnpm brand:apply` makes them (app-icons.mjs).

// Reuse the licensed desktop marks in the native composer; no duplicated logo geometry.
for (const provider of ["codex", "claude", "opencode", "antigravity"]) {
  const source = await readFile(
    new URL(`../../desktop/src/agents/${providerIconPath(provider)}`, import.meta.url),
    "utf8",
  );
  await sharp(Buffer.from(providerSvg(source)))
    .resize(72, 72, { fit: "contain", background: "#00000000" })
    .png()
    .toFile(path.join(assets, `${provider}.png`));
}

// Compile the actual desktop UI into a self-contained offline mobile renderer.
// No remote URLs, runtime chunk fetches, Tauri APIs or credentials enter this document.
const desktop = fileURLToPath(new URL("../../desktop/", import.meta.url));
await build({ root: desktop, configFile: path.join(desktop, "vite.mobile.config.ts") });
const workspaceJs = await readFile(path.join(desktop, "dist/mobile-ui/workspace.js"), "utf8");
const workspaceCss = await readFile(path.join(desktop, "dist/mobile-ui/workspace.css"), "utf8");
const workspaceHtml = `<!doctype html><html><head><meta charset="utf-8"><meta name="concors-source-revision" content="${sourceRevision()}"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data: blob: https://github.com https://avatars.githubusercontent.com; font-src data:; media-src data: blob:; frame-src data:; form-action 'none'; base-uri 'none'"><style>${workspaceCss.replaceAll("</style", "<\\/style")}</style></head><body><div id="root"></div><script>${workspaceJs.replaceAll("</script", "<\\/script")}</script></body></html>`;
await writeFile(
  path.join(assets, "workspace-html.ts"),
  `// Generated from the desktop UI by scripts/assets.mjs.\nexport const workspaceHtml = ${JSON.stringify(workspaceHtml)};\n`,
);
