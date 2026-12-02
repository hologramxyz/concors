import type { GitHubRepository } from "./remotes.ts";

/**
 * Opening a pull request from a branch already pushed, through GitHub's REST API with the
 * machine's own token. A pull request already open for the branch is returned rather than
 * failing, so pushing more commits and pressing Open PR again leads to the same one.
 */
export interface PullRequestCreator {
  readonly defaultBranch: (token: string, repository: GitHubRepository) => Promise<string>;
  readonly create: (
    token: string,
    repository: GitHubRepository,
    input: { title: string; body: string; head: string; base: string },
  ) => Promise<{ number: number; url: string; created: boolean }>;
}

const API = "https://api.github.com";
const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "Concors",
});

async function gitHubMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    errors?: { message?: string }[];
  } | null;
  const detail = body?.errors
    ?.map((error) => error.message)
    .filter(Boolean)
    .join(" ");
  return [body?.message, detail].filter(Boolean).join(": ") || `GitHub answered ${response.status}`;
}

export function gitHubPullRequestCreator(request: typeof fetch = fetch): PullRequestCreator {
  const repo = (repository: GitHubRepository) =>
    `${API}/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}`;
  return {
    async defaultBranch(token, repository) {
      const response = await request(repo(repository), { headers: headers(token) });
      if (!response.ok) throw new Error(await gitHubMessage(response));
      const body = (await response.json()) as { default_branch?: unknown };
      if (typeof body.default_branch !== "string") throw new Error("GitHub gave no default branch");
      return body.default_branch;
    },
    async create(token, repository, input) {
      const response = await request(`${repo(repository)}/pulls`, {
        method: "POST",
        headers: { ...headers(token), "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      if (response.ok) {
        const body = (await response.json()) as { number: number; html_url: string };
        return { number: body.number, url: body.html_url, created: true };
      }
      const message = await gitHubMessage(response);
      if (response.status === 422 && /already exists/i.test(message)) {
        const query = new URLSearchParams({
          head: `${repository.owner}:${input.head}`,
          state: "open",
        });
        const open = await request(`${repo(repository)}/pulls?${query}`, {
          headers: headers(token),
        });
        const list = open.ok ? ((await open.json()) as { number: number; html_url: string }[]) : [];
        const existing = list[0];
        if (existing) return { number: existing.number, url: existing.html_url, created: false };
      }
      throw new Error(message);
    },
  };
}
