import { useContext } from "react";
import { useGitHubStatus } from "@/github/use-github-status";
import { memberPhoto } from "@/team/member-photo";
import { TeamContext } from "@/team/state";

/** The native glass trigger and DOM avatars resolve the same cached profile photo. */
export function useAccountImage(
  user: { id?: string; image?: string | null } | null | undefined,
  githubEnabled = false,
) {
  // The GitHub connection can belong to a different person. Wait for the
  // signed-in member before displaying a repository account's photo.
  const context = useContext(TeamContext);
  const team = user?.id && user.id === context?.user ? context : null;
  const member = team?.data.data?.members.find((person) => person.id === team.user);
  const profile = team?.team ? team.data : team?.home;
  const pending = profile && !profile.data && !profile.error;
  const github = useGitHubStatus(githubEnabled && !member && !pending);
  if (member) return { loading: false, ...memberPhoto(member.id, member.image) };
  if (pending) return { loading: true, src: undefined, backgroundColor: undefined };

  const loading = githubEnabled && github.data === null && !github.error;
  const login = githubEnabled && github.data?.connected ? github.data.login : null;
  return {
    loading,
    backgroundColor: undefined,
    src: login ? `https://github.com/${encodeURIComponent(login)}.png?size=96` : user?.image,
  };
}
