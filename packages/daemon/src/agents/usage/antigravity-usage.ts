import { z } from "zod";
import type { AgentBilling, AgentPlanUsage, AgentUsageWindow } from "@concors/protocol";
import { killTree } from "../../host/kill-tree.ts";
import type { launch } from "../providers/launch.ts";
import {
  ANTIGRAVITY_API_KEY,
  ANTIGRAVITY_API_KEY_BILLING,
  ANTIGRAVITY_SUBSCRIPTION_BILLING,
} from "./billing.ts";

/**
 * Antigravity's quota, as `agy usage --json` reports it: groups of models ("Gemini Models"), each
 * sharing one or more limits ("Weekly Limit Remaining") given as the fraction left.
 */
const Report = z.object({
  status: z.string().optional(),
  response: z.string().optional(),
  command: z
    .object({
      data: z
        .object({
          groups: z
            .array(
              z.object({
                name: z.string(),
                buckets: z.array(
                  z.object({
                    id: z.string(),
                    name: z.string(),
                    window: z.string().optional(),
                    remaining_fraction: z.number(),
                    reset_time: z.string().optional(),
                  }),
                ),
              }),
            )
            .default([]),
        })
        .optional(),
    })
    .optional(),
});

const WINDOWS: Record<string, string> = {
  hourly: "Hourly",
  daily: "Daily",
  weekly: "Weekly",
  monthly: "Monthly",
};

/** Maps one report. Groups are named after the bar only when there is more than one. */
export function readAntigravityPlanUsage(body: unknown, now = Date.now()): AgentPlanUsage {
  const parsed = Report.safeParse(body);
  const groups = parsed.success ? (parsed.data.command?.data?.groups ?? []) : [];
  if (!parsed.success || parsed.data.status !== "SUCCESS")
    return {
      provider: "antigravity",
      status: "error",
      planLabel: null,
      message: "Antigravity did not report its usage.",
      windows: [],
      fetchedAt: now,
    };
  const windows: AgentUsageWindow[] = groups.flatMap((group) =>
    group.buckets.map((bucket) => {
      const label = WINDOWS[bucket.window ?? ""] ?? bucket.name.replace(/ Remaining$/, "");
      const model = group.name.replace(/ Models?$/, "");
      const left = Math.min(1, Math.max(0, bucket.remaining_fraction));
      const resets = bucket.reset_time ? new Date(bucket.reset_time) : null;
      return {
        id: bucket.id.slice(0, 80),
        label: (groups.length > 1 ? `${label} · ${model}` : label).slice(0, 80),
        usedPercent: Math.round((1 - left) * 1000) / 10,
        resetsAt: resets && !Number.isNaN(resets.getTime()) ? resets.toISOString() : null,
      };
    }),
  );
  return {
    provider: "antigravity",
    status: "available",
    planLabel: null,
    message: null,
    windows: windows.slice(0, 12),
    fetchedAt: now,
  };
}

/** What `agy usage --json` printed, read as its quota and what the account pays with. */
export function readAntigravityReport(
  output: string,
  now = Date.now(),
): { usage: AgentPlanUsage; billing: AgentBilling | null } {
  if (ANTIGRAVITY_API_KEY.test(output))
    return {
      usage: {
        provider: "antigravity",
        status: "unsupported",
        planLabel: null,
        message:
          "Antigravity is using a Gemini API key, which is charged per token and has no plan limits.",
        windows: [],
        fetchedAt: now,
      },
      billing: ANTIGRAVITY_API_KEY_BILLING,
    };
  // Signed out, it says so in plain text instead of JSON.
  if (/sign in/i.test(output) && !output.trimStart().startsWith("{"))
    return {
      usage: {
        provider: "antigravity",
        status: "signed-out",
        planLabel: null,
        message: "Sign in to Google to see Antigravity's usage.",
        windows: [],
        fetchedAt: now,
      },
      billing: null,
    };
  let usage: AgentPlanUsage;
  try {
    usage = readAntigravityPlanUsage(JSON.parse(output.slice(output.indexOf("{"))), now);
  } catch {
    usage = readAntigravityPlanUsage(null, now);
  }
  // Quota is only kept for a Google sign-in; turns charged elsewhere have none.
  return {
    usage,
    billing: usage.status === "available" ? ANTIGRAVITY_SUBSCRIPTION_BILLING : null,
  };
}

/** Asks `agy` (started by `cli`, which already names the account's folder) for its quota. */
export function antigravityReport(
  cli: typeof launch,
  cwd: string,
): Promise<{ usage: AgentPlanUsage; billing: AgentBilling | null }> {
  const child = cli("antigravity", ["usage", "--json"], cwd);
  child.stdin.end();
  let output = "";
  child.stdout.on("data", (data: Buffer) => (output = (output + data.toString()).slice(-200_000)));
  child.stderr.on("data", (data: Buffer) => (output = (output + data.toString()).slice(-200_000)));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      killTree(child);
      reject(new Error("Antigravity did not report its usage in time."));
    }, 30_000);
    child.once("error", () => {
      clearTimeout(timer);
      reject(new Error("Could not run Antigravity."));
    });
    child.once("close", () => {
      clearTimeout(timer);
      resolve(readAntigravityReport(output));
    });
  });
}

export function antigravityPlanUsage(cli: typeof launch, cwd: string): Promise<AgentPlanUsage> {
  return antigravityReport(cli, cwd).then(({ usage }) => usage);
}
