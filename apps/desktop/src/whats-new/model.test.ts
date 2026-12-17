import { describe, expect, it } from "vitest";

import { hasFinishedOrBypassedSetup, parseSetupRecord } from "../setup/store";
import bundledHighlights from "./highlights.json";
import {
  acknowledgeUpdate,
  announcementMode,
  compareVersions,
  hasUnreadHighlights,
  highlightsSchema,
  recordLaunch,
  releaseStateSchema,
  selectHighlights,
} from "./model";

const card = (title: string) => ({ title, body: "An example release highlight." });

describe("desktop release announcements", () => {
  it("compares versions numerically and ignores build metadata", () => {
    expect(compareVersions("0.20.10", "0.20.9")).toBe(1);
    expect(compareVersions("1.0.0-rc.2", "1.0.0-rc.10")).toBe(-1);
    expect(compareVersions("1.0.0-rc.10", "1.0.0")).toBe(-1);
    expect(compareVersions("1.0.0+build-1", "1.0.0+build-2")).toBe(0);
  });

  it("reads the release bundle contract and allows an unknown preview", () => {
    expect(highlightsSchema.safeParse(bundledHighlights).success).toBe(true);
    expect(
      highlightsSchema.safeParse({ "1.0.0": [{ ...card("New"), demo: "future" }] }).success,
    ).toBe(true);
    expect(highlightsSchema.safeParse({ "bad-version": [card("New")] }).success).toBe(false);
  });

  it("selects the first three distinct cards across skipped versions, newest first", () => {
    const highlights = {
      "0.20.8": [card("Already installed")],
      "0.20.9": [card("Third"), card("Omitted")],
      "0.20.10": [card("First"), card("Second"), card("First")],
      "0.20.11": [card("Future")],
    };
    expect(selectHighlights(highlights, "0.20.10", "0.20.8")).toEqual([
      card("First"),
      card("Second"),
      card("Third"),
    ]);
    expect(selectHighlights(highlights, "0.20.9")).toEqual([card("Third"), card("Omitted")]);
  });

  it("seeds silently and does not offer an announcement on a downgrade or metadata change", () => {
    const first = recordLaunch(null, "0.20.9");
    expect(first).toEqual({ lastLaunchedVersion: "0.20.9" });
    expect(recordLaunch(first, "0.20.9")).toBe(first);
    expect(recordLaunch(first, "0.20.9", true)).toBe(first);
    expect(recordLaunch(first, "0.20.9+b")).not.toHaveProperty("announcement");
    expect(recordLaunch(first, "0.20.8")).not.toHaveProperty("announcement");
  });

  it("announces just the current release on an established device with no version record", () => {
    const current = "0.20.10";
    const legacy = releaseStateSchema.parse(
      JSON.parse(JSON.stringify(recordLaunch(null, current, true))),
    );
    expect(legacy.announcement).toEqual({ version: current, status: "pending" });
    const highlights = { "0.20.9": [card("Old")], [current]: [card("Current")] };
    const cards = selectHighlights(highlights, current, legacy.announcement?.from);
    expect(cards).toEqual([card("Current")]);
    expect(announcementMode(legacy.announcement, cards)).toBe("walkthrough");
    expect(announcementMode(legacy.announcement, [])).toBe("toast");
    expect(recordLaunch(acknowledgeUpdate(legacy, true), current, true).announcement?.status).toBe(
      "seen",
    );
  });

  it("announces on a device with an existing workspace even if it never recorded setup", () => {
    const setup = parseSetupRecord(null);
    const current = "0.20.10";
    const existing = recordLaunch(null, current, hasFinishedOrBypassedSetup(setup, true));
    const fresh = recordLaunch(null, current, hasFinishedOrBypassedSetup(setup, false));
    expect(existing.announcement).toEqual({ version: current, status: "pending" });
    expect(fresh).toEqual({ lastLaunchedVersion: current });
  });

  it("holds a pending announcement across launches and picks a modal or toast by the cards", () => {
    const upgraded = recordLaunch(recordLaunch(null, "0.20.8"), "0.20.9");
    expect(upgraded.announcement).toEqual({ from: "0.20.8", version: "0.20.9", status: "pending" });
    expect(recordLaunch(upgraded, "0.20.9")).toBe(upgraded);
    expect(recordLaunch(upgraded, "0.20.10").announcement?.from).toBe("0.20.8");
    expect(announcementMode(upgraded.announcement, [card("New")])).toBe("walkthrough");
    expect(announcementMode(upgraded.announcement, [])).toBe("toast");
  });

  it("keeps the unread range across upgrades, including the first tracked release on a legacy device", () => {
    const highlights = {
      "0.20.8": [card("Already installed")],
      "0.20.9": [card("New panes"), card("Another change")],
      "0.20.10": [card("New menu"), card("New search")],
    };
    const first = "0.20.9";
    const next = "0.20.10";
    const tracked = recordLaunch(recordLaunch(null, "0.20.8"), first);
    const legacy = recordLaunch(null, first, true);
    for (const state of [tracked, legacy]) {
      const pending = recordLaunch(state, next).announcement;
      expect(selectHighlights(highlights, next, pending?.from, pending?.includeFrom)).toEqual([
        card("New menu"),
        card("New search"),
        card("New panes"),
      ]);
      for (const viewed of [false, true]) {
        const acknowledged = recordLaunch(acknowledgeUpdate(state, viewed), next).announcement;
        expect(
          selectHighlights(highlights, next, acknowledged?.from, acknowledged?.includeFrom),
        ).toEqual([card("New menu"), card("New search")]);
      }
    }
  });

  it("dismisses the toast without reading it and does not reannounce a seen release", () => {
    const upgraded = recordLaunch(recordLaunch(null, "0.20.8"), "0.20.9");
    const dismissed = acknowledgeUpdate(upgraded, false);
    expect(dismissed.announcement?.status).toBe("toast-dismissed");
    expect(announcementMode(dismissed.announcement, [])).toBeNull();
    const viewed = acknowledgeUpdate(dismissed, true);
    expect(viewed.announcement?.status).toBe("seen");
    expect(viewed.seenVersion).toBe("0.20.9");
    expect(recordLaunch(recordLaunch(viewed, "0.20.8"), "0.20.9")).not.toHaveProperty(
      "announcement",
    );
  });

  it("only marks highlights unread when cards exist and the announcement is not seen", () => {
    const upgraded = recordLaunch(recordLaunch(null, "0.20.11"), "0.20.12");
    const dismissed = acknowledgeUpdate(upgraded, false);
    const viewed = acknowledgeUpdate(upgraded, true);
    expect(hasUnreadHighlights(upgraded.announcement, [])).toBe(false);
    expect(hasUnreadHighlights(dismissed.announcement, [])).toBe(false);
    expect(hasUnreadHighlights(upgraded.announcement, [card("New")])).toBe(true);
    expect(hasUnreadHighlights(dismissed.announcement, [card("New")])).toBe(true);
    expect(hasUnreadHighlights(viewed.announcement, [card("New")])).toBe(false);
    expect(hasUnreadHighlights(undefined, [card("New")])).toBe(false);
  });
});
