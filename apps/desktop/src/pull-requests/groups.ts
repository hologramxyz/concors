import type { PullRequest, PullRequestRepository, WorkspacePullRequests } from "@concors/protocol";

/** Pull requests shown for a repository whose projects hold none, before "Show more". */
export const UNHELD_SHOWN = 5;

/** One project's listing, on the machine that made it. */
export interface ListedProject {
  readonly key: string;
  readonly listing: WorkspacePullRequests;
  /** The machine is connected, so pull requests can be opened and acted on through it. */
  readonly live: boolean;
}
export interface GroupedPullRequest<T> {
  readonly pullRequest: PullRequest;
  /** The projects whose folder has its branch. */
  readonly holders: readonly T[];
  /** The project it is opened, merged and closed through, and that project's own listing. */
  readonly via: T;
  readonly repository: PullRequestRepository;
}
export interface RepositoryGroup<T> {
  /** The listing shown: the best of those of the projects sharing the repository. */
  readonly repository: PullRequestRepository;
  readonly via: T;
  /** Pull requests a project holds, then the others, each in the order GitHub listed them. */
  readonly held: readonly GroupedPullRequest<T>[];
  readonly others: readonly GroupedPullRequest<T>[];
}

const access = ["read", "triage", "write", "maintain", "admin"];
const rank = (project: ListedProject, repository: PullRequestRepository) =>
  (repository.error ? 0 : 100) +
  (project.live ? 10 : 0) +
  // An older daemon does not say; GitHub then decides, so it is no worse than write access.
  (repository.permission ? access.indexOf(repository.permission) : 2);

/**
 * The repositories of some projects, each once however many projects and machines share it, with
 * the pull requests those projects hold first.
 */
export function groupByRepository<T extends ListedProject>(
  projects: readonly T[],
): RepositoryGroup<T>[] {
  const shared = new Map<string, { via: T; repository: PullRequestRepository }[]>();
  for (const via of projects)
    for (const repository of via.listing.repositories) {
      const key = repository.name.toLowerCase();
      shared.set(key, [...(shared.get(key) ?? []), { via, repository }]);
    }
  return [...shared.values()]
    .flatMap((listings) => {
      const ranked = [...listings].sort(
        (a, b) => rank(b.via, b.repository) - rank(a.via, a.repository),
      );
      const best = ranked[0];
      if (!best) return [];
      const rows = best.repository.pullRequests.map((pullRequest) => {
        const holding = ranked.filter(({ repository }) =>
          repository.held?.includes(pullRequest.number),
        );
        return {
          pullRequest,
          holders: listings.filter((item) => holding.includes(item)).map(({ via }) => via),
          ...(holding[0] ?? best),
        };
      });
      return [
        {
          ...best,
          held: rows.filter(({ holders }) => holders.length),
          others: rows.filter(({ holders }) => !holders.length),
        },
      ];
    })
    .sort(
      (a, b) =>
        b.held.length - a.held.length ||
        b.repository.openCount - a.repository.openCount ||
        a.repository.name.localeCompare(b.repository.name),
    );
}

/**
 * What a repository shows at once, and what waits behind "Show more". Held pull requests are
 * enough on their own; with none, the latest few are.
 */
export function shownPullRequests<T>(group: Pick<RepositoryGroup<T>, "held" | "others">) {
  return group.held.length
    ? { shown: group.held, more: group.others }
    : { shown: group.others.slice(0, UNHELD_SHOWN), more: group.others.slice(UNHELD_SHOWN) };
}

/** The projects holding a pull request, by name, with the machine only where names repeat. */
export function holderNames(
  holders: readonly { project: { name: string }; machine?: string | undefined }[],
  projects: readonly { project: { name: string }; machine?: string | undefined }[],
): string[] {
  return holders.map(({ project: { name }, machine }) =>
    machine && projects.some((item) => item.project.name === name && item.machine !== machine)
      ? `${name} ${machine}`
      : name,
  );
}
