import { expect, it } from "vitest";
import { missingUsageReason } from "./missing-usage";

it("names the machine that has the account but cannot be asked", () => {
  const idle = { name: "spare", holds: false, block: "outdated" as const };
  expect(missingUsageReason([idle, { name: "build", holds: true, block: "outdated" }])).toBe(
    "Update Concors on build to see usage",
  );
  expect(missingUsageReason([idle, { name: "build", holds: true, block: "offline" }])).toBe(
    "build is offline, so usage can't be read",
  );
});

it("asks to connect the account when no machine is known to have it", () => {
  const connect = "Connect this account to see session and weekly usage";
  expect(missingUsageReason([])).toBe(connect);
  expect(missingUsageReason([{ name: "spare", holds: false, block: "offline" }])).toBe(connect);
});
