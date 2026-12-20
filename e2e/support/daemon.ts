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
// The second machine stands in for a Linux one with Antigravity, which holds Google accounts.
const google = process.env["CONCORS_E2E_GOOGLE_ACCOUNTS"] === "1";
for (const provider of ["opencode", "pi", ...(google ? ["agy"] : [])]) {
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
  googleAccounts: google,
  accountBackendFactory: (info) => new TestAccountBackend(info),
  gitHub: fixtureGitHub,
  briefNextStepsFixture: ({ prompt }) =>
    prompt.includes("EXPLAIN-CHECKOUT")
      ? {
          nextSteps: [
            {
              id: "contrast",
              label: "Check the blue button’s contrast.",
              reply: "Check the blue button’s contrast against AA and report the ratio.",
            },
            {
              id: "neutral",
              label: "Compare the neutral palette.",
              reply: "Compare the neutral palette with the blue one.\nKeep the layout unchanged.",
            },
            {
              id: "reference",
              label: "Read https://example.test/checkout",
              reply: "Compare the mockup with https://example.test/checkout. Do not publish it.",
            },
          ],
          recommendedStepId: "contrast",
        }
      : undefined,
  // Explanations of waiting items, written from what the model is given, only for a turn whose
  // trigger asks for one, so other specs keep the agent's message: EXPLAIN-OK writes one a moment
  // late (the card shows its loading line first), EXPLAIN-FAIL gets none, and EXPLAIN-SKIP is a
  // question's that would only restate it.
  explainModel: async ({ prompt, signal }) => {
    const line = (label: string) =>
      prompt
        .split("\n")
        .find((entry) => entry.startsWith(label))
        ?.slice(label.length)
        .trim() ?? "";
    const trigger = line("Trigger:");
    // The same structured answer as the provider, with no live model in acceptance tests.
    if (trigger.includes("primitive-open-question"))
      return {
        text: "NONE\nANSWER: Winter update\nRISK: safe - an answer to its question",
        model: "test-small",
      };
    if (trigger.includes("EXPLAIN-PICK"))
      return {
        text: "It wants to check the desktop build before sharing the results.\nPICK: allow\nRISK: safe - it only runs a check in its workspace",
        model: "test-small",
      };
    if (trigger.includes("EXPLAIN-CHOICE") || trigger.includes("EXPLAIN-CHECKOUT"))
      return {
        text: "NONE\nPICK: Blue\nRISK: safe - one of the choices it offered",
        model: "test-small",
      };
    if (!trigger.includes("EXPLAIN-")) throw new Error("No explanation asked for");
    await new Promise((resolve) => setTimeout(resolve, 1200));
    if (signal.aborted || trigger.includes("EXPLAIN-FAIL")) throw new Error("No explanation");
    if (trigger.includes("EXPLAIN-SKIP")) return { text: "NONE", model: "test-small" };
    const waiting = line("Waiting:");
    const what = waiting.startsWith("Approval")
      ? "your approval"
      : waiting.startsWith("Question")
        ? "your answer"
        : waiting.startsWith("The turn failed")
          ? "a look at its failure"
          : "its paused queue resumed";
    const who = trigger.startsWith("The instruction Supervisor") ? "Supervisor" : "you";
    // Markdown, which the daemon takes out: the card shows plain text.
    // A chat with no name of its own is "This chat".
    const chat = line("Chat:").startsWith("no name") ? "This chat" : line("Chat:");
    return { text: `**${chat}** needs ${what}, as ${who} asked.`, model: "test-small" };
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
await server.listen();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void server.close());
