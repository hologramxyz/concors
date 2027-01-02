import { describe, expect, it } from "vitest";
import { groupShape } from "./task-groups";

describe("groupShape", () => {
  it("counts inactive tasks on the header only while nothing else waits", () => {
    expect(groupShape({ list: true, status: "Needs you", rows: 0, inactive: 5 })).toMatchObject({
      folds: true,
      inactive: "header",
      caughtUp: false,
    });
    expect(groupShape({ list: true, status: "Needs you", rows: 2, inactive: 5 }).inactive).toBe(
      "line",
    );
    expect(groupShape({ list: true, status: "Needs you", rows: 2 }).inactive).toBeNull();
    // A board column cannot be pressed, so its inactive tasks stay behind the line.
    expect(groupShape({ list: false, status: "Needs you", rows: 0, inactive: 5 }).inactive).toBe(
      "line",
    );
  });

  it("makes an empty group a label and hides an empty In progress in the list", () => {
    expect(groupShape({ list: true, status: "Completed", rows: 0 })).toMatchObject({
      folds: false,
      hidden: false,
    });
    expect(groupShape({ list: true, status: "In progress", rows: 0 }).hidden).toBe(true);
    expect(groupShape({ list: true, status: "In progress", rows: 1 })).toMatchObject({
      folds: true,
      hidden: false,
    });
    // A board keeps its columns, and a column never folds.
    expect(groupShape({ list: false, status: "In progress", rows: 0 }).hidden).toBe(false);
    expect(groupShape({ list: false, status: "Completed", rows: 3 }).folds).toBe(false);
  });

  it("says caught up only when nothing waits, is inactive or is in progress", () => {
    expect(groupShape({ list: true, status: "Needs you", rows: 0 }).caughtUp).toBe(true);
    expect(groupShape({ list: true, status: "Needs you", rows: 0, busy: true }).caughtUp).toBe(
      false,
    );
    expect(groupShape({ list: true, status: "Needs you", rows: 0, inactive: 1 }).caughtUp).toBe(
      false,
    );
    expect(groupShape({ list: true, status: "Completed", rows: 0 }).caughtUp).toBe(false);
  });
});
