import { describe, expect, it } from "vitest";
import type { AgentItem } from "@concors/protocol";
import {
  activityOutcome,
  onlyFailedCommands,
  activitySteps,
  commandLine,
  groupTurnActivity,
  isActivityStep,
  diffStat,
  exitCode,
  firstErrorLine,
  shellOutput,
  stepKind,
  stepSummary,
  stepTarget,
} from "./step-groups";
import { timelineView, type TimelineEntry } from "./thinking";

let n = 0;
const item = (extra: Partial<AgentItem>): AgentItem => ({
  id: `item-${++n}`,
  sessionId: "session",
  turnId: "turn",
  position: n,
  revision: 0,
  kind: "tool",
  title: "Tool",
  text: "",
  detail: "",
  status: "completed",
  createdAt: "2026-11-23T00:00:00.000Z",
  ...extra,
});
const command = (text: string, extra: Partial<AgentItem> = {}) =>
  item({ title: "Run command", text, presentation: { type: "shell", command: text }, ...extra });
const read = (path: string) =>
  item({
    title: "Read file",
    text: path,
    presentation: { type: "files", fileOperation: "read", files: [{ path, diff: "" }] },
  });
const edit = (path: string) =>
  item({
    title: "Edit files",
    text: "File changes",
    presentation: { type: "files", fileOperation: "edit", files: [{ path, diff: "+a" }] },
  });
/** Claude's Write, which says in its result whether the file was new. */
const write = (path: string, type: "create" | "update" = "create") =>
  item({
    title: "Edit files",
    text: "File changes",
    detail: JSON.stringify({
      changes: [{ path, diff: "+a" }],
      input: { file_path: path, content: "a" },
      output: { content: "ok", details: { type, filePath: path } },
    }),
    presentation: { type: "files", fileOperation: "edit", files: [{ path, diff: "+a" }] },
  });
/** Codex's file change, which marks each file it added. */
const patch = (changes: { path: string; kind: "add" | "update" }[]) =>
  item({
    title: "Edit files",
    text: "File changes",
    detail: JSON.stringify({
      changes: changes.map(({ path, kind }) => ({ path, kind: { type: kind }, diff: "+a" })),
    }),
    presentation: {
      type: "files",
      fileOperation: "edit",
      files: changes.map(({ path }) => ({ path, diff: "+a" })),
    },
  });
const web = (query: string) =>
  item({ title: "Search the web", text: query, presentation: { type: "search" } });
const grep = (query: string) =>
  item({ title: "Grep", text: query, presentation: { type: "search" } });
const mcp = (tool: string) =>
  item({ title: `github · ${tool}`, text: tool, presentation: { type: "mcp", input: "{}" } });
const thought = (text: string) =>
  item({ title: "Thinking", text, presentation: { type: "thinking" } });
const message = (kind: "user" | "assistant", turnId = "turn") =>
  item({ kind, title: kind, text: "hi", turnId });
const permission = (text = "Allow once") =>
  item({ kind: "system", title: "Permission", text, id: `response:${++n}` });

