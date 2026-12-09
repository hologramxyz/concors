import { describe, expect, it } from "vitest";
import {
  breadcrumb,
  homeRelative,
  joinPath,
  parentPath,
  recentFolders,
  requestedPath,
  shortenPath,
} from "./folder-path";

describe("homeRelative", () => {
  it("writes the home folder and what is under it with ~", () => {
    expect(homeRelative("/Users/sam", "/Users/sam")).toBe("~");
    expect(homeRelative("/Users/sam/Documents/app", "/Users/sam")).toBe("~/Documents/app");
    expect(homeRelative("/Users/sam/Documents", "/Users/sam/")).toBe("~/Documents");
  });
  it("leaves other folders, and every folder before home is known, as they are", () => {
    expect(homeRelative("/Users/samantha/app", "/Users/sam")).toBe("/Users/samantha/app");
    expect(homeRelative("/srv/app", "/home/sam")).toBe("/srv/app");
    expect(homeRelative("/Users/sam/app", null)).toBe("/Users/sam/app");
  });
  it("handles a Windows home", () => {
    expect(homeRelative("C:\\Users\\sam\\app", "C:\\Users\\sam")).toBe("~\\app");
  });
});

describe("shortenPath", () => {
  it("takes whole folders out of the middle, keeping the first and the last", () => {
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 0)).toBe(
      "~/Documents/Holo Work/Concors/agent-sandbox",
    );
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 2)).toBe(
      "~/…/Concors/agent-sandbox",
    );
    expect(shortenPath("~/Documents/Holo Work/Concors/agent-sandbox", 9)).toBe("~/…/agent-sandbox");
    expect(shortenPath("/private/var/folders/x", 1)).toBe("/…/var/folders/x");
  });
  it("has nothing to take from a short path", () => {
    expect(shortenPath("~/app", 3)).toBe("~/app");
    expect(shortenPath("~", 1)).toBe("~");
  });
});

describe("edge cases", () => {
  it("writes a path in full when home is the root", () => {
    expect(homeRelative("/srv/app", "/")).toBe("/srv/app");
  });
  it("ignores a trailing separator", () => {
    expect(shortenPath("/a/b/c/d/", 2)).toBe("/…/c/d");
  });
});

describe("places and breadcrumb", () => {
  it("joins and splits folders", () => {
    expect(joinPath("/Users/sam", "Documents")).toBe("/Users/sam/Documents");
    expect(joinPath("C:\\Users\\sam", "Documents")).toBe("C:\\Users\\sam\\Documents");
    expect(parentPath("/Users/sam")).toBe("/Users");
    expect(parentPath("/Users")).toBe("/");
    expect(parentPath("/")).toBeNull();
    expect(parentPath("C:\\Users")).toBe("C:\\");
  });
  it("starts the breadcrumb at home when the folder is under it, else at the root", () => {
    expect(breadcrumb("/Users/sam/Documents/app", "/Users/sam")).toEqual([
      { label: "sam", directory: "/Users/sam" },
      { label: "Documents", directory: "/Users/sam/Documents" },
      { label: "app", directory: "/Users/sam/Documents/app" },
    ]);
    expect(breadcrumb("/srv/app", "/Users/sam").map((crumb) => crumb.label)).toEqual([
      "/",
      "srv",
      "app",
    ]);
  });
  it("offers the folders that held workspaces, newest first, without home or repeats", () => {
    expect(
      recentFolders(
        {
          projects: [
            { directory: "/Users/sam/code/a" },
            { directory: "/Users/sam/code/b" },
            { directory: "/Users/sam/notes" },
          ],
          closedProjects: [{ directory: "/Users/sam/work/old" }],
        },
        "/Users/sam",
      ),
    ).toEqual(["/Users/sam/work", "/Users/sam/code"]);
    expect(recentFolders(null, "/Users/sam")).toEqual([]);
  });
  it("knows where a typed path goes only when it says so in full", () => {
    expect(requestedPath("~", "/Users/sam")).toBe("/Users/sam");
    expect(requestedPath("~/Documents/", "/Users/sam")).toBe("/Users/sam/Documents");
    expect(requestedPath("/srv/app", null)).toBe("/srv/app");
    expect(requestedPath("project", "/Users/sam")).toBeNull();
  });
});
