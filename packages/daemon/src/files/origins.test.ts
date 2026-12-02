import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MAX_ARTIFACT_ORIGINS } from "@concors/protocol";
import { ArtifactOrigins } from "./origins.ts";

const P = "00000000-0000-4000-8000-000000000010";
const A = "00000000-0000-4000-8000-000000000011";
const B = "00000000-0000-4000-8000-000000000012";

it("remembers the chat that last wrote each file, newest first, across restarts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "concors-origins-"));
  try {
    const path = join(directory, "artifact-origins.json");
    const origins = new ArtifactOrigins(path);
    origins.record(A, P, ["docs/plan.md", "./data.csv"], new Date("2026-12-01T00:00:00Z"));
    origins.record(B, P, ["docs/plan.md"], new Date("2026-12-01T01:00:00Z"));
    expect(origins.list().map((origin) => [origin.path, origin.sessionId])).toEqual([
      ["docs/plan.md", B],
      ["data.csv", A],
    ]);
    origins.flush();
    expect(new ArtifactOrigins(path).list()).toEqual(origins.list());
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

it("forgets the oldest past its limit", () => {
  const origins = new ArtifactOrigins(null);
  for (let index = 0; index <= MAX_ARTIFACT_ORIGINS; index++)
    origins.record(A, P, [`file-${index}.md`]);
  expect(origins.list()[0]?.path).toBe(`file-${MAX_ARTIFACT_ORIGINS}.md`);
  expect(origins.list().some((origin) => origin.path === "file-0.md")).toBe(false);
});