describe("turn activity", () => {
  const group = (items: AgentItem[], waiting = new Set<string>()) =>
    groupTurnActivity(activitySteps(timelineView(items), waiting));

  it("keeps a failed call and its retry together, without moving intervening messages", () => {
    const prompt = message("user");
    const before = command("pwd");
    const failed = command("pnpm test", { status: "failed", detail: "Exit code: 103" });
    const update = message("assistant");
    const retry = command("pnpm test", { status: "running" });
    const reply = message("assistant");
    const rows = group([prompt, before, failed, update, retry, reply]);
    expect(rows.map((row) => row.id)).toEqual([prompt.id, `activity:${before.id}`, reply.id]);
    expect(rows[1]?.activity?.map((row) => row.id)).toEqual([
      before.id,
      failed.id,
      update.id,
      retry.id,
    ]);
    expect(activityOutcome(rows[1]!.activity!).failure).toBe("1 command failed");
    expect(isActivityStep(rows[1]!.activity![2]!)).toBe(false);
    const done = group([prompt, before, failed, update, { ...retry, status: "completed" }, reply]);
    expect(done[1]?.id).toBe(rows[1]?.id);
    expect(activityOutcome(done[1]!.activity!)).toEqual({
      recovery: "1 retry succeeded",
      failure: undefined,
    });
  });

  it("reports proven retries alongside unresolved failures", () => {
    const failed = command("pnpm test", { status: "failed" });
    const other = command("pnpm lint", { status: "failed" });
    const result = (...steps: AgentItem[]) =>
      activityOutcome(activitySteps([failed, ...steps], new Set()));
    expect(result(other, command("pnpm test"))).toEqual({
      recovery: "1 retry succeeded",
      failure: "1 command failed",
    });
    expect(
      result({ ...failed, id: "again" }, other, command("pnpm test"), command("pnpm lint")),
    ).toEqual({ recovery: "2 retries succeeded", failure: undefined });
    for (const next of [
      command("pnpm test", { turnId: "another" }),
      command("pnpm test", {
        presentation: { type: "shell", command: "pnpm test", cwd: "/elsewhere" },
      }),
      command("pnpm test", { detail: "Exit code: 1" }),
      command("pnpm test", { status: "interrupted" }),
      command("pnpm build"),
      message("assistant"),
    ])
      expect(result(next)).toEqual({ recovery: undefined, failure: "1 command failed" });
  });

  it("leaves an open approval card and plan visible between folded calls", () => {
    const before = read("a.ts");
    const waiting = command("pnpm test", { status: "running" });
    const plan = item({ kind: "plan", title: "Plan" });
    const after = command("git status");
    const rows = group([before, waiting, plan, after, read("b.ts")], new Set([waiting.id]));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.activity?.map(isActivityStep)).toEqual([true, false, false, true, true]);
  });

  it("groups even one call, but keeps adjacent turns separate", () => {
    const first = command("pwd");
    const second = command("git status", { turnId: "next" });
    const rows = group([first, second]);
    expect(rows.map((row) => row.activity?.map((step) => step.id))).toEqual([
      [first.id],
      [second.id],
    ]);
  });

  it("keeps a Supervisor notice in order between calls from the same turn", () => {
    const before = command("pwd");
    const notice = item({ kind: "system", title: "Agent result", turnId: "watch" });
    const after = command("git status");
    const rows = group([before, notice, after]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.activity?.map(isActivityStep)).toEqual([true, false, true]);
  });

  it("counts failures by kind and leaves a declined command out of the count", () => {
    const failed = command("pnpm test", { status: "failed" });
    const failedRead = { ...read("a.ts"), status: "failed" as const };
    const declined = { ...failed, approval: "Declined", quiet: true as const };
    expect(activityOutcome(activitySteps([failed, failedRead], new Set())).failure).toBe(
      "2 steps failed",
    );
    expect(activityOutcome([declined]).failure).toBeUndefined();
  });
});

