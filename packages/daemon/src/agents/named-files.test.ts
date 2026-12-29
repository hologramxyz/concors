import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { MAX_ATTACHMENT_READ_BYTES } from "@concors/protocol";
import { locateProjectFile } from "../files/locate.ts";
import { safeFileName } from "./attachments.ts";
import { isSecretPath, keepNamedFiles, namedFiles } from "./named-files.ts";

let root: string;
let outside: string;
let destination: string;

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "concors-named-")));
  outside = realpathSync(mkdtempSync(join(tmpdir(), "concors-named-outside-")));
  destination = mkdtempSync(join(tmpdir(), "concors-named-kept-"));
});
afterEach(() => {
  for (const path of [root, outside, destination]) rmSync(path, { recursive: true, force: true });
});

function file(path: string, text = "content") {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}
const keep = (markdown: string, edited: string[] = [], count = 8) =>
  keepNamedFiles(markdown, {
    directory: root,
    destination,
    count,
    edited,
    locate: (from, path, ms) => locateProjectFile(from, path, { ms }),
  });
const kept = ({ attachment }: Awaited<ReturnType<typeof keep>>[number]) =>
  readFileSync(join(destination, attachment.uploadId, safeFileName(attachment.name)), "utf8");

it("finds the files a reply names the way the chat links them", () => {
  expect(
    namedFiles(
      [
        "Saved to docs/plan.md:12 and `today-demo.html`, see [the notes](./notes/a.md).",
        "Not files: `pnpm test`, https://example.com/index.html, [docs](https://x.dev/a.md),",
        "[demo](attachment:demo.html), ![shot](shot.png), Node.js.",
        "```sh\ncat hidden.txt\n```",
      ].join("\n"),
    ),
  ).toEqual(["today-demo.html", "notes/a.md", "docs/plan.md"]);
});

it("keeps a named file as it was, so the link outlives the original", async () => {
  file(join(root, "docs/plan.md"), "first");
  const [copy] = await keep("Wrote docs/plan.md:3.");
  expect(copy).toMatchObject({ source: "file:docs/plan.md", attachment: { name: "plan.md" } });
  rmSync(join(root, "docs"), { recursive: true });
  expect(kept(copy!)).toBe("first");
});

it("only keeps an ambiguous name with one unambiguous edit", async () => {
  const a = join(root, "a/report.html");
  const b = join(root, "b/report.html");
  file(a, "intended");
  file(b, "different project");
  const text = "See `report.html`.";
  expect(await keep(text)).toEqual([]);
  expect(await keep(text, [a, b])).toEqual([]);
  const [copy] = await keep(text, [a, a]);
  expect(kept(copy!)).toBe("intended");
  rmSync(a);
  expect(await keep(text, [a])).toEqual([]);
});

it("keeps a bare name found deeper in the agent's folder, as opening its link would", async () => {
  file(join(root, "repos/app/demos/today-demo.html"), "<p>demo</p>");
  const [copy] = await keep("The demo is `today-demo.html`.");
  expect(copy).toMatchObject({
    source: "file:today-demo.html",
    attachment: { name: "today-demo.html", mime: "text/html" },
  });
  expect(kept(copy!)).toBe("<p>demo</p>");
});

// The chat does not link a Windows path written with backslashes, so there is no link to keep a
// copy for; these two name files by absolute path and run where such a path is a mention.
const absolute = it.skipIf(process.platform === "win32");

absolute(
  "keeps a file outside the agent's folder only when the agent's edit tool wrote it this turn",
  async () => {
    const report = join(outside, "report.html");
    file(report, "report");
    expect(await keep(`Saved ${report}.`)).toEqual([]);
    const [copy] = await keep(`Saved ${report}.`, [report]);
    expect(copy?.source).toBe(`file:${report}`);
    expect(kept(copy!)).toBe("report");
  },
);

it("does not follow a link out of the agent's folder", async () => {
  file(join(outside, "private.md"), "private");
  symlinkSync(join(outside, "private.md"), join(root, "notes.md"));
  symlinkSync(outside, join(root, "linked"));
  expect(await keep("See notes.md and linked/private.md and ../escape.md.")).toEqual([]);
});

