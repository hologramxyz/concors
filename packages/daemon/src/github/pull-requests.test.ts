import { expect, it, vi } from "vitest";
import { MAX_PULL_REQUESTS_PER_REPOSITORY } from "@concors/protocol";
import {
  fetchPullRequests,
  GitHubAuthError,
  pullRequestsQuery,
  readPullRequests,
} from "./pull-requests.ts";

const concors = { owner: "hologramxyz", name: "concors" };
const secret = { owner: "hologramxyz", name: "secret" };
const node = (number: number, overrides: Record<string, unknown> = {}) => ({
  number,
  title: `Change ${number}`,
  url: `https://github.com/hologramxyz/concors/pull/${number}`,
  isDraft: false,
  createdAt: "2026-09-18T10:00:00Z",
  updatedAt: "2026-09-18T11:00:00Z",
  headRefName: `feat/${number}`,
  reviewDecision: "APPROVED",
  viewerDidAuthor: true,
  author: { login: "octocat" },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
  ...overrides,
});
const repository = (nodes: unknown[], totalCount = nodes.length) => ({
  nameWithOwner: "hologramxyz/concors",
  url: "https://github.com/hologramxyz/concors",
  viewerPermission: "WRITE",
  pullRequests: { totalCount, nodes },
});

it("passes owners and names as variables rather than query text", () => {
  const { query, variables } = pullRequestsQuery([concors, { owner: "a", name: 'b") {' }]);
  expect(variables).toEqual({ o0: "hologramxyz", n0: "concors", o1: "a", n1: 'b") {' });
  expect(query).not.toContain("hologramxyz");
  expect(query).toContain("r1: repository(owner: $o1, name: $n1)");
});

it("maps pull requests, reviews and checks, keeping the exact open count", () => {
  const listing = readPullRequests([concors], {
    data: {
      viewer: { login: "octocat" },
      r0: repository(
        [
          node(2),
          node(1, {
            isDraft: true,
            viewerDidAuthor: false,
            author: null,
            reviewDecision: null,
            commits: { nodes: [] },
          }),
          node(3, { url: "https://evil.example/pull/3" }),
        ],
        40,
      ),
    },
  });
  expect(listing.viewer).toBe("octocat");
  expect(listing.repositories).toEqual([
    {
      name: "hologramxyz/concors",
      url: "https://github.com/hologramxyz/concors",
      openCount: 40,
      traceable: [2, 1, 3],
      error: null,
      permission: "write",
      pullRequests: [
        {
          number: 2,
          title: "Change 2",
          url: "https://github.com/hologramxyz/concors/pull/2",
          author: "octocat",
          mine: true,
          draft: false,
          branch: "feat/2",
          createdAt: "2026-09-18T10:00:00Z",
          updatedAt: "2026-09-18T11:00:00Z",
          review: "approved",
          checks: "failing",
          state: "open",
        },
        expect.objectContaining({
          number: 1,
          author: null,
          mine: false,
          draft: true,
          review: null,
          checks: null,
        }),
      ],
    },
  ]);
});

it("lists merged or closed pull requests when asked, with their state", () => {
  expect(pullRequestsQuery([concors]).query).toContain("states: OPEN");
  expect(pullRequestsQuery([concors], "merged").query).toContain("states: MERGED");
  expect(pullRequestsQuery([concors], "closed").query).toContain("states: CLOSED");
  const listing = readPullRequests([concors], {
    data: { r0: repository([node(5, { state: "MERGED" }), node(4, { state: "CLOSED" })]) },
  });
  expect(listing.repositories[0]?.pullRequests.map((item) => item.state)).toEqual([
    "merged",
    "closed",
  ]);
});

it("reports an inaccessible repository on its own", () => {
  const listing = readPullRequests([secret, concors], {
    data: { viewer: { login: "octocat" }, r0: null, r1: repository([node(1)]) },
    errors: [{ type: "NOT_FOUND", path: ["r0"], message: "Could not resolve" }],
  });
  expect(listing.repositories[0]).toEqual({
    name: "hologramxyz/secret",
    url: "https://github.com/hologramxyz/secret",
    openCount: 0,
    pullRequests: [],
    error: "Not found, or this machine's GitHub account cannot see it.",
  });
  expect(listing.repositories[1]?.openCount).toBe(1);
});

it("fails the whole lookup when GitHub returns no data", () => {
  expect(() =>
    readPullRequests([concors], { errors: [{ type: "RATE_LIMITED", message: "Slow down" }] }),
  ).toThrow("Slow down");
});

