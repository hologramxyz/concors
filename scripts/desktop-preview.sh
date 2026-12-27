#!/usr/bin/env bash
# Run this checkout as "Concors Preview": the native app with hot reload, kept apart from an
# installed Concors and from `pnpm desktop:dev`. It is for trying a branch that changes how chats
# or connections are stored without letting it near the ones in daily use.
#
# What is separate: the runtime's data (projects, chats, terminals) lives in ~/.concors-preview,
# and the app has its own name and identifier, so its settings and logs are its own too.
# What is shared: the account. It signs in to the same control plane as `.env.local` names, so
# anything done to a team or a bot there is real. Open a scratch folder as the project, since an
# agent started here edits the files of whatever project it is given.
#
# Remove every trace with: rm -rf ~/.concors-preview
set -euo pipefail
cd "$(dirname "$0")/.."

case "$(uname -s)" in
  Darwin) package=daemon:package:macos archive="darwin-$(node -p process.arch)" ;;
  Linux) package=daemon:package archive=linux-x64 ;;
  *) echo "desktop-preview.sh runs on macOS and Linux." >&2 && exit 1 ;;
esac

pnpm install --frozen-lockfile

# Production's control plane through the dev server, as AGENTS.md describes, unless one is chosen.
if [ ! -f apps/desktop/.env.local ]; then
  printf 'VITE_CONCORS_API_URL=http://localhost:1420\nCONCORS_API_PROXY_TARGET=https://api.concors.dev\n' \
    >apps/desktop/.env.local
fi

# `tauri dev` reads the runtime from beside the debug binary. It is rebuilt on every start, because
# the app would otherwise run this branch's interface against another branch's runtime.
pnpm "$package"
# Always this checkout's own target folder, whatever the shell exports. Tauri only reads resources
# from beside the debug binary when that sits in a folder named `target`, and a folder shared with
# other checkouts holds the runtime `pnpm desktop:dev` starts there, which staging would replace.
export CARGO_TARGET_DIR="$PWD/apps/desktop/src-tauri/target"
runtime="$CARGO_TARGET_DIR/debug/daemon"
rm -rf "$runtime"
mkdir -p "$runtime"
tar -xzf "packages/daemon/dist/release/concors-daemon-$archive.tar.gz" -C "$runtime" --strip-components 1

# Never the folder a shell already exports for everyday development: that one holds real chats.
export CONCORS_DATA_DIR="$HOME/.concors-preview"
# Tauri replaces the entire windows array. Keep the platform window's material, title bar and
# traffic lights when giving the preview its own title.
preview_config=$(node -e '
  const platform = process.platform === "darwin"
    ? require("./apps/desktop/src-tauri/tauri.macos.conf.json")
    : require("./apps/desktop/src-tauri/tauri.linux.conf.json");
  const productName = "Concors Preview";
  const windows = platform.app.windows.map(window => ({ ...window, title: productName }));
  console.log(JSON.stringify({ productName, identifier: "dev.concors.desktop.preview", app: { windows } }));
')
exec pnpm --filter @concors/desktop exec tauri dev --config "$preview_config"
