import { gitHubGraphQL, graphQLError } from "./graphql.ts";
import type { GitHubRepository } from "./remotes.ts";

/**
 * Opening a pull request: one lookup for the repository's ID and default branch, then one
 * mutation. GitHub's own refusal (one already exists, no commits between the branches) is thrown
 * as written.
 */
export interface CreatePullRequestApi {
  readonly repository: (
    token: string,
    repository: GitHubRepository,
  ) => Promise<{ id: string; defaultBranch: string | null }>;
  readonly create: (
    token: string,
    input: {
      repositoryId: string;
      base: string;
      /** `branch`, or `owner:branch` from a fork. */
      head: string;
      title: string;
      body: string;
      draft: boolean;
    },
  ) => Promise<{ number: number; url: string }>;
}

const REPOSITORY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) { id defaultBranchRef { name } }
}`;
const CREATE = `mutation($repositoryId: ID!, $base: String!, $head: String!, $title: String!, $body: String!, $draft: Boolean!) {
  createPullRequest(input: { repositoryId: $repositoryId, baseRefName: $base, headRefName: $head, title: $title, body: $body, draft: $draft }) {
    pullRequest { number url }
  }
}`;

export const gitHubCreatePullRequest = (request: typeof fetch = fetch): CreatePullRequestApi => ({
  async repository(token, { owner, name }) {
    const body = await gitHubGraphQL(token, REPOSITORY, { owner, name }, request);
    const found = (
      body as { data?: { repository?: { id?: unknown; defaultBranchRef?: { name?: unknown } } } }
    ).data?.repository;
    if (typeof found?.id !== "string")
      throw new Error(
        graphQLError(body) ?? `This machine's GitHub account cannot see ${owner}/${name}.`,
      );
    const branch = found.defaultBranchRef?.name;
    return { id: found.id, defaultBranch: typeof branch === "string" ? branch : null };
  },
  async create(token, input) {
    const body = await gitHubGraphQL(token, CREATE, input, request);
    const error = graphQLError(body);
    if (error) throw new Error(error);
    const created = (
      body as {
        data?: { createPullRequest?: { pullRequest?: { number?: unknown; url?: unknown } } };
      }
    ).data?.createPullRequest?.pullRequest;
    if (typeof created?.number !== "number" || typeof created.url !== "string")
      throw new Error("GitHub did not say whether the pull request was created. Refresh to check.");
    return { number: created.number, url: created.url };
  },
});
