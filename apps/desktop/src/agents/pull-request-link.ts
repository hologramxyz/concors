/**
 * A link to a GitHub pull request, so a reply can show it as a pill ("concors #512") instead of
 * a long address. Only the pull request's own page counts: a link into its files or to one
 * comment stays a plain link, since the pill would hide where it lands.
 */
export function pullRequestLink(href: string): { repository: string; number: number } | null {
  const match = /^https:\/\/github\.com\/[\w.-]+\/([\w.-]+)\/pull\/(\d+)\/?$/.exec(href);
  const [, repository, number] = match ?? [];
  return repository && number ? { repository, number: Number(number) } : null;
}
