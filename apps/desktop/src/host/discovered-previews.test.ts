import { describe, expect, it } from "vitest";
import type { MachineProcess } from "@concors/protocol";
import {
  chatPreviews,
  discoveredPreviews,
  previewUsage,
  withChatNames,
} from "./discovered-previews";

const process: MachineProcess = {
  id: "10:20",
  pid: 10,
  parentPid: 1,
  name: "Vite",
  directory: "/repo",
  projectId: null,
  cpuPercent: 1,
  memoryBytes: 100,
  state: "sleeping",
  ports: [5173, 5174],
  previews: [
    { port: 5173, protocol: "http" },
    { port: 5174, protocol: "https" },
  ],
  stopBlocked: null,
};

it("deduplicates shared ports and labels processes with multiple previews", () => {
  expect(
    discoveredPreviews([process, { ...process, id: "11:20", name: "Child" }], {
      previewUrl: (preview) => `${preview.protocol}://127.0.0.1:${preview.port}/`,
    }),
  ).toEqual([
    {
      id: "10:20:5173",
      name: "Vite :5173",
      port: 5173,
      preview: { port: 5173, protocol: "http" },
      url: "http://127.0.0.1:5173/",
      process,
    },
    {
      id: "10:20:5174",
      name: "Vite :5174",
      port: 5174,
      preview: { port: 5174, protocol: "https" },
      url: "https://127.0.0.1:5174/",
      process,
    },
  ]);
});

it("prefers the name a person or agent gave the preview", () => {
  const named = {
    ...process,
    previews: [{ port: 5173, protocol: "http" as const, name: "Landing" }],
  };
  expect(
    discoveredPreviews([named], { previewUrl: () => "http://127.0.0.1:5173/" }).map((p) => p.name),
  ).toEqual(["Landing"]);
});

it("omits listeners when the selected connection cannot route their previews", () => {
  expect(discoveredPreviews([process], { previewUrl: () => null })).toEqual([]);
});

it("says how long a preview's server has run and what it holds, swap included", () => {
  const now = Date.parse("2026-10-22T12:00:00Z");
  expect(
    previewUsage(
      { ...process, startedAt: now - 2 * 3_600_000, memoryBytes: 256 * 1024 ** 2, swapBytes: 0 },
      now,
    ),
  ).toEqual({ details: ["Running for 2 hours", "256.0 MiB of memory"], warning: null });
  // Older daemons send neither: nothing is guessed.
  expect(previewUsage({ ...process, memoryBytes: null }, now)).toEqual({
    details: [],
    warning: null,
  });
});

it("flags a preview left running for days or holding a lot of memory, and says which", () => {
  const now = Date.parse("2026-10-22T12:00:00Z");
  const day = 86_400_000;
  const old = previewUsage({ ...process, startedAt: now - 4 * day, memoryBytes: 1024 ** 2 }, now);
  expect(old.warning).toBe("Running for 4 days. Stop it if you no longer need it.");
  // Pushed into swap, a server's RAM looks small; what it holds still counts.
  const heavy = previewUsage(
    {
      ...process,
      startedAt: now - 3_600_000,
      memoryBytes: 40 * 1024 ** 2,
      swapBytes: 2 * 1024 ** 3,
    },
    now,
  );
  expect(heavy.details).toEqual(["Running for 1 hour", "2.0 GiB of memory (2.0 GiB in swap)"]);
  expect(heavy.warning).toBe(
    "Holding 2.0 GiB of memory, most of it in swap. Stop it if you no longer need it.",
  );
  expect(
    previewUsage(
      { ...process, startedAt: now - 22 * day, memoryBytes: 2 * 1024 ** 3, swapBytes: 0 },
      now,
    ).warning,
  ).toBe("Running for 22 days and holding 2.0 GiB of memory. Stop it if you no longer need it.");
});

describe("the previews Artifacts lists unpinned", () => {
  const PRICING = "11111111-1111-4111-8111-111111111111";
  const DOCS = "22222222-2222-4222-8222-222222222222";
  const HIDDEN = "33333333-3333-4333-8333-333333333333";
  const SUPERVISOR = "44444444-4444-4444-8444-444444444444";
  const listener = (id: string, name: string, previews: MachineProcess["previews"]) => ({
    ...process,
    id,
    name,
    ports: previews.map((preview) => preview.port),
    previews,
  });
  const items = discoveredPreviews(
    [
      listener("1:1", "node", [{ port: 3000, protocol: "http", sessionId: PRICING }]),
      listener("2:1", "node", [
        { port: 4000, protocol: "http", sessionId: DOCS, name: "Docs site" },
        { port: 4001, protocol: "http", sessionId: DOCS },
      ]),
      // Run by hand, or by another app on the computer: no chat to tie it to.
      listener("3:1", "python3", [{ port: 8000, protocol: "http" }]),
      listener("4:1", "postgres-ui", [{ port: 9000, protocol: "http" }]),
      // Started by a chat this person cannot see, or by the supervisor.
      listener("5:1", "node", [{ port: 5000, protocol: "http", sessionId: HIDDEN }]),
      listener("6:1", "node", [{ port: 6000, protocol: "http", sessionId: SUPERVISOR }]),
    ],
    { previewUrl: (preview) => `http://127.0.0.1:${preview.port}/` },
  );
  const chats = [
    { id: PRICING, projectId: "site", name: "claude", paneName: "Pricing page" },
    { id: DOCS, projectId: "docs", name: "Docs", tabName: "Docs chat" },
    { id: SUPERVISOR, projectId: "site", name: "Supervisor", supervisor: true as const },
  ];

  it("lists only servers a visible chat started, named by the agent or else by the chat", () => {
    expect(
      chatPreviews(withChatNames(items, chats), chats).map((item) => [item.port, item.name]),
    ).toEqual([
      [3000, "Pricing page"],
      [4000, "Docs site"],
      [4001, "Docs chat"],
    ]);
  });

  it("adds the port only when one chat runs several unnamed previews", () => {
    const two = discoveredPreviews(
      [
        listener("7:1", "node", [
          { port: 3000, protocol: "http", sessionId: PRICING },
          { port: 3001, protocol: "http", sessionId: PRICING },
        ]),
      ],
      { previewUrl: (preview) => `http://127.0.0.1:${preview.port}/` },
    );
    expect(withChatNames(two, chats).map((item) => item.name)).toEqual([
      "Pricing page :3000",
      "Pricing page :3001",
    ]);
    // Others keep their process's name, wherever they are listed.
    expect(withChatNames(items, chats).find((item) => item.port === 8000)?.name).toBe("python3");
  });

  it("on a workspace page, lists only that workspace's chats' servers", () => {
    expect(chatPreviews(items, chats, "docs").map((item) => item.port)).toEqual([4000, 4001]);
    expect(chatPreviews(items, chats, "elsewhere")).toEqual([]);
  });
});