describe("approvals", () => {
  const marks = (rows: ReturnType<typeof activitySteps>) =>
    rows.map((row) => [row.title, row.approval ?? null]);

  it("shows each granted permission on the call it was for, in the order the calls asked", () => {
    // As Claude saves them: each answer after its call, two calls of one message answered in turn.
    const rows = activitySteps(
      [
        message("user"),
        command("node --test", { status: "failed" }),
        permission(),
        message("assistant"),
        read("a.js"),
        read("a.test.js"),
        edit("a.js"),
        command("node --test"),
        permission(),
        permission("Allow for this session"),
        message("assistant"),
      ],
      new Set(),
    );
    expect(rows.some((row) => row.title === "Permission")).toBe(false);
    expect(marks(rows)).toEqual([
      ["user", null],
      ["Run command", "Allowed once"],
      ["assistant", null],
      ["Read file", null],
      ["Read file", null],
      ["Edit files", "Allowed once"],
      ["Run command", "Allowed for this session"],
      ["assistant", null],
    ]);
  });

  it("gives an answer no earlier call could have asked for to the next step", () => {
    const rows = activitySteps(
      [read("a.ts"), permission(), read("b.ts"), command("ls")],
      new Set(),
    );
    expect(marks(rows)).toEqual([
      ["Read file", null],
      ["Read file", "Allowed once"],
      ["Run command", null],
    ]);
  });

  it("shows a declined permission on its step, beside one allowed", () => {
    for (const text of ["Decline", "Dismissed"]) {
      const declined = permission(text);
      const rows = activitySteps(
        [command("a"), declined, command("b"), permission(), command("c")],
        new Set(),
      );
      expect(rows.map((row) => row.id)).not.toContain(declined.id);
      expect(marks(rows)).toEqual([
        ["Run command", "Declined"],
        ["Run command", "Allowed once"],
        ["Run command", null],
      ]);
    }
  });

  it("keeps a cancelled turn's answer as a line", () => {
    const cancelled = permission("Turn canceled");
    const rows = activitySteps([command("a"), cancelled, command("b")], new Set());
    expect(rows.map((row) => row.id)).toContain(cancelled.id);
  });

  it("does not let a granted permission split a run", () => {
    const rows = activitySteps([command("a"), permission(), command("b"), permission()], new Set());
    expect(rows.map((step) => step.approval)).toEqual(["Allowed once", "Allowed once"]);
  });
});

describe("step kind", () => {
  it("calls a step a creation only when every file in it is new", () => {
    expect(stepKind(write("a.js"))).toBe("create");
    expect(stepKind(patch([{ path: "a.js", kind: "add" }]))).toBe("create");
    expect(
      stepKind(
        patch([
          { path: "a.js", kind: "add" },
          { path: "b.js", kind: "update" },
        ]),
      ),
    ).toBe("edit");
    expect(stepKind(write("a.js", "update"))).toBe("edit");
    expect(stepKind({ ...write("a.js"), detail: '{"output": {"details": {"type": "cre' })).toBe(
      "edit",
    );
  });
});

