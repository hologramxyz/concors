// The dev server for recording scenes: the desktop app's Vite setup (React, Tailwind, the `@`
// alias), rooted here, so a scene draws the app's own components with its own styles. Started by
// the recorder's Playwright config; it serves nothing the app ships.
import { fileURLToPath } from "node:url";
import type { ConfigEnv, PluginOption, UserConfig } from "vite";

import desktop from "../../../apps/desktop/vite.config.ts";
import { SCENE_PORT } from "./port.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const app = fileURLToPath(new URL("../../../apps/desktop/", import.meta.url));

/** A scene's packages are the app's: resolve them as the app's own code would. */
const fromApp: PluginOption = {
  name: "concors:scene-packages",
  enforce: "pre",
  async resolveId(id, importer, options) {
    const bare =
      !id.startsWith(".") && !id.startsWith("/") && !id.startsWith("@/") && !id.startsWith("\0");
    if (!bare || !importer?.startsWith(here)) return null;
    return this.resolve(id, `${app}src/main.tsx`, { ...options, skipSelf: true });
  },
};

export default (env: ConfigEnv): UserConfig => {
  const base = (desktop as unknown as (env: ConfigEnv) => UserConfig)(env);
  return {
    ...base,
    root: here,
    // The app's index.html slot for its startup logo is not in a scene's page.
    plugins: [fromApp, ...(base.plugins ?? [])]
      .flat(Infinity as 1)
      .filter(
        (plugin: PluginOption) =>
          !!plugin &&
          !(
            typeof plugin === "object" &&
            "name" in plugin &&
            plugin.name === "concors:startup-logo-mark"
          ),
      ),
    resolve: {
      alias: { "@": `${app}src` },
      dedupe: ["react", "react-dom"],
    },
    server: {
      port: SCENE_PORT,
      strictPort: true,
      host: "127.0.0.1",
      fs: { allow: [fileURLToPath(new URL("../../../", import.meta.url))] },
    },
  };
};
