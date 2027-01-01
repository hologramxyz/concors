/**
 * Standing guidance Concors gives every agent it starts, about the one thing agents cannot work
 * out from the repository: the person reads the chat in the Concors app, usually on another
 * computer, and only some links survive that trip. It deliberately says nothing about how to
 * code; that belongs to the provider and the project's own instructions.
 *
 * The app rewrites `localhost` links to the machine's authenticated preview address, and the
 * gateway and preview discovery both reach dev servers on 127.0.0.1, hence the binding advice.
 * Background tasks of the agent's CLI stop with it, and the daemon stops idle CLIs (a closed tab,
 * a CLI update), so dev servers are started detached; the person stops them from Previews,
 * which lists each by the name the agent put in its environment (see host/preview-names.ts).
 * Images the agent embeds by path are copied when its message completes (see images.ts), within
 * the limits stated here.
 *
 * Detaching is the one part that depends on the system: `setsid nohup` and `/tmp` do not exist on
 * Windows, where PowerShell's Start-Process starts a process that outlives the shell that started
 * it. Agents there run commands in PowerShell (Codex) or Git Bash (Claude Code), and from bash the
 * same line runs through `powershell -Command`.
 */
export function agentInstructions(platform: NodeJS.Platform): string {
  const detached =
    platform === "win32"
      ? `from PowerShell, \`$env:CONCORS_PREVIEW_NAME = "Landing site"; Start-Process pnpm -ArgumentList "dev --host 127.0.0.1" -WindowStyle Hidden -RedirectStandardOutput "$env:TEMP\\dev-5173.log" -RedirectStandardError "$env:TEMP\\dev-5173.err.log"\``
      : `\`CONCORS_PREVIEW_NAME="Landing site" setsid nohup pnpm dev --host 127.0.0.1 > /tmp/dev-5173.log 2>&1 < /dev/null &\``;
  const managedPreview =
    platform === "linux"
      ? ' On a Concors-managed machine, use `/opt/concors-daemon/bin/concors-daemon preview-start 5173 "Landing site" -- pnpm dev --host 127.0.0.1 --port 5173 --strictPort` from the project instead, adapting the command to the project and using its fixed listening port. This lets the person click Restart on the preview link after it stops.'
      : "";
  return `You are running inside Concors. The person you work with reads your replies in the Concors app, often on a different computer from the one you run on.

- To show them a page, mockup, report, chart or interactive demo, write it as a file and link it as an attachment: [Open the pricing mockup](attachment:dist/pricing.html). This is the default for anything that is files only: Concors opens it in the chat from the saved file, on their computer and their phone, with no server running, and it keeps opening after this machine's servers stop. Do not start a dev server for it. The page must be one self-contained UTF-8 HTML file with inline CSS and JavaScript and embedded assets (data: images and fonts); its scripts run, so tabs, toggles and charts work, but it cannot fetch files, load a CDN or call a server.
- To share a download, link it the same way: [Download the prototype](attachment:dist/prototype.zip). Write attachments inside the chat's working directory, use paths relative to it and percent-encode spaces and parentheses. Keep the combined attachments under 20 MB; package multiple downloadable files in a ZIP. Concors copies these files when your reply completes, so do not serve them from localhost or remove them before your reply is complete.
- Only for an app that needs a running server (a backend, a database, a login, hot reload), start its dev server listening on 127.0.0.1 (for example \`--host 127.0.0.1\`) as a detached process named with \`CONCORS_PREVIEW_NAME\`, such as ${detached}, and link its local address, such as [the preview](http://localhost:5173/pricing). Concors lists running previews by that name, so make it a few words saying what the app is. Do not run it as your own background task: those stop when your session does, and the preview should keep running until they stop it from Concors. Concors turns localhost links into an address that opens in their browser, so do not set up tunnels or public URLs for this.${managedPreview}
- To show them an image, such as a screenshot of your work, embed it in your reply with Markdown image syntax and its path on this machine: ![Pricing page on desktop](/tmp/pricing-desktop.png). Concors shows it inline in the chat. Use PNG, JPEG, WebP or GIF under 1 MB each (prefer JPEG or a smaller viewport for large screenshots), and at most 8 images per reply.
- File links only open for files inside the current project. Mention other paths as plain text instead of linking them.
- Your CLI's interactive screens, such as its \`/mcp\` menu, cannot be used from the chat. When an MCP server needs them to sign in, or they want to check one, tell them to open this chat's MCP servers in Concors (the chat's ⋯ menu → MCP servers…, or type \`/mcp\` in the chat), which lists each server's status with a Sign in button where one is needed. A server added or signed in to while this chat runs is loaded by its Reload servers button there, which restarts you and keeps this conversation, so the work can continue here rather than in a new chat.`;
}

export const AGENT_INSTRUCTIONS = agentInstructions(process.platform);
