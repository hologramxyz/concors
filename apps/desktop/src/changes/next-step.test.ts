import { describe, expect, it } from "vitest";
import type { GitState } from "@concors/protocol";
import { nextStep, pullRequestDraft, stepLabel } from "./next-step";

const state = (over: Partial<GitState> = {}): GitState => ({
  root: "/repo",
  branch: "checkout-copy",
  head: "a".repeat(40),
  baseBranch: "main",
  aheadOfBase: 0,
  upstream: null,
  remote: "origin",
  uncommitted: 0,
  conflicted: false,
  operation: null,
  gitHub: "acme/storefront",
  lastTurn: true,
  ...over,
});
const upstream = (ahead: number) => ({
  remote: "origin",
  branch: "checkout-copy",
  ahead,
  behind: 0,
});

describe("nextStep", () => {
  it("commits first, then pushes, then creates the pull request, then shows it", () => {
    expect(nextStep(state({ uncommitted: 3, aheadOfBase: 2 }), null)).toEqual({ kind: "commit" });
    expect(nextStep(state({ aheadOfBase: 1 }), null)).toEqual({ kind: "push" });
    expect(nextStep(state({ aheadOfBase: 1, upstream: upstream(1) }), null)).toEqual({
      kind: "push",
    });
    expect(nextStep(state({ aheadOfBase: 1, upstream: upstream(0) }), null)).toEqual({
      kind: "create-pull-request",
    });
    expect(nextStep(state({ aheadOfBase: 1, upstream: upstream(0) }), { number: 128 })).toEqual({
      kind: "pull-request",
      number: 128,
    });
  });
  it("brings Commit back when the agent edits after the pull request", () => {
    expect(
      nextStep(state({ uncommitted: 1, aheadOfBase: 1, upstream: upstream(0) }), { number: 128 }),
    ).toEqual({ kind: "commit" });
  });
  it("is off with nothing to do, during a conflict, and without what the step needs", () => {
    expect(nextStep(null, null)).toEqual({ kind: "off", label: "Commit" });
    expect(nextStep(state(), null)).toEqual({ kind: "off", label: "Commit" });
    expect(nextStep(state({ uncommitted: 2, conflicted: true }), null).kind).toBe("off");
    expect(nextStep(state({ uncommitted: 2, operation: "rebase" }), null).kind).toBe("off");
    expect(nextStep(state({ aheadOfBase: 1, remote: null }), null)).toEqual({
      kind: "off",
      label: "Push",
    });
    expect(nextStep(state({ aheadOfBase: 1, upstream: upstream(0), gitHub: null }), null)).toEqual({
      kind: "off",
      label: "Create pull request",
    });
    // The base branch has no pull request into itself.
    expect(
      nextStep(state({ branch: "main", aheadOfBase: 1, upstream: upstream(0) }), null).kind,
    ).toBe("off");
  });
  it("labels the step", () => {
    expect(stepLabel({ kind: "pull-request", number: 128 })).toBe("#128 Open");
    expect(stepLabel({ kind: "off", label: "Push" })).toBe("Push");
  });
});

describe("pullRequestDraft", () => {
  it("splits a commit message into title and description", () => {
    expect(pullRequestDraft("Format prices\n\nUse Intl.\nRemove logo.\n")).toEqual({
      title: "Format prices",
      body: "Use Intl.\nRemove logo.",
    });
    expect(pullRequestDraft("One line")).toEqual({ title: "One line", body: "" });
  });

  it("pushes a first commit on a branch that is its own base", () => {
    expect(nextStep(state({ branch: "main" }), null)).toEqual({ kind: "push" });
    expect(nextStep(state({ branch: "main", upstream: upstream(0) }), null)).toEqual({
      kind: "off",
      label: "Commit",
    });
  });
});
