import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forkSession } from "@anthropic-ai/claude-agent-sdk";
import { afterEach, expect, it } from "vitest";
import { claudeStore } from "./claude-store.ts";
import { claudeTranscript, forkClaudeTranscript } from "./claude-fork.ts";

const directories: string[] = [];
afterEach(async () => {
  await Promise.all(directories.map((path) => rm(path, { recursive: true, force: true })));
  directories.length = 0;
});

const session = "4b8686b9-7634-432b-b0a8-91460c0dcb15";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = (n: number) => `2026-12-06T12:00:${String(n).padStart(2, "0")}.000Z`;
const message = (n: number, parent: number | null, type: string, extra: object = {}) => ({
  type,
  uuid: id(n),
  parentUuid: parent === null ? null : id(parent),
  sessionId: session,
  isSidechain: false,
  timestamp: at(n),
  cwd: "/work/app",
  ...(type === "user" || type === "assistant"
    ? { message: { role: type, content: [{ type: "text", text: `message ${n}` }] } }
    : {}),
  ...extra,
});

/** Two turns with the entries a real transcript carries between and around the messages. */
const transcript = [
  { type: "file-history-snapshot", messageId: id(1), snapshot: {} },
  message(1, null, "user"),
  message(2, 1, "progress", { data: { type: "hook" } }),
  message(3, 2, "assistant"),
  message(4, 3, "assistant", { isSidechain: true, agentName: "explorer" }),
  message(5, 3, "system", { subtype: "model_refusal_fallback", logicalParentUuid: id(1) }),
  { type: "content-replacement", sessionId: session, replacements: [{ id: "r1" }] },
  { type: "ai-title", sessionId: session, aiTitle: "Composer wraps" },
  message(6, 5, "user", { slug: "word-cloud", teamName: "core" }),
  message(7, 6, "attachment", { attachment: { type: "file" } }),
  message(8, 7, "assistant"),
  { type: "custom-title", sessionId: session, customTitle: "Fix the composer" },
];

async function account() {
  const directory = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-fork-")));
  // A real folder, so the SDK finds the project under the same name on every platform.
  const cwd = await realpath(await mkdtemp(join(tmpdir(), "concors-claude-project-")));
  directories.push(directory, cwd);
  const project = join(directory, "projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"));
  await mkdir(project, { recursive: true });
  await writeFile(
    join(project, `${session}.jsonl`),
    transcript.map((entry) => JSON.stringify(entry)).join("\n") + "\nnot json",
  );
  return { directory, cwd, project };
}

/** A fork with its fresh UUIDs and its own timestamp named by their place, so two compare. */
async function shape(project: string, forked: string) {
  const text = await readFile(join(project, `${forked}.jsonl`), "utf8");
  const names = new Map<string, string>([[forked, "fork"]]);
  return text
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .map(
      (entry) =>
        JSON.parse(
          JSON.stringify(entry, (key, value: unknown) => {
            if (typeof value !== "string") return value;
            if (
              key === "timestamp" &&
              !transcript.some((e) => "timestamp" in e && e.timestamp === value)
            )
              return "now";
            if (!/^[0-9a-f-]{36}$/.test(value) || value === session || value.startsWith("00000000"))
              return value;
            if (!names.has(value)) names.set(value, `new-${names.size}`);
            return names.get(value);
          }),
        ) as unknown,
    );
}

it("forks a transcript line by line into what the SDK's own fork writes", async () => {
  const { directory, cwd, project } = await account();
  const sdk = await forkSession(session, { dir: cwd, sessionStore: claudeStore(directory) });
  const source = await claudeTranscript(directory, session);
  expect(source?.size).toBe((await stat(join(project, `${session}.jsonl`))).size);
  const streamed = await forkClaudeTranscript(source!, session);

  expect(await shape(project, streamed)).toEqual(await shape(project, sdk.sessionId));
});

it("forks before a prompt to where the SDK's fork ends for the message ahead of it", async () => {
  const { directory, cwd, project } = await account();
  const sdk = await forkSession(session, {
    dir: cwd,
    // What the provider hands the SDK: the message ahead of the prompt in its chain.
    upToMessageId: id(3),
    sessionStore: claudeStore(directory),
  });
  const streamed = await forkClaudeTranscript(
    (await claudeTranscript(directory, session))!,
    session,
    id(6),
  );

  const forked = await shape(project, streamed);
  expect(forked).toEqual(await shape(project, sdk.sessionId));
  expect(JSON.stringify(forked)).not.toContain("message 6");
});

it("names a point the transcript no longer has, and leaves no fork behind", async () => {
  const { directory, project } = await account();
  const source = (await claudeTranscript(directory, session))!;
  await expect(forkClaudeTranscript(source, session, id(99))).rejects.toThrow(
    "Claude Code no longer has that point in its transcript",
  );
  const { readdir } = await import("node:fs/promises");
  expect(await readdir(project)).toEqual([`${session}.jsonl`]);
  expect(await claudeTranscript(directory, "missing")).toBeNull();
});
