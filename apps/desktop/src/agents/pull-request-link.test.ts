import { describe, expect, it } from "vitest";
import { pullRequestLink } from "./pull-request-link";

describe("pullRequestLink", () => {
  it("reads the repository and number from a pull request's page", () => {
    expect(pullRequestLink("https://github.com/hologramxyz/concors/pull/512")).toEqual({
      repository: "concors",
      number: 512,
    });
    expect(pullRequestLink("https://github.com/a/b.c/pull/7/")).toEqual({
      repository: "b.c",
      number: 7,
    });
  });

  it("leaves other links alone", () => {
    for (const href of [
      "https://github.com/hologramxyz/concors/pull/512/files",
      "https://github.com/hologramxyz/concors/pull/512#discussion_r1",
      "https://github.com/hologramxyz/concors/issues/512",
      "https://example.com/hologramxyz/concors/pull/512",
      "http://github.com/hologramxyz/concors/pull/512",
    ])
      expect(pullRequestLink(href)).toBeNull();
  });
});
