import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";

/**
 * Whether this host can show MCP Apps cards. The desktop app serves each card from its own
 * `mcpapp:` scheme under the card's own content policy (`src-tauri/src/mcp_apps.rs`); a plain
 * browser and the phone have no such scheme, so they keep showing the tool's text result.
 */
export function canFrameMcpApps(): boolean {
  return isTauri();
}

/** A card page held by the native shell: the address to frame it at, and a way to let it go. */
export interface McpAppPage {
  url: string;
  close: () => void;
}

export async function openMcpAppPage(html: string, csp: string): Promise<McpAppPage> {
  const id = await invoke<string>("mcp_app_open", { html, csp });
  return {
    url: convertFileSrc(id, "mcpapp"),
    close: () => void invoke("mcp_app_close", { id }).catch(() => undefined),
  };
}
