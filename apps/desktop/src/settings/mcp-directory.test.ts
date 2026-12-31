import { McpServerInputSchema } from "@concors/protocol";
import { expect, it } from "vitest";
import {
  directoryEntryForUrl,
  directoryServer,
  hasDirectoryEntry,
  MCP_DIRECTORY,
} from "./mcp-directory";

it("offers servers the machine accepts, each once, at secure addresses", () => {
  const names = MCP_DIRECTORY.map((entry) => entry.name);
  expect(new Set(names).size).toBe(names.length);
  for (const entry of MCP_DIRECTORY) {
    expect(McpServerInputSchema.safeParse(directoryServer(entry)).success, entry.name).toBe(true);
    expect(entry.url.startsWith("https://"), entry.name).toBe(true);
  }
});

it("knows a server is added by its name or by its address", () => {
  const linear = MCP_DIRECTORY.find((entry) => entry.name === "linear")!;
  expect(hasDirectoryEntry([], linear)).toBe(false);
  expect(hasDirectoryEntry([{ name: "linear" }], linear)).toBe(true);
  // Added by hand under another name, with a trailing slash.
  expect(
    hasDirectoryEntry([{ name: "work-linear", url: "https://MCP.linear.app/mcp/" }], linear),
  ).toBe(true);
});

it("recognizes the provider only by its endpoint, including a trailing slash", () => {
  for (const entry of MCP_DIRECTORY) {
    expect(directoryEntryForUrl(entry.url + "/")).toBe(entry);
  }
  expect(directoryEntryForUrl("https://example.org/linear")).toBeUndefined();
  expect(directoryEntryForUrl("https://mcp.linear.app/other")).toBeUndefined();
});