describe("tool details", () => {
  it("counts a diff's added and removed lines, not its headers", () => {
    expect(diffStat("--- a\n+++ b\n-old\n+new\n+more\n context")).toEqual({ added: 2, removed: 1 });
  });

  it("finds the line of a failure that says what went wrong", () => {
    const failed = command("pnpm test", {
      status: "failed",
      detail: "/repo\n ✓ one\n × retries after a drop\nExit code: 1",
      presentation: { type: "shell", command: "pnpm test", cwd: "/repo", exitCode: 1 },
    });
    expect(firstErrorLine(failed)).toBe("× retries after a drop");
    const crashed = command("x", {
      detail: "/repo\nsegfault\nExit code: 139",
      presentation: { type: "shell", command: "x", cwd: "/repo", exitCode: 139 },
    });
    expect(firstErrorLine(crashed)).toBe("segfault");
  });

  it("prefers a test's assertion over the runner's totals", () => {
    // node --test, as the daemon saved it from a Claude chat: exit code first, no folder.
    const nodeTest = command("node --test math.test.js", {
      status: "failed",
      detail: [
        "Exit code 1",
        "✖ add adds two numbers (0.659916ms)",
        "ℹ tests 1",
        "ℹ pass 0",
        "ℹ fail 1",
        "",
        "✖ failing tests:",
        "",
        "test at math.test.js:5:1",
        "✖ add adds two numbers (0.659916ms)",
        "  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
        "  ",
        "  -1 !== 5",
        "      at TestContext.<anonymous> (/tmp/math.test.js:6:10)",
      ].join("\n"),
    });
    // The assertion's first line only introduces the values, so they are read with it.
    expect(firstErrorLine(nodeTest)).toBe("Expected values to be strictly equal: -1 !== 5");
    const tap = command("node --test --test-reporter=tap", {
      status: "failed",
      detail: "# tests 1\n# fail 1\nnot ok 1 - add\n  error: 'Expected values to be equal'",
    });
    expect(firstErrorLine(tap)).toBe("error: 'Expected values to be equal'");
    const build = command("pnpm build", {
      status: "failed",
      detail: "> build\nsrc/a.ts(3,1): error TS1005: ';' wanted.\nFound 1 error.",
    });
    expect(firstErrorLine(build)).toBe("src/a.ts(3,1): error TS1005: ';' wanted.");
  });

  it("prefers a program's complaint over a listing it printed first", () => {
    const listed = command("ls -la concors-test; cat concors-test/package.json", {
      status: "failed",
      detail: [
        "Exit code 1",
        "total 16",
        "drwxr-xr-x@  4 me  staff  128 Nov 23 10:02 .",
        "drwxr-xr-x@ 12 me  staff  384 Nov 23 10:01 ..",
        "-rw-r--r--@  1 me  staff  120 Nov 23 10:02 math.js",
        "-rw-r--r--@  1 me  staff  210 Nov 23 10:02 math.test.js",
        "cat: concors-test/package.json: No such file or directory",
      ].join("\n"),
    });
    expect(firstErrorLine(listed)).toBe(
      "cat: concors-test/package.json: No such file or directory",
    );
    const missing = command("cat package.json", {
      status: "failed",
      detail: "Exit code 1\ncat: package.json: No such file or directory",
    });
    expect(firstErrorLine(missing)).toBe("cat: package.json: No such file or directory");
    const empty = command("ls -la empty", { status: "failed", detail: "Exit code 1\ntotal 0" });
    expect(firstErrorLine(empty)).toBe("");
  });

  it("reads a line that ends in a colon with the one after it", () => {
    const thrown = command("node a.js", {
      status: "failed",
      detail: "Exit code 1\nError: config is missing these keys:\n  apiUrl\n    at load (a.js:3:9)",
    });
    expect(firstErrorLine(thrown)).toBe("Error: config is missing these keys: apiUrl");
  });

  it("reads a failed command's exit code from its output when the daemon gave none", () => {
    expect(exitCode(command("x", { detail: "Exit code 1\nboom" }))).toBe(1);
    expect(exitCode(command("x", { detail: "/repo\nboom\nExit code: 2" }))).toBe(2);
    expect(
      exitCode(command("x", { presentation: { type: "shell", command: "x", exitCode: 3 } })),
    ).toBe(3);
    expect(exitCode(command("x", { detail: "boom" }))).toBeUndefined();
  });

  it("leaves the exit code out of a command's opened output, which the step's line shows", () => {
    expect(shellOutput("Exit code 1\n✖ failing tests:\n\n  -1 !== 5")).toBe(
      "✖ failing tests:\n\n  -1 !== 5",
    );
    expect(shellOutput("/repo\nboom\nExit code: 2")).toBe("/repo\nboom");
    // Only the agent's own first or last line: output that mentions an exit code keeps it.
    expect(shellOutput("a\nExit code 3\nb")).toBe("a\nExit code 3\nb");
    expect(shellOutput("Exit code 0")).toBe("");
  });

  it("shows a command's first line, marking that more follow", () => {
    expect(commandLine("pnpm test")).toBe("pnpm test");
    expect(commandLine("cat > a.js <<'EOF'\nconst a = 1;\nEOF")).toBe("cat > a.js <<'EOF' …");
  });
});

