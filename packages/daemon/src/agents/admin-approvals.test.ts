import { describe, expect, it } from "vitest";
import {
  adminOnlyApproval,
  claudeToolTouchesSecret,
  commandMentionsSecret,
} from "./admin-approvals.ts";

const COMMAND = "item/commandExecution/requestApproval";
const FILES = "item/fileChange/requestApproval";
const claude = (tool: string, input: object) =>
  adminOnlyApproval({
    engine: "claude",
    method: COMMAND,
    params: { reason: tool, command: JSON.stringify(input) },
  });

describe("commands and secret files need an Admin to approve", () => {
  it("marks every Codex command, and names a secret when the command reaches one", () => {
    const codex = (params: Record<string, unknown>) =>
      adminOnlyApproval({ engine: "codex", method: COMMAND, params });
    expect(codex({ command: "pnpm test" })).toBe("command");
    expect(codex({ command: ["/bin/bash", "-lc", "cat .env | grep KEY"] })).toBe("secret");
    expect(codex({ command: "node build.js", commandActions: [{ path: "certs/prod.pem" }] })).toBe(
      "secret",
    );
    expect(codex({ command: "docker run --env-file=.env.local app" })).toBe("secret");
  });

  it("leaves a Codex file change to Steer unless one of its files is a secret", () => {
    const change = (paths: string[]) =>
      adminOnlyApproval({ engine: "codex", method: FILES, params: { itemId: "i" }, paths });
    expect(change(["src/app.ts", "README.md"])).toBeUndefined();
    expect(change(["src/app.ts", "apps/web/.env.production"])).toBe("secret");
  });

  it("marks Claude Code's shell, and file tools only on a secret", () => {
    expect(claude("Bash", { command: "pnpm test", description: "Run tests" })).toBe("command");
    expect(claude("Bash", { command: "source .env && pnpm deploy" })).toBe("secret");
    expect(claude("Write", { file_path: "/srv/site/haiku.txt", content: "API_KEY in .env" })).toBe(
      undefined,
    );
    expect(claude("Edit", { file_path: "/srv/site/.env", old_string: "a", new_string: "b" })).toBe(
      "secret",
    );
    expect(claude("Read", { file_path: "/home/tong/.ssh/id_ed25519" })).toBe("secret");
    expect(claude("Glob", { pattern: "**/*.ts" })).toBeUndefined();
    expect(claude("Grep", { pattern: "TOKEN", glob: "*.env" })).toBe("secret");
    expect(claude("WebFetch", { url: "https://example.com/.env" })).toBeUndefined();
    expect(claude("mcp__linear__save_issue", { title: "Fix .env loading" })).toBeUndefined();
  });

  it("leaves plans and mode changes to Steer", () => {
    for (const approvalKind of ["plan", "mode"])
      for (const engine of ["claude", "codex"])
        expect(
          adminOnlyApproval({
            engine,
            method: COMMAND,
            params: { approvalKind, plan: "cat .env" },
          }),
        ).toBeUndefined();
  });

  it("reads OpenCode's permission and patterns", () => {
    const opencode = (reason: string, patterns: string[]) =>
      adminOnlyApproval({
        engine: "opencode",
        method: COMMAND,
        params: { reason, command: JSON.stringify(patterns) },
      });
    expect(opencode("bash", ["git status"])).toBe("command");
    expect(opencode("bash", ["cat .npmrc"])).toBe("secret");
    expect(opencode("edit", ["src/app.ts"])).toBeUndefined();
    expect(opencode("read", ["config/.env"])).toBe("secret");
    expect(opencode("webfetch", ["https://example.com"])).toBeUndefined();
  });

  it("reads Pi's tool name and an ACP agent's tool kind and files", () => {
    expect(
      adminOnlyApproval({
        engine: "omp",
        method: COMMAND,
        params: { reason: "Allow tool: bash", command: JSON.stringify("ls") },
      }),
    ).toBe("command");
    const acp = (params: Record<string, unknown>) =>
      adminOnlyApproval({ engine: "acp", method: COMMAND, params });
    expect(acp({ toolKind: "execute", command: JSON.stringify({ command: "make" }) })).toBe(
      "command",
    );
    expect(acp({ toolKind: "edit", paths: ["/srv/site/src/a.ts"] })).toBeUndefined();
    expect(acp({ toolKind: "read", paths: ["/srv/site/.env"] })).toBe("secret");
  });

  it("finds a secret among a command's words, and nothing in ordinary ones", () => {
    expect(commandMentionsSecret('grep -r "KEY" ./config/.env.local')).toBe(true);
    expect(commandMentionsSecret("cat < .dev.vars")).toBe(true);
    expect(commandMentionsSecret("cat .env.example docs/secrets.md")).toBe(false);
    expect(commandMentionsSecret("pnpm test src/env.ts")).toBe(false);
  });

  it("tells when a Claude Code call reaches a secret, for a turn that must ask first", () => {
    expect(claudeToolTouchesSecret("Read", { file_path: "/srv/site/.env" })).toBe(true);
    expect(claudeToolTouchesSecret("Read", { file_path: "/srv/site/README.md" })).toBe(false);
    expect(claudeToolTouchesSecret("NotebookEdit", { notebook_path: "keys/id_rsa" })).toBe(true);
    expect(claudeToolTouchesSecret("Bash", { command: "cat ~/.aws/credentials" })).toBe(true);
    expect(claudeToolTouchesSecret("Bash", { command: "ls -la" })).toBe(false);
  });
});
