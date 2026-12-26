import { access } from "node:fs/promises";
import { resolve } from "node:path";
import type { GitState } from "@concors/protocol";
import { parseStatus } from "../files/changes.ts";
import { gitHubRepository } from "../github/remotes.ts";
import { runGit, tryGit } from "./run.ts";

const STATUS_BYTES = 8 * 1024 * 1024;
const OPERATIONS = [
  ["MERGE_HEAD", "merge"],
  ["rebase-merge", "rebase"],
  ["rebase-apply", "rebase"],
  ["CHERRY_PICK_HEAD", "cherry-pick"],
  ["REVERT_HEAD", "revert"],
] as const;

/** Where `branch` pushes, the way Git chooses: its own setting, the repository's, then `origin`. */
export async function pushRemote(top: string, branch: string | null): Promise<string | null> {
  const configured =
    (branch && (await tryGit(top, ["config", "--get", `branch.${branch}.pushRemote`]))) ||
    (await tryGit(top, ["config", "--get", "remote.pushDefault"])) ||
    (branch && (await tryGit(top, ["config", "--get", `branch.${branch}.remote`])));
  const remotes = ((await tryGit(top, ["remote"])) ?? "").split(/\r?\n/).filter(Boolean);
  if (configured && remotes.includes(configured)) return configured;
  return remotes.includes("origin") ? "origin" : remotes.length === 1 ? (remotes[0] ?? null) : null;
}

/** The base branch and the ref that says where it is: the remote's copy when there is one. */
export async function baseBranch(
  top: string,
  remote: string | null,
): Promise<{ name: string; ref: string } | null> {
  if (remote) {
    const head = await tryGit(top, ["symbolic-ref", "--short", `refs/remotes/${remote}/HEAD`]);
    if (head?.startsWith(remote + "/")) return { name: head.slice(remote.length + 1), ref: head };
  }
  for (const name of ["main", "master"]) {
    if (
      remote &&
      (await tryGit(top, ["rev-parse", "--verify", "-q", `refs/remotes/${remote}/${name}`]))
    )
      return { name, ref: `${remote}/${name}` };
    if (await tryGit(top, ["rev-parse", "--verify", "-q", `refs/heads/${name}`]))
      return { name, ref: name };
  }
  return null;
}

export async function readGitState(top: string, lastTurn = false): Promise<GitState> {
  const branch = (await tryGit(top, ["symbolic-ref", "--short", "-q", "HEAD"])) || null;
  const head = (await tryGit(top, ["rev-parse", "--verify", "-q", "HEAD"])) || null;
  const remote = await pushRemote(top, branch);
  const base = await baseBranch(top, remote);
  const count = async (range: string) =>
    Number(await tryGit(top, ["rev-list", "--count", range])) || 0;
  let upstream: GitState["upstream"] = null;
  const tracking = branch
    ? await tryGit(top, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"])
    : null;
  const upstreamRemote =
    branch && (await tryGit(top, ["config", "--get", `branch.${branch}.remote`]));
  if (tracking && upstreamRemote && tracking.startsWith(upstreamRemote + "/")) {
    const counts = (
      await tryGit(top, ["rev-list", "--left-right", "--count", "@{upstream}...HEAD"])
    )
      ?.split(/\s+/)
      .map(Number);
    upstream = {
      remote: upstreamRemote,
      branch: tracking.slice(upstreamRemote.length + 1),
      behind: counts?.[0] || 0,
      ahead: counts?.[1] || 0,
    };
  }
  const status = parseStatus(
    (
      await runGit(top, ["status", "--porcelain=v1", "-z", "--untracked-files=all"], {
        maxBuffer: STATUS_BYTES,
        timeout: 15_000,
      })
    ).stdout,
  );
  let operation: GitState["operation"] = null;
  for (const [marker, name] of OPERATIONS) {
    const path = await tryGit(top, ["rev-parse", "--git-path", marker]);
    if (
      path &&
      (await access(resolve(top, path)).then(
        () => true,
        () => false,
      ))
    ) {
      operation = name;
      break;
    }
  }
  const gitHub = await gitHubRepository(top);
  return {
    root: top,
    branch,
    head,
    baseBranch: base?.name ?? null,
    aheadOfBase: head && base ? await count(`${base.ref}..HEAD`) : 0,
    upstream,
    remote,
    uncommitted: status.length,
    conflicted: status.some((file) => file.change === "conflicted"),
    operation,
    gitHub: gitHub ? `${gitHub.owner}/${gitHub.name}` : null,
    lastTurn,
  };
}