it("batches large sets and bounds each repository's listing", async () => {
  const repositories = Array.from({ length: 31 }, (_, index) => ({
    owner: "hologramxyz",
    name: `repo-${index}`,
  }));
  const request = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const { variables } = JSON.parse(String(init?.body)) as { variables: Record<string, string> };
    const data: Record<string, unknown> = { viewer: { login: "octocat" } };
    for (let index = 0; index < Object.keys(variables).length / 2; index++)
      data[`r${index}`] = repository(
        Array.from({ length: MAX_PULL_REQUESTS_PER_REPOSITORY + 5 }, (_, n) => node(n + 1)),
        99,
      );
    return Response.json({ data });
  });
  const listing = await fetchPullRequests("token", repositories, request);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "bearer token" });
  expect(listing.repositories).toHaveLength(31);
  expect(listing.repositories[30]?.pullRequests).toHaveLength(MAX_PULL_REQUESTS_PER_REPOSITORY);
});

it("distinguishes rejected credentials from rate limits and outages", async () => {
  const status = (code: number) => async () => new Response("{}", { status: code });
  await expect(fetchPullRequests("token", [concors], status(401))).rejects.toBeInstanceOf(
    GitHubAuthError,
  );
  await expect(fetchPullRequests("token", [concors], status(403))).rejects.toThrow("rate limit");
  await expect(fetchPullRequests("token", [concors], status(502))).rejects.toThrow("HTTP 502");
});

it("requests a bounded history page with a cursor and without open-row metadata", async () => {
  const request = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    expect(JSON.parse(String(init?.body))).toEqual({
      query: expect.stringContaining("states: MERGED, first: 10, after: $after"),
      variables: { o0: concors.owner, n0: concors.name, after: "cursor-1" },
    });
    return Response.json({
      data: {
        r0: {
          ...repository([]),
          pullRequests: {
            totalCount: 42,
            nodes: Array.from({ length: 12 }, (_, index) => node(index + 11, { state: "MERGED" })),
            pageInfo: { hasNextPage: true, endCursor: "cursor-2" },
          },
        },
      },
    });
  });
  const { query } = pullRequestsQuery([concors], "merged", "cursor-1");
  expect(query).toContain("pageInfo { hasNextPage endCursor }");
  expect(query).not.toMatch(/commits|reviewDecision|cursor-1/);
  expect(pullRequestsQuery([concors]).query).toContain("statusCheckRollup");
  const result = await fetchPullRequests("token", [concors], request, "merged", "cursor-1");
  expect(result.repositories[0]).toMatchObject({ openCount: 42, nextCursor: "cursor-2" });
  expect(result.repositories[0]?.pullRequests).toHaveLength(10);
  const last = readPullRequests(
    [concors],
    {
      data: {
        r0: {
          ...repository([]),
          pullRequests: {
            totalCount: 42,
            nodes: [node(42, { state: "MERGED" })],
            pageInfo: { hasNextPage: false, endCursor: "cursor-3" },
          },
        },
      },
    },
    "merged",
  );
  expect(last.repositories[0]?.nextCursor).toBeUndefined();
});

it("traces open pull requests to a branch, except the default one and other people's forks", () => {
  const node = (number: number, headRefName: string, fork = false, mine = false) => ({
    number,
    title: headRefName,
    url: `https://github.com/hologram/app/pull/${number}`,
    isDraft: false,
    createdAt: "",
    updatedAt: "",
    headRefName,
    viewerDidAuthor: mine,
    isCrossRepository: fork,
  });
  const repositories = [{ owner: "hologram", name: "app" }];
  const body = {
    data: {
      viewer: { login: "octocat" },
      r0: {
        nameWithOwner: "hologram/app",
        url: "https://github.com/hologram/app",
        defaultBranchRef: { name: "main" },
        pullRequests: {
          totalCount: 4,
          nodes: [
            node(1, "fix/one"),
            node(2, "main"),
            node(3, "patch-1", true),
            node(4, "from-my-fork", true, true),
          ],
        },
      },
    },
  };
  expect(readPullRequests(repositories, body).repositories[0]?.traceable).toEqual([1, 4]);
  expect(readPullRequests(repositories, body, "merged").repositories[0]).not.toHaveProperty(
    "traceable",
  );
  expect(pullRequestsQuery(repositories).query).toContain("isCrossRepository");
  expect(pullRequestsQuery(repositories, "merged").query).not.toContain("isCrossRepository");
});
