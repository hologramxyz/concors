import { configDefaults, defineConfig } from "vitest/config";

const consoleSuite = "src/terminal/dispose-tree.test.ts";

export default defineConfig({
  test: {
    // Windows cleanup inventories all processes in the session. Run these checks before
    // other suites start and stop fixture processes that can disappear mid-inventory.
    ...(process.platform === "win32" && {
      projects: [
        {
          extends: true,
          test: { name: "console", include: [consoleSuite], sequence: { groupOrder: 0 } },
        },
        {
          extends: true,
          test: {
            name: "daemon",
            exclude: [...configDefaults.exclude, consoleSuite],
            sequence: { groupOrder: 1 },
          },
        },
      ],
    }),
    // The same reason, for a whole test: several start real shells, PTYs and fixture agents, and
    // a Windows runner has taken just over the default five seconds for them. Windows gets three
    // times longer: its runners wait for the disk on every SQLite commit, and tests that save a
    // hundred events or replay a chat have run 20 to 40 seconds there and under 2 elsewhere.
    testTimeout: process.platform === "win32" ? 60_000 : 20_000,
    expect: {
      // Most daemon tests wait on real processes: a shell, Node, a fixture agent finishing its turn.
      // expect.poll gives up after one second by default, which a slow CI runner does not always
      // meet; two tests failed a release that way. Waits that need longer still say so.
      poll: { timeout: 10_000 },
    },
  },
});
