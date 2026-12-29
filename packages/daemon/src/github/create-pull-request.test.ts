import { expect, it, vi } from "vitest";
import { gitHubCreatePullRequest } from "./create-pull-request.ts";
import { GitHubAuthError } from "./graphql.ts";

const answer = (body: unknown, status = 200) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    Response.json(body, { status }),
  );
const sent = (request: ReturnType<typeof answer>) =>
  JSON.parse(String(request.mock.calls[0]?.[1]?.body)) as {
    query: string;
    variables: Record<string, unknown>;
  };
const input = {
  repositoryId: "R_1",
  base: "main",
  head: "someone:fix",
  title: "Fix",
  body: "Why",
  draft: true,
};

it("looks up the repository's ID and default branch", async () => {
  const request = answer({
    data: { repository: { id: "R_1", defaultBranchRef: { name: "main" } } },
  });
  expect(
    await gitHubCreatePullRequest(request).repository("token", { owner: "hologram", name: "app" }),
  ).toEqual({ id: "R_1", defaultBranch: "main" });
  expect(sent(request).variables).toEqual({ owner: "hologram", name: "app" });

  const empty = answer({ data: { repository: { id: "R_2", defaultBranchRef: null } } });
  expect(
    await gitHubCreatePullRequest(empty).repository("token", { owner: "hologram", name: "new" }),
  ).toEqual({ id: "R_2", defaultBranch: null });
  const hidden = answer({
    data: { repository: null },
    errors: [{ message: "Could not resolve to a Repository with the name 'hologram/app'." }],
  });
  await expect(
    gitHubCreatePullRequest(hidden).repository("token", { owner: "hologram", name: "app" }),
  ).rejects.toThrow("Could not resolve to a Repository");
});

it("creates the pull request and returns its number and link", async () => {
  const request = answer({
    data: {
      createPullRequest: {
        pullRequest: { number: 7, url: "https://github.com/hologram/app/pull/7" },
      },
    },
  });
  expect(await gitHubCreatePullRequest(request).create("token", input)).toEqual({
    number: 7,
    url: "https://github.com/hologram/app/pull/7",
  });
  const { query, variables } = sent(request);
  expect(query).toContain("createPullRequest");
  expect(query).toContain("headRefName: $head");
  expect(variables).toEqual(input);
  expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "bearer token" });
});

it("throws GitHub's reason as written, and an auth error for rejected credentials", async () => {
  const exists = answer({
    data: { createPullRequest: null },
    errors: [{ message: "A pull request already exists for someone:fix." }],
  });
  await expect(gitHubCreatePullRequest(exists).create("token", input)).rejects.toThrow(
    "A pull request already exists for someone:fix.",
  );
  await expect(
    gitHubCreatePullRequest(answer({}, 401)).create("token", input),
  ).rejects.toBeInstanceOf(GitHubAuthError);
  await expect(
    gitHubCreatePullRequest(answer({ data: {} })).create("token", input),
  ).rejects.toThrow("did not say");
});
