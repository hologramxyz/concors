import { TestAccountBackend } from "../../packages/daemon/src/agents/testing/account.ts";
import { copyFileSync } from "node:fs";
import { delimiter } from "node:path";
import {
  installTestCodexProfile,
  installTestClaudeProfile,
} from "../../packages/daemon/src/terminal/testing/profile.ts";
// Test-only server entry point. Production CLI never imports or enables this provider.
import { mkdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { createDaemonServer } from "../../packages/daemon/src/server.ts";
import { loadDaemonConfig } from "../../packages/daemon/src/config.ts";
import { TestAgentProvider } from "../../packages/daemon/src/agents/testing/provider.ts";
import { TEMPORARY_FOLDERS } from "../../packages/daemon/src/agents/native-sessions.ts";
import { fixtureGitHub } from "./github-pull-requests.ts";
import { enableProviders } from "./enable-providers.ts";
const directory = process.env["CONCORS_DATA_DIR"];
if (!directory) throw new Error("Set an isolated acceptance-test directory");
await mkdir(directory, { recursive: true });
process.env["PATH"] = installTestCodexProfile(directory) + delimiter + (process.env["PATH"] ?? "");
installTestClaudeProfile(directory);
for (const provider of ["opencode", "pi"]) {
  const suffix = process.platform === "win32" ? ".cmd" : "";
  copyFileSync(
    join(directory, "test-bin", "codex" + suffix),
    join(directory, "test-bin", provider + suffix),
  );
}
enableProviders(directory, ["pi"]);
// Keep shell startup files from replacing the harmless test executable in PATH.
if (process.platform !== "win32") process.env["SHELL"] = "/bin/sh";
const port = Number(process.env["CONCORS_E2E_DAEMON_PORT"] ?? 7429);
if (![7429, 7430].includes(port)) throw new Error("Invalid fixture daemon port");
const server = createDaemonServer(loadDaemonConfig({ port, logLevel: "warn" }, {}), {
  workspacePath: join(directory, "workspace.sqlite"),
  claudeHome: join(directory, "claude-home"),
  accountBackendFactory: (info) => new TestAccountBackend(info),
  gitHub: fixtureGitHub,
  // Explanations of waiting items, from what the model is given: a moment late, so the review
  // shows its loading line first; a request that says EXPLAIN-FAIL gets none, and a question
  // whose trigger says EXPLAIN-SKIP has nothing to add to itself.
  explainModel: async ({ prompt, signal }) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    if (signal.aborted || prompt.includes("EXPLAIN-FAIL")) throw new Error("No explanation");
    if (prompt.includes("EXPLAIN-SKIP")) return { text: "NONE", model: "test-small" };
    const line = (label: string) =>
      prompt
        .split("\n")
        .find((entry) => entry.startsWith(label))
        ?.slice(label.length)
        .trim() ?? "";
    // One or two plain sentences, as the prompt asks the real model for: what it wants or what
    // went wrong, then what happens next. No chat name in front and none of the request's labels.
    const waiting = line("Waiting:");
    const text = waiting.startsWith("Approval requested:")
      ? "It wants your OK before it goes on. Once you answer, it carries on."
      : waiting.startsWith("Question for the person:")
        ? "It has a question for you. Once you answer, it carries on."
        : "Its last turn stopped with an error. Try again when you're ready.";
    return { text, model: "test-small" };
  },
  agentProviderFactory: (cwd, handler, provider, tools) => {
    const agent = new TestAgentProvider(handler, provider, tools);
    agent.cwd = cwd;
    return agent;
  },
});
// Test-only origin adaptation for a second local checkout. Production retains its
// fixed allowlist; only this exact localhost acceptance origin is adapted here.
const uiOrigin = process.env["CONCORS_E2E_UI_ORIGIN"];
if (uiOrigin && new URL(uiOrigin).hostname === "localhost") {
  server.app.addHook("onRequest", async (request) => {
    if (request.headers.origin === uiOrigin) request.headers.origin = "http://localhost:1420";
  });
}
// New chats open with the provider and settings last chosen on this machine, and every spec
// shares this daemon, so one spec picking Claude Code would open the next spec's chats in it. The
// shared cleanup in `signed-in.ts` forgets those choices through this test-only route, which reaches
// the daemon's own database rather than adding a way to forget them to the production protocol.
const workspaceDatabase = new DatabaseSync(join(directory, "workspace.sqlite"));
workspaceDatabase.exec("PRAGMA busy_timeout = 5000;");
// Which folders the fixture CLIs say they were used in, for setup's project suggestions. Like the
// route below, test-only: the real daemon reads them from the CLIs' own history.
// Every spec's folders live in the temporary folder, which real discovery leaves out.
TEMPORARY_FOLDERS.roots = () => [];
server.app.post("/e2e/recent-folders", async (request) => {
  TestAgentProvider.recentFolders = request.body as typeof TestAgentProvider.recentFolders;
  return { ok: true };
});
server.app.post("/e2e/forget-agent-defaults", async () => {
  workspaceDatabase.exec("DELETE FROM agent_defaults");
  return { forgotten: true };
});
// Which bot owns which chats, as if that bot had started them: lets the Overview specs, written
// for one Supervisor's panel, run on a bot's page. Test-only, like the routes above.
server.app.post("/e2e/own", async (request) => {
  const { projectId, sessionIds } = request.body as { projectId: string; sessionIds: string[] };
  const save = workspaceDatabase.prepare(
    "INSERT INTO supervisor_records (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
  );
  for (const sessionId of sessionIds) save.run("owner:" + sessionId, JSON.stringify({ projectId }));
  return { owned: sessionIds.length };
});
// A Supervisor record as the daemon keeps it (a hand-off, say), for states a fixture model cannot
// reach on its own. Test-only.
server.app.post("/e2e/record", async (request) => {
  const { key, value } = request.body as { key: string; value: unknown };
  workspaceDatabase
    .prepare(
      "INSERT INTO supervisor_records (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .run(key, JSON.stringify(value));
  return { saved: true };
});
await server.listen();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void server.close());