it("never keeps what looks like a secret", async () => {
  for (const name of [
    ".env",
    ".env.local",
    "deploy.pem",
    "id_rsa",
    ".ssh/config.txt",
    "aws-credentials.json",
  ])
    file(join(root, name));
  expect(
    await keep("Updated .env.local, deploy.pem, .ssh/config.txt and aws-credentials.json.", [
      join(root, ".env"),
      join(root, "id_rsa"),
    ]),
  ).toEqual([]);
  expect(isSecretPath("/home/me/.aws/config")).toBe(true);
  expect(isSecretPath("src/token-list.ts")).toBe(true);
  expect(isSecretPath("src/environment.ts")).toBe(false);
  expect(isSecretPath("docs/keynote.md")).toBe(false);
});

it("stays within the size and count limits attachments have", async () => {
  file(join(root, "huge.log"), "x".repeat(MAX_ATTACHMENT_READ_BYTES + 1));
  for (const name of ["a.md", "b.md", "c.md"]) file(join(root, name));
  const copies = await keep("huge.log a.md b.md c.md", [], 2);
  expect(copies.map(({ source }) => source)).toEqual(["file:a.md", "file:b.md"]);
});

it("keeps the file at the exact path over a same-named edit elsewhere", async () => {
  file(join(root, "plan.md"), "root");
  file(join(root, "docs/plan.md"), "docs");
  const [copy] = await keep("See plan.md.", [join(root, "docs/plan.md")]);
  expect(kept(copy!)).toBe("root");
});

absolute("keeps a file in the agent's folder named by its absolute path", async () => {
  file(join(root, "out/report.md"), "report");
  const [copy] = await keep(`Wrote ${join(root, "out/report.md")}.`);
  expect(copy?.source).toBe(`file:${join(root, "out/report.md")}`);
  expect(kept(copy!)).toBe("report");
});

it("reads files that are where the reply says before searching for the rest", async () => {
  file(join(root, "a.md"), "first");
  file(join(root, "deep/b.md"), "b");
  const copies = await keepNamedFiles("See b.md and a.md.", {
    directory: root,
    destination,
    count: 8,
    edited: [],
    // A follow-up turn rewrites a.md while b.md is still being looked for.
    locate: async (from, path, ms) => {
      writeFileSync(join(root, "a.md"), "second");
      return locateProjectFile(from, path, { ms });
    },
  });
  expect(copies.map(kept)).toEqual(["b", "first"]);
});

it("writes nothing once the chat is gone", async () => {
  file(join(root, "a.md"), "a");
  const copies = await keepNamedFiles("See a.md.", {
    directory: root,
    destination,
    count: 8,
    edited: [],
    locate: async () => [],
    wanted: () => false,
  });
  expect(copies).toEqual([]);
  expect(existsSync(destination) ? readdirSync(destination) : []).toEqual([]);
});

it("keeps the first files named when there are more than the count limit", async () => {
  file(join(root, "a.md"), "a");
  file(join(root, "big.md"), "x".repeat(1024));
  file(join(root, "deep/late.md"), "late");
  const copies = await keepNamedFiles("See late.md, a.md and big.md.", {
    directory: root,
    destination,
    count: 2,
    edited: [],
    locate: (from, path, ms) => locateProjectFile(from, path, { ms }),
  });
  expect(copies.map(kept)).toEqual(["late", "a"]);
});

it("keeps an image as an image, so the chat can draw it", async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  mkdirSync(join(root, "shots"), { recursive: true });
  writeFileSync(join(root, "shots/home.png"), png);
  writeFileSync(join(root, "shots/photo.jpg"), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]));
  const copies = await keep("See shots/home.png and shots/photo.jpg.");
  expect(copies.map(({ attachment }) => attachment.mime)).toEqual(["image/png", "image/jpeg"]);
});

it("says which limit stopped a file, so its link can explain the missing copy", async () => {
  file(join(root, "huge.log"), "x".repeat(MAX_ATTACHMENT_READ_BYTES + 1));
  for (const name of ["a.md", "b.md", "c.md", ".env"]) file(join(root, name));
  const skipped: [string, string][] = [];
  const copies = await keepNamedFiles("huge.log a.md b.md c.md .env gone.md", {
    directory: root,
    destination,
    count: 2,
    edited: [],
    locate: (from, path, ms) => locateProjectFile(from, path, { ms }),
    skipped: (source, reason) => skipped.push([source, reason]),
  });
  expect(copies.map(({ source }) => source)).toEqual(["file:a.md", "file:b.md"]);
  // Not the secret and not the file that was never there: neither was stopped by a limit.
  expect(skipped).toEqual([
    ["file:huge.log", "size"],
    ["file:c.md", "count"],
  ]);
});
