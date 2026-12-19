import { expect, it } from "vitest";
import { connectionIndicator, formatMemory, usageSummary } from "./usage-display";

it("formats memory with explicit binary units", () => {
  expect(formatMemory(0)).toBe("0 B");
  expect(formatMemory(1024)).toBe("1.0 KiB");
  expect(formatMemory(1024 ** 2)).toBe("1.0 MiB");
  expect(formatMemory(1.5 * 1024 ** 3)).toBe("1.5 GiB");
});
it("distinguishes an unknown CPU reading from zero and warns at 90 percent", () => {
  const usage = {
    sampledAt: 1,
    cpuPercent: null,
    cpuCount: 4,
    memory: { usedBytes: 9, totalBytes: 10 },
  };
  expect(usageSummary(usage)).toMatchObject({
    cpu: "—",
    highCpu: false,
    highMemory: true,
    memoryPercent: "90%",
  });
  expect(usageSummary({ ...usage, cpuPercent: 0 }).cpu).toBe("0%");
  expect(usageSummary({ ...usage, cpuPercent: 89.9 }).highCpu).toBe(false);
  expect(usageSummary({ ...usage, cpuPercent: 90 }).highCpu).toBe(true);
});

it("marks the machine with the success mark online, the warning mark while (re)connecting and the danger mark when offline", () => {
  expect(connectionIndicator("ready", false)).toEqual({
    label: "Online",
    color: "bg-status-success-mark",
  });
  expect(connectionIndicator("disconnected", true).label).toBe("Reconnecting");
  expect(connectionIndicator("handshaking", false).color).toBe("bg-status-warning-mark");
  expect(connectionIndicator("disconnected", false)).toEqual({
    label: "Offline",
    color: "bg-status-danger-mark",
  });
  expect(connectionIndicator("error", false).label).toBe("Offline");
});
