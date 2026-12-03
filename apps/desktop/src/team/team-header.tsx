import { useState } from "react";
import { UserPlus } from "lucide-react";
import type { WorkspaceProject } from "@concors/protocol";

import { Button } from "@/components/ui/button";
import { canAdminWorkspace, initial, isMe, personName, useTeamAccess } from "./access";
import { useShareContext } from "./share-context";
import { ShareDialog, type ShareSubject } from "./share-dialog";
import { memberRole } from "./member-chats";
import { MemberMenu } from "./member-panel";

/**
 * The right end of a workspace's header row: who else has the whole workspace (a dot for who is
 * here now), and Share for the workspace. A chat's own sharing is in its pane header, so this one
 * is only ever the workspace's (docs/sharing.md, "Two levels"). Nothing shows on this computer,
 * or for a teammate who cannot share.
 */
export function TeamHeader({ project }: { project: WorkspaceProject }) {
  const access = useTeamAccess();
  const context = useShareContext();
  const [subject, setSubject] = useState<ShareSubject | null>(null);
  const present = new Set(access?.present.map((person) => person.id));
  const people = [
    ...(access?.machineOwner ? [access.machineOwner] : []),
    ...(access?.members ?? [])
      // The whole workspace's people; someone with one chat shows on that chat's pane.
      .filter((member) =>
        member.grants.some((grant) => grant.p === project.id && !grant.s && !grant.f),
      )
      .map((member) => member.person),
  ].filter(
    (person, index, all) =>
      !isMe(person, access) && all.findIndex((other) => other.id === person.id) === index,
  );
  const canShare = !!context && canAdminWorkspace(access, project.id);
  if (!people.length && !canShare) return null;
  const workspace: ShareSubject = {
    kind: "workspace",
    projectId: project.id,
    workspace: project.name,
  };
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {people.length > 0 && (
        <ul aria-label="People on this workspace" className="flex items-center -space-x-1">
          {people.slice(0, 4).map((person) => {
            const name = personName(person, access);
            const here = present.has(person.id);
            const owner = access?.machineOwner?.id === person.id;
            const grants =
              access?.members?.find((member) => member.person.id === person.id)?.grants ?? [];
            return (
              <li key={person.id} className="relative">
                <MemberMenu
                  person={{ id: person.id, name, ...(owner ? { owner: true } : {}) }}
                  role={owner ? "Owns this machine" : memberRole(grants, project)}
                  here={here}
                  tooltip={here ? `${name} is here` : name}
                >
                  <button
                    type="button"
                    aria-label={here ? `${name}, here now` : name}
                    data-member={person.id}
                    className="inline-flex size-5 items-center justify-center rounded-full bg-muted text-[10px] font-semibold ring-2 ring-background hover:bg-accent focus-visible:ring-ring"
                  >
                    {initial(name)}
                  </button>
                </MemberMenu>
                {here && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-px -bottom-px size-[5px] rounded-full bg-emerald-500 ring-1 ring-background"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canShare && (
        <Button
          variant="ghost"
          className="h-7 max-w-56 gap-1.5 px-2 text-ui"
          onClick={() => setSubject(workspace)}
        >
          <UserPlus className="size-3.5" aria-hidden />
          {/* A narrow header keeps the icon, so the breadcrumb beside it stays readable. */}
          <span className="min-w-0 truncate @max-md:sr-only">Share {project.name}</span>
        </Button>
      )}
      {subject && <ShareDialog subject={subject} onClose={() => setSubject(null)} />}
    </div>
  );
}