describe("stepTarget", () => {
  it("shows the command in the row, shortening scripts to their first line", () => {
    const git = item({
      title: "Run command",
      text: "git fetch -q origin $(git ls-remote origin refs/heads/main)",
      presentation: { type: "shell", command: "git fetch -q origin $(git ls-remote origin)" },
    });
    expect(stepTarget(git, "command")).toBe("git fetch -q origin $(git ls-remote origin)");
    const script = item({
      text: "export PATH=$HOME/.bun/bin:$PATH TMPDIR=/dev/shm\nbun test",
      status: "failed",
      presentation: { type: "shell", command: "export PATH=$HOME/.bun/bin:$PATH\nbun test" },
    });
    expect(stepTarget(script, "command")).toBe("export PATH=$HOME/.bun/bin:$PATH …");
  });

  it("keeps the words other steps already read in", () => {
    const read = item({
      text: "/w/src/app.ts",
      presentation: {
        type: "files",
        fileOperation: "read",
        files: [{ path: "/w/src/app.ts", diff: "" }],
      },
    });
    expect(stepTarget(read, "read", (path) => path.replace("/w/", ""))).toBe("src/app.ts");
    expect(stepTarget(item({ text: "vitest config" }), "search")).toBe("vitest config");
    expect(stepTarget(item({ title: "mcp__github__create_issue" }), "tool")).toBe("Create issue");
  });
});

describe("stepSummary", () => {
  it("names each kind when there are up to three", () => {
    expect(stepSummary([command("a"), command("b")])).toBe("Ran 2 commands");
    expect(stepSummary([command("a"), edit("x.ts"), edit("y.ts")])).toBe(
      "Ran 1 command and edited 2 files",
    );
    expect(
      stepSummary([read("a.ts"), read("b.ts"), edit("a.ts"), edit("b.ts"), web("q"), web("r")]),
    ).toBe("Read 2 files, edited 2 files and searched the web 2 times");
    expect(stepSummary([mcp("search_issues"), grep("fetch(")])).toBe(
      "Used 1 tool and searched the code 1 time",
    );
  });

  it("names the two largest of more than three kinds and counts the rest", () => {
    const steps = [
      mcp("a"),
      command("ls"),
      read("a.ts"),
      edit("x.ts"),
      edit("y.ts"),
      web("q"),
      web("r"),
    ];
    expect(stepSummary(steps)).toBe("Edited 2 files, searched the web 2 times and 3 more");
  });

  it("leaves out an edit that failed or was stopped", () => {
    const stopped = { ...edit("a.js"), status: "interrupted" as const };
    const failed = { ...write("b.js"), status: "failed" as const };
    expect(stepSummary([stopped, failed, edit("c.js")])).toBe("Edited 1 file");
    expect(stepSummary([stopped, failed])).toBe("");
  });

  it("says a new file was created when the agent reported it", () => {
    expect(stepSummary([write("a.js"), write("b.js")])).toBe("Created 2 files");
    expect(stepSummary([write("a.js"), edit("b.js")])).toBe("Created 1 file and edited 1 file");
    expect(
      stepSummary([
        patch([
          { path: "a.js", kind: "add" },
          { path: "b.js", kind: "update" },
        ]),
      ]),
    ).toBe("Created 1 file and edited 1 file");
    // Overwriting a file that was there, or an agent that does not say, still reads as an edit.
    expect(stepSummary([write("a.js", "update"), edit("b.js")])).toBe("Edited 2 files");
  });

  it("counts a file the run created as created, even after edits to it", () => {
    expect(stepSummary([write("a.js"), edit("a.js"), edit("b.js")])).toBe(
      "Created 1 file and edited 1 file",
    );
  });

  it("calls a step a creation only when every file in it is new", () => {
    expect(stepKind(write("a.js"))).toBe("create");
    expect(stepKind(patch([{ path: "a.js", kind: "add" }]))).toBe("create");
    expect(
      stepKind(
        patch([
          { path: "a.js", kind: "add" },
          { path: "b.js", kind: "update" },
        ]),
      ),
    ).toBe("edit");
    expect(stepKind(write("a.js", "update"))).toBe("edit");
    expect(stepKind({ ...write("a.js"), detail: '{"output": {"details": {"type": "cre' })).toBe(
      "edit",
    );
  });

  it("counts a file once however often it is touched, and skips reasoning", () => {
    expect(stepSummary([edit("a.ts"), edit("a.ts"), thought("**x**"), read("a.ts")])).toBe(
      "Read 1 file and edited 1 file",
    );
  });
});

