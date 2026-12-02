import { describe, expect, it, vi } from "vitest";
import { PageEditing } from "./editing.ts";

const P = "00000000-0000-4000-8000-000000000010";
const page = { projectId: P, path: "docs/plan.md" };
const TONG = { id: "u-tong", name: "Tong", owner: true as const };
const LOCAL = { id: "local", name: "", owner: true as const };
const SIMONE = { id: "u-simone", name: "Simone" };

describe("page editing", () => {
  it("lets one person edit a page at a time, and says who", () => {
    const changed = vi.fn();
    const editing = new PageEditing(changed);
    expect(editing.claim(page, SIMONE, "c1")).toEqual({ ok: true });
    expect(changed).toHaveBeenCalledTimes(1);
    const refused = editing.claim({ ...page, path: "./docs/plan.md" }, TONG, "c2");
    expect(refused).toMatchObject({ ok: false, holder: { person: SIMONE } });
    expect(editing.heldByOther(page, TONG)?.person).toEqual(SIMONE);
    expect(editing.heldByOther(page, SIMONE)).toBeUndefined();
    // Another page is free, and so is the same path in another folder of the workspace.
    expect(editing.claim({ ...page, path: "docs/other.md" }, TONG, "c2")).toEqual({ ok: true });
    expect(editing.claim({ ...page, directory: "/srv/docs" }, TONG, "c2")).toEqual({ ok: true });
    editing.close();
  });

  it("treats the owner as one person on every connection", () => {
    const editing = new PageEditing(() => undefined);
    editing.claim(page, LOCAL, "app");
    expect(editing.heldByOther(page, TONG)).toBeUndefined();
    expect(editing.claim(page, TONG, "phone")).toEqual({ ok: true });
    editing.close();
  });

  it("frees a page when its editor stops, disconnects or stops renewing", () => {
    let now = 1_000;
    const editing = new PageEditing(() => undefined, { leaseMs: 45_000, now: () => now });
    editing.claim(page, SIMONE, "c1");
    editing.release(page, TONG);
    expect(editing.list()).toHaveLength(1);
    editing.release(page, SIMONE);
    expect(editing.list()).toHaveLength(0);

    editing.claim(page, SIMONE, "c1");
    editing.releaseConnection("c1");
    expect(editing.heldByOther(page, TONG)).toBeUndefined();

    editing.claim(page, SIMONE, "c1");
    now += 30_000;
    editing.claim(page, SIMONE, "c1");
    now += 30_000;
    expect(editing.heldByOther(page, TONG)?.person).toEqual(SIMONE);
    now += 20_000;
    expect(editing.heldByOther(page, TONG)).toBeUndefined();
    editing.close();
  });
});
