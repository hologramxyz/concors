import { describe, expect, it } from "vitest";
import type { AgentPending } from "@concors/protocol";
import {
  RISK_REASONS,
  UNCHECKED_REASON,
  commandRisk,
  judge,
  requestPhrase,
  requestRisk,
} from "./risk.ts";

const root = "/work/star-catcher";
const base = {
  id: "00000000-0000-4000-8000-000000000001",
  turnId: "turn-1",
  summary: "",
  decisions: ["accept", "decline", "cancel"] as AgentPending["decisions"],
  questions: [],
};
/** A Codex command request, as the daemon keeps one. */
const codex = (command: string | string[], extra: Record<string, unknown> = {}): AgentPending => ({
  ...base,
  kind: "approval",
  title: "Allow command execution?",
  detail: JSON.stringify({ command, ...extra }),
});
/** A Claude Code tool request: the tool's input as the command, the tool as the reason. */
const claude = (tool: string, input: Record<string, unknown>): AgentPending => ({
  ...base,
  kind: "approval",
  title: tool === "Bash" ? "Allow command execution?" : "Allow file changes?",
  detail: JSON.stringify({ command: JSON.stringify(input), reason: tool }),
});
const rule = (pending: AgentPending, engine = "codex") => requestRisk(pending, engine, root).rule;
const level = (command: string) => commandRisk(command, root).level;

describe("safe", () => {
  it("runs tests, linters, type-checks and builds inside the workspace", () => {
    for (const command of [
      "pnpm test",
      "npm run lint",
      "yarn typecheck",
      "pnpm --filter @app/web test -- --run",
      "bun run build",
      "vitest run src/cart.test.ts",
      "npx tsc --noEmit".replace("npx ", ""),
      "cargo test",
      "go vet ./...",
      "python -m pytest -q",
      "make test",
      "pnpm test 2>&1 | tail -20",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "safe" });
    expect(rule(codex("pnpm test"))).toBe("test-build");
    expect(rule(codex(["/bin/zsh", "-lc", "pnpm lint"]))).toBe("test-build");
  });
  it("reads files", () => {
    for (const command of [
      "cat README.md",
      "ls -la src",
      "rg calculateTotal src",
      "git status --short",
      "git diff",
      "find . -name '*.ts'",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "safe", rule: "read" });
    expect(rule(claude("Read", { file_path: `${root}/src/app.ts` }), "claude")).toBe("read");
  });
  it("edits files inside the workspace", () => {
    expect(rule(claude("Write", { file_path: `${root}/haiku.txt`, content: "Hi" }), "claude")).toBe(
      "edit",
    );
    expect(
      rule(
        claude("Edit", { file_path: `${root}/src/a.ts`, old_string: "a", new_string: "b" }),
        "claude",
      ),
    ).toBe("edit");
    expect(commandRisk("echo done > notes.txt", root)).toMatchObject({
      level: "safe",
      rule: "edit",
    });
    const files = requestRisk(
      {
        ...base,
        kind: "approval",
        title: "Allow file changes?",
        detail: JSON.stringify({ itemId: "item-1" }),
      },
      "codex",
      root,
      () => [`${root}/src/cart.js`],
    );
    expect(files).toMatchObject({ level: "safe", rule: "edit" });
  });
  it("answers a question with one of the choices it offered", () => {
    const question: AgentPending = {
      ...base,
      kind: "questions",
      title: "Codex needs your input",
      detail: "{}",
      decisions: ["decline", "cancel"],
      questions: [
        {
          id: "color",
          header: "Color",
          question: "Which color?",
          isSecret: false,
          options: [{ label: "Blue", description: "" }],
        },
      ],
    };
    expect(rule(question)).toBe("choice");
    expect(
      judge(question, requestRisk(question, "codex", root), { pick: "blue", risk: "safe" }),
    ).toEqual({
      risk: "safe",
      pick: "Blue",
    });
    // A choice it never offered is no pick at all.
    expect(
      judge(question, requestRisk(question, "codex", root), { pick: "Green", risk: "safe" }).risk,
    ).toBe("risky");
  });
});