describe("what an activity row says", () => {
  const rows = (items: AgentItem[], waiting = new Set<string>()) =>
    groupTurnActivity(activitySteps(timelineView(items), waiting)).flatMap((row) =>
      row.activity ? [row.activity] : [],
    );
  const said = (activity: TimelineEntry[] | undefined) => stepSummary(activity ?? []);

  it("says every call a run sums", () => {
    const ten = Array.from({ length: 10 }, (_, i) => command(`ls ${i}`));
    expect(rows([message("user"), ...ten]).map(said)).toEqual(["Ran 10 commands"]);
  });

  it("covers every run the row opens to, and nothing outside it", () => {
    const split = [
      message("user"),
      command("rg --files"),
      message("assistant"),
      command("ls"),
      read("a.ts"),
    ];
    const next = [
      message("user", "next"),
      { ...thought("Looking"), turnId: "next" },
      command("ls", { turnId: "next" }),
    ];
    expect(rows([...split, ...next]).map(said)).toEqual([
      "Ran 2 commands and read 1 file",
      "Ran 1 command",
    ]);
  });

  it("shows no row for a turn that has only thought so far", () => {
    const turn = [message("user"), thought("Looking"), thought("Still looking")];
    expect(rows(turn)).toEqual([]);
    expect(rows([...turn, command("ls")]).map((activity) => activity.length)).toEqual([2]);
  });

  it("only grows while a turn runs, through a call that waits on an answer", () => {
    const turn = [message("user"), thought("Looking"), command("ls")];
    const labels: string[] = [];
    const step = (waiting?: Set<string>) => labels.push(said(rows(turn, waiting)[0]));
    step();
    turn.push(command("pwd"));
    step();
    const asked = command("rm -rf build", { status: "running" });
    turn.push(asked);
    step();
    step(new Set([asked.id]));
    turn.push(permission());
    step();
    turn.push(message("assistant"), read("a.ts"));
    step();
    expect(labels).toEqual([
      "Ran 1 command",
      "Ran 2 commands",
      "Ran 3 commands",
      "Ran 3 commands",
      "Ran 3 commands",
      "Ran 3 commands and read 1 file",
    ]);
  });

  it("keeps a turn's first call while it waits on an answer", () => {
    const first = command("rm -rf build", { status: "running" });
    const turn = [message("user"), first];
    expect(said(rows(turn)[0])).toBe("Ran 1 command");
    expect(said(rows(turn, new Set([first.id]))[0])).toBe("Ran 1 command");
    turn.push(command("ls"));
    expect(said(rows(turn, new Set([first.id]))[0])).toBe("Ran 2 commands");
  });
});

describe("onlyFailedCommands", () => {
  const failed = (text: string) => command(text, { status: "failed", detail: "Exit code: 1" });
  it("holds when every call is a command and each one failed", () => {
    expect(onlyFailedCommands([failed("pnpm test")])).toBe(true);
    expect(onlyFailedCommands([thought("Looking"), failed("pnpm test"), failed("pnpm lint")])).toBe(
      true,
    );
  });
  it("does not hold for a command that passed, another kind of call, or none", () => {
    expect(onlyFailedCommands([failed("pnpm test"), command("pnpm lint")])).toBe(false);
    expect(onlyFailedCommands([failed("pnpm test"), read("a.ts")])).toBe(false);
    expect(onlyFailedCommands([thought("Looking")])).toBe(false);
  });
});
