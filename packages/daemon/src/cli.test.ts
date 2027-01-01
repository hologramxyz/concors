import { describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";

import { main, parseCli } from "./cli.ts";
import { startPreview } from "./hosting/session-host.ts";

vi.mock("node:fs", { spy: true });
vi.mock("./hosting/session-host.ts", { spy: true });
describe("parseCli", () => {
  it("parses --version", () => {
    expect(parseCli(["--version"]).version).toBe(true);
    expect(parseCli(["-v"]).version).toBe(true);
  });

  it("parses serve with options", () => {
    expect(
      parseCli(["serve", "--host", "0.0.0.0", "--port", "9000", "--log-level", "debug"]),
    ).toEqual({
      command: "serve",
      version: false,
      help: false,
      host: "0.0.0.0",
      port: "9000",
      logLevel: "debug",
      ephemeral: false,
      managedConfig: undefined,
    });
  });

  it("rejects unknown flags", () => {
    expect(() => parseCli(["serve", "--bogus"])).toThrow();
  });
});

it("parses managed config", () => {
  expect(parseCli(["serve", "--managed-config", "/etc/concors/daemon.json"]).managedConfig).toBe(
    "/etc/concors/daemon.json",
  );
});

it("requires a valid port and a command after -- to start a preview", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  try {
    expect(await main(["preview-start", "65536", "Site", "--", "node"])).toBe(2);
    expect(await main(["preview-start", "5173", "Site", "node"])).toBe(2);
    expect(await main(["preview-start", "5173", "Site", "--"])).toBe(2);
  } finally {
    error.mockRestore();
  }
});

it.runIf(process.platform === "linux")(
  "uses the managed service's data directory from SSH, unless overridden",
  async () => {
    vi.stubEnv("CONCORS_DATA_DIR", undefined);
    vi.stubEnv("CONCORS_PROFILE_ORIGIN", undefined);
    vi.stubEnv("CONCORS_PROFILE_USER", undefined);
    const exists = vi.mocked(existsSync);
    exists.mockImplementationOnce((path) => path === "/etc/concors/daemon.json");
    const start = vi.mocked(startPreview);
    start.mockResolvedValue({ status: 204 });
    const args = ["preview-start", "5173", "Site", "--", "node", "server.js"];
    try {
      expect(await main(args)).toBe(0);
      expect(start).toHaveBeenLastCalledWith(
        "/var/lib/concors",
        { port: 5173, protocol: "http" },
        expect.any(Object),
      );
      vi.stubEnv("CONCORS_DATA_DIR", "/explicit-data");
      expect(await main(args)).toBe(0);
      expect(start).toHaveBeenLastCalledWith(
        "/explicit-data",
        { port: 5173, protocol: "http" },
        expect.any(Object),
      );
    } finally {
      start.mockRestore();
      exists.mockRestore();
      vi.unstubAllEnvs();
    }
  },
);

it("uses the managed-config environment variable and gives the flag precedence", async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.stubEnv("CONCORS_DAEMON_MANAGED_CONFIG", "/missing/env-daemon.json");
  try {
    expect(await main(["serve"])).toBe(2);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining("/missing/env-daemon.json"));
    expect(await main(["serve", "--managed-config", "/missing/flag-daemon.json"])).toBe(2);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining("/missing/flag-daemon.json"));
    expect(await main(["serve", "--ephemeral"])).toBe(2);
    expect(error).toHaveBeenLastCalledWith(expect.stringContaining("cannot be combined"));
  } finally {
    vi.unstubAllEnvs();
    error.mockRestore();
  }
});