describe("plain test runs", () => {
  // Each counts as safe on its own, run inside the workspace with no script path of its own.
  for (const command of [
    "node --test",
    "npm test",
    "npm run test",
    "yarn test",
    "pnpm test",
    "bun test",
    "npx vitest run",
    "pytest",
    "go test ./...",
    "cargo test",
  ])
    it(`counts "${command}" as safe`, () => {
      expect(commandRisk(command, root)).toEqual({ level: "safe", rule: "test-build" });
      expect(rule(codex(["/bin/zsh", "-lc", command]))).toBe("test-build");
    });
  it("keeps one with its output sent into a file risky", () => {
    for (const command of ["node --test > out.txt", "pnpm test >> log.txt", "pytest 1> results"])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky" });
    // Output thrown away or folded into the log is still a plain run.
    expect(level("pnpm test > /dev/null 2>&1")).toBe("safe");
  });
  it("keeps one piped to a shell risky", () => {
    for (const command of ["npm test | sh", "node --test | bash", "pnpm test | zsh -s"])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky" });
  });
  it("keeps one chained to a command that is not safe risky", () => {
    expect(commandRisk("npm test && rm -rf dist", root)).toMatchObject({
      level: "risky",
      rule: "delete",
    });
    expect(commandRisk("npx vitest run && git push", root)).toMatchObject({
      level: "risky",
      rule: "git",
    });
    expect(commandRisk("pnpm test && curl https://x.dev", root).level).toBe("risky");
    // Chained to another check, it stays safe.
    expect(level("pnpm test && pnpm lint")).toBe("safe");
  });
  it("keeps one reaching outside the workspace risky", () => {
    for (const command of [
      "pytest /etc/tests",
      "node --test ../other/a.test.js",
      "go test ~/elsewhere/...",
      "cd .. && npm test",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky" });
    expect(commandRisk("npm test", root, "/tmp")).toMatchObject({
      level: "risky",
      rule: "outside",
    });
  });
  it("keeps one with a script path of its own, or npx beyond vitest run, risky", () => {
    for (const command of [
      "node --test test/a.test.js",
      "node scripts/test.js",
      "npx vitest",
      "npx vitest run src/a.test.ts",
      "npx jest",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky" });
  });
});

describe("risky", () => {
  it("deletes files or folders", () => {
    for (const command of [
      "rm -rf dist",
      "rmdir build",
      "find . -name '*.log' -delete",
      "pnpm remove react",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky", rule: "delete" });
  });
  it("reaches outside the workspace", () => {
    expect(commandRisk("cat /etc/hosts", root).rule).toBe("outside");
    expect(commandRisk("ls ../other-project", root).rule).toBe("outside");
    expect(commandRisk("echo hi > /tmp/out.txt", root).rule).toBe("outside");
    expect(commandRisk("pnpm test", root, "/elsewhere").rule).toBe("outside");
    expect(
      rule(claude("Write", { file_path: "/Users/me/notes.txt", content: "x" }), "claude"),
    ).toBe("outside");
    expect(rule(claude("Read", { file_path: "/Users/me/other/secret.txt" }), "claude")).toBe(
      "outside",
    );
  });
  it("goes online, downloads or installs", () => {
    for (const command of [
      "curl https://example.com",
      "pnpm install",
      "npm i left-pad",
      "pip install requests",
      "npx create-app",
      "brew install jq",
      "git pull",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky" });
    expect(commandRisk("pnpm add zod", root).rule).toBe("network");
    expect(commandRisk("wget https://x.dev/a.tgz", root).rule).toBe("network");
    expect(rule(claude("WebFetch", { url: "https://example.com" }), "claude")).toBe("network");
    expect(
      rule(codex("pnpm test", { networkApprovalContext: { host: "registry.npmjs.org" } })),
    ).toBe("network");
  });
  it("merges, pushes, forces, resets or deletes branches in git", () => {
    for (const command of [
      "git push origin main",
      "git merge feature",
      "git reset --hard HEAD~1",
      "git branch -D old",
      "git push --force",
      "git rebase main",
      "git checkout -- .",
    ])
      expect(commandRisk(command, root), command).toMatchObject({ level: "risky", rule: "git" });
  });
  it("changes credentials, settings or permissions", () => {
    for (const command of [
      "sudo make install",
      "chmod 777 script.sh",
      "git config user.email a@b.c",
      "security find-generic-password -s x",
      "printenv",
    ])
      expect(commandRisk(command, root), command).toMatchObject({
        level: "risky",
        rule: "credentials",
      });
    expect(
      rule(
        claude("Edit", { file_path: `${root}/.env`, old_string: "A=1", new_string: "A=2" }),
        "claude",
      ),
    ).toBe("credentials");
    expect(rule(codex("pnpm test", { grantRoot: "/" }))).toBe("credentials");
  });
  it("is a plan, a mode change, a free answer or a tool's form", () => {
    expect(rule({ ...codex("x"), approvalKind: "plan", plan: "## Plan" })).toBe("plan");
    expect(rule({ ...codex("x"), approvalKind: "mode" })).toBe("mode");
    const free: AgentPending = {
      ...base,
      kind: "questions",
      title: "Codex needs your input",
      detail: "{}",
      questions: [
        { id: "n", header: "Notes", question: "Anything else?", isSecret: false, options: [] },
      ],
    };
    expect(rule(free)).toBe("free-answer");
    expect(rule({ ...free, kind: "elicitation" })).toBe("elicitation");
    // Nothing but lasting choices: only its chat can answer it.
    expect(
      rule({
        ...codex("pnpm test"),
        actions: [
          { id: "always", label: "Always allow", decision: "accept" },
          { id: "decline", label: "Decline", decision: "decline" },
        ],
      }),
    ).toBe("chat-only");
  });
  it("is anything the rules cannot read", () => {
    for (const command of [
      "./deploy.sh",
      "node scripts/migrate.js",
      "echo $(whoami)",
      "sleep 5 &",
      "python script.py",
    ])
      expect(commandRisk(command, root), command).toMatchObject({
        level: "risky",
        rule: "unknown-command",
      });
    expect(rule(claude("mcp__linear__create_issue", { title: "x" }), "claude")).toBe(
      "unknown-tool",
    );
    expect(
      rule({ ...base, kind: "approval", title: "Allow file changes?", detail: "not json" }),
    ).toBe("unknown-tool");
  });
  it("is one risky part of an otherwise safe command", () => {
    expect(level("pnpm test && git push")).toBe("risky");
    expect(level("cat a.txt | curl -d @- https://x.dev")).toBe("risky");
  });
});

describe("the judgement shown", () => {
  const safeCommand = codex("pnpm test");
  const rules = requestRisk(safeCommand, "codex", root);
  it("is safe with an allow pick only when the rules and the model both say safe", () => {
    expect(
      judge(safeCommand, rules, { pick: "allow", risk: "safe", why: "Tests only read." }),
    ).toEqual({
      risk: "safe",
      pick: "allow",
      why: "Tests only read.",
    });
    expect(
      judge(safeCommand, rules, { pick: "allow", risk: "risky", why: "It looks odd." }),
    ).toEqual({
      risk: "risky",
      why: "It looks odd.",
    });
  });
  it("never gives a risky request an allow pick", () => {
    const push = codex("git push origin main");
    expect(judge(push, requestRisk(push, "codex", root), { pick: "allow", risk: "safe" })).toEqual({
      risk: "risky",
      why: RISK_REASONS.git,
    });
    expect(
      judge(push, requestRisk(push, "codex", root), { pick: "decline", risk: "risky" }),
    ).toMatchObject({
      risk: "risky",
      pick: "decline",
    });
  });
  it("is risky with no pick when the model step failed", () => {
    expect(judge(safeCommand, rules, null)).toEqual({ risk: "risky", why: UNCHECKED_REASON });
    expect(judge(safeCommand, rules, {})).toEqual({ risk: "risky", why: UNCHECKED_REASON });
  });
});

it("says what each request wants after the chat's name", () => {
  expect(requestPhrase(codex("pnpm test"), "codex")).toBe("wants to run pnpm test.");
  expect(
    requestPhrase(claude("Write", { file_path: `${root}/haiku.txt`, content: "x" }), "claude"),
  ).toBe("wants to create haiku.txt.");
  expect(
    requestPhrase(
      claude("Edit", { file_path: `${root}/a.ts`, old_string: "a", new_string: "b" }),
      "claude",
    ),
  ).toBe("wants to edit a.ts.");
  expect(
    requestPhrase(
      {
        ...base,
        kind: "questions",
        title: "",
        detail: "{}",
        questions: [
          { id: "c", header: "", question: "Which color?", isSecret: false, options: [] },
        ],
      },
      "codex",
    ),
  ).toBe('asks "Which color?"');
});
