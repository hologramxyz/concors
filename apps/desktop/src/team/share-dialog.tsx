import { useContext, useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, Users, X } from "lucide-react";
import { ApiError, type OrganizationMember, type Share } from "@concors/api-client";
import {
  ROLE_DESCRIPTIONS,
  SHARE_ROLES,
  WATCH_LINKS_CAPABILITY,
  type AgentInfo,
  type ShareRole,
} from "@concors/protocol";

import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { TerminalConnectionContext } from "@/terminal/connection-context";
import { useAgents } from "@/agents/context";
import { initial, isMe, useTeamAccess } from "./access";
import { shareTeam, useShareContext } from "./share-context";
import { sharePreview } from "./share-preview";
import { refreshMachineShares } from "./machine-shares";
import { WatchLinkSection } from "./watch-link-section";

/**
 * Share a workspace or one chat on this machine (mock 4-share): invite someone by email with a
 * role, or everyone in the team; see who has access; and before sending, exactly what the person
 * will and will not see. A chat's creator can keep it Only me here too. The control plane records
 * shares and the machine enforces them (docs/sharing.md).
 */
export type ShareSubject =
  | { kind: "workspace"; projectId: string; workspace: string }
  | { kind: "session"; projectId: string; workspace: string; agent: AgentInfo; messages?: number };

export function ShareDialog({ subject, onClose }: { subject: ShareSubject; onClose: () => void }) {
  const context = useShareContext();
  const access = useTeamAccess();
  const connection = useContext(TerminalConnectionContext);
  const team = context ? shareTeam(context) : null;
  const [shares, setShares] = useState<Share[] | null>(null);
  const [members, setMembers] = useState<OrganizationMember[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<ShareRole>("watch");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [teamName, setTeamName] = useState("");
  const machineId = context?.machineId;
  const sessionId = subject.kind === "session" ? subject.agent.id : undefined;
  const resource =
    subject.kind === "session"
      ? ({ kind: "session", projectId: subject.projectId, sessionId: subject.agent.id } as const)
      : ({ kind: "workspace", projectId: subject.projectId } as const);
  // Kept with the share, so the people it is shared with see the names while this machine is off.
  const names = {
    workspaceName: subject.workspace,
    ...(subject.kind === "session" ? { sessionName: subject.agent.name } : {}),
  };

  // Read again after every change made here.
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!machineId) return;
    let current = true;
    api
      .listShares(machineId)
      .then((all) => {
        // This chat's own shares and its workspace's, which reach it too.
        if (current)
          setShares(
            all.filter(
              (share) =>
                share.resource.projectId === subject.projectId &&
                (share.resource.kind === "workspace" ||
                  (share.resource.kind === "session" && share.resource.sessionId === sessionId)),
            ),
          );
      })
      .catch((cause: unknown) => {
        if (!current) return;
        setShares([]);
        if (!(cause instanceof ApiError && (cause.status === 403 || cause.status === 404)))
          setError(cause instanceof Error ? cause.message : "Could not load who has access");
      });
    return () => {
      current = false;
    };
  }, [machineId, subject.projectId, sessionId, version]);
  useEffect(() => {
    if (!team) return;
    void api
      .listMembers(team.id)
      .then(setMembers)
      .catch(() => setMembers([]));
  }, [team]);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
      setVersion((value) => value + 1);
      // Pane headers show who can see each chat; they follow at once.
      if (machineId) refreshMachineShares(machineId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not share");
    } finally {
      setBusy(false);
    }
  };

  const invite = () =>
    act(async () => {
      if (!machineId || !team) return;
      const address = email.trim();
      const share = () =>
        api.share(machineId, {
          organizationId: team.id,
          resource,
          ...names,
          grantee: { kind: "email", email: address },
          role,
        });
      try {
        await share();
        setNotice(`Shared with ${address}.`);
      } catch (cause) {
        // Not in the team yet: invite them, and the share waits for them to join.
        if (!(cause instanceof ApiError && cause.status === 422)) throw cause;
        await api.inviteMember(team.id, { email: address });
        await share();
        setNotice(`Invited ${address} to ${team.name}. They get access when they join.`);
      }
      setEmail("");
    });

  const everyone = shares?.find(
    (share) =>
      share.grantee.kind === "organization" &&
      share.resource.kind === resource.kind &&
      share.organizationId === team?.id,
  );
  const people = (shares ?? []).filter((share) => share.grantee.kind !== "organization");
  const typedName = email.includes("@")
    ? (members.find((member) => member.email.toLowerCase() === email.trim().toLowerCase())?.name ??
      capitalize(email.split("@")[0] ?? email))
    : null;
  // Before anyone is typed: the whole team when it has access, else whoever is added.
  const previewName =
    typedName ?? (everyone && team ? `Everyone at ${team.name}` : "People you add");
  const preview = useMemo(
    () =>
      sharePreview(
        subject.kind === "session"
          ? {
              kind: "session",
              workspace: subject.workspace,
              chat: subject.agent.name,
              messages: subject.messages,
            }
          : { kind: "workspace", workspace: subject.workspace },
        typedName ? role : (everyone?.role ?? role),
      ),
    [subject, role, typedName, everyone?.role],
  );
  // The chat as it is now, so Only me shows what the machine last said.
  const liveAgent = useAgents().find((agent) => agent.id === sessionId);
  const creator = subject.kind === "session" && isMe(subject.agent.createdBy, access);
  const title = subject.kind === "session" ? subject.agent.name : subject.workspace;
  // Only machines that know watch links can keep one to its chat and cut it when turned off.
  const watchLinks =
    connection?.state.status === "ready" &&
    !!connection.state.daemon.capabilities?.includes(WATCH_LINKS_CAPABILITY);

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent aria-describedby="share-description">
        <DialogHeader>
          <DialogTitle>Share {title}</DialogTitle>
          <DialogDescription id="share-description">
            {subject.kind === "session"
              ? "People you add can follow this chat. Pick what each of them can do."
              : `People you add can open every chat in ${subject.workspace} on this machine. Pick what each of them can do.`}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {!context ? (
            <p className="text-sm text-muted-foreground">
              Sharing works for cloud machines. Connect to one to share it.
            </p>
          ) : !team ? (
            <form
              className="flex flex-col gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                  await api.createTeam(teamName.trim());
                  // The organizations list comes with the session; a reload of the app picks it up.
                  setNotice("Team made. Close and open Share again to add people.");
                });
              }}
            >
              <p className="text-sm">Sharing happens inside a team. Make one first.</p>
              <div className="flex gap-2">
                <Input
                  aria-label="Team name"
                  placeholder="Team name"
                  value={teamName}
                  onChange={(event) => setTeamName(event.target.value)}
                  maxLength={80}
                />
                <Button type="submit" disabled={busy || !teamName.trim()}>
                  Make team
                </Button>
              </div>
            </form>
          ) : (
            <>
              <form
                className="flex gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (email.includes("@")) void invite();
                }}
              >
                <Input
                  aria-label="Email"
                  type="email"
                  placeholder="Email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy}
                  autoFocus
                />
                <RolePicker value={role} onChange={setRole} disabled={busy} />
                <Button type="submit" variant="secondary" disabled={busy || !email.includes("@")}>
                  Invite
                </Button>
              </form>
              <ul aria-label="People with access" className="flex flex-col gap-1">
                <li className="flex min-h-8 items-center gap-2 text-sm">
                  <Avatar name={context.user.name} />
                  <span className="min-w-0 flex-1 truncate">
                    {access?.machineOwner && !access.owner
                      ? `${access.machineOwner.name}, owner`
                      : `${context.user.name || "You"} (you)`}
                  </span>
                </li>
                {people.map((share) => (
                  <li key={share.id} className="flex min-h-8 items-center gap-2 text-sm">
                    <Avatar
                      name={share.grantee.kind === "user" ? share.grantee.name : share.grantee.kind}
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {share.grantee.kind === "user"
                        ? share.grantee.name || share.grantee.email
                        : share.grantee.kind === "email"
                          ? `${share.grantee.email}, invited`
                          : ""}
                      {share.resource.kind === "workspace" && subject.kind === "session"
                        ? `, through ${subject.workspace}`
                        : ""}
                    </span>
                    <RolePicker
                      value={share.role}
                      disabled={busy}
                      onChange={(next) =>
                        void act(async () => {
                          if (machineId) await api.changeShareRole(machineId, share.id, next);
                        })
                      }
                      onRemove={() =>
                        void act(async () => {
                          if (machineId) await api.stopSharing(machineId, share.id);
                        })
                      }
                    />
                  </li>
                ))}
                <li className="flex min-h-8 items-center gap-2 text-sm">
                  <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Users className="size-3.5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1 truncate">Everyone at {team.name}</span>
                  <RolePicker
                    value={everyone?.role ?? null}
                    disabled={busy}
                    onChange={(next) =>
                      void act(async () => {
                        if (!machineId) return;
                        await api.share(machineId, {
                          organizationId: team.id,
                          resource,
                          ...names,
                          grantee: { kind: "organization" },
                          role: next,
                        });
                      })
                    }
                    onRemove={
                      everyone
                        ? () =>
                            void act(async () => {
                              if (machineId) await api.stopSharing(machineId, everyone.id);
                            })
                        : undefined
                    }
                  />
                </li>
              </ul>
              <section
                aria-label={`${previewName} will see`}
                className="rounded-lg border bg-muted/50 px-3 py-2.5"
              >
                <h3 className="mb-1.5 text-sm font-medium">{previewName} will see</h3>
                <ul className="flex flex-col gap-1 text-xs">
                  {preview.shared.map((line) => (
                    <li key={line} className="flex items-start gap-2">
                      <Check className="mt-px size-3.5 shrink-0" aria-hidden />
                      <span>{line}</span>
                    </li>
                  ))}
                  {preview.notShared.map((line) => (
                    <li key={line} className="flex items-start gap-2 text-muted-foreground">
                      <X className="mt-px size-3.5 shrink-0" aria-hidden />
                      <span>
                        <span className="sr-only">Not shared: </span>
                        {line}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            </>
          )}
          {subject.kind === "session" && team && machineId && watchLinks && (
            <WatchLinkSection
              machineId={machineId}
              organizationId={team.id}
              team={team.name}
              projectId={subject.projectId}
              sessionId={subject.agent.id}
            />
          )}
          {creator && subject.kind === "session" && connection && (
            <label className="flex items-start gap-3 border-t pt-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">Only me</span>
                <span className="block text-muted-foreground">
                  Hide this chat from everyone else, even in a shared workspace.
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                aria-label="Only me"
                checked={!!(liveAgent ?? subject.agent).onlyMe}
                disabled={busy}
                onChange={(event) => {
                  const onlyMe = event.target.checked;
                  void act(async () => {
                    const result = await connection.requestAgent(
                      { kind: "privacy", sessionId: subject.agent.id, onlyMe },
                      crypto.randomUUID(),
                    );
                    if (result.outcome.status === "error") throw new Error(result.outcome.message);
                  });
                }}
                className="mobile-setting-toggle mt-1 size-4 shrink-0 accent-primary"
              />
            </label>
          )}
          {notice && (
            <p role="status" className="text-sm text-muted-foreground">
              {notice}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

/** Watch, Steer or Admin, each with what it allows, as the mock's role menu. */
function RolePicker({
  value,
  onChange,
  onRemove,
  disabled,
}: {
  value: ShareRole | null;
  onChange: (role: ShareRole) => void;
  onRemove?: (() => void) | undefined;
  disabled?: boolean;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button type="button" variant="outline" aria-label="Role" className="gap-1">
          {value ? ROLE_DESCRIPTIONS[value].label : "No access"}
          <ChevronDown className="size-3.5" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 p-1">
        {SHARE_ROLES.map((role) => (
          <DropdownMenuItem
            key={role}
            onSelect={() => onChange(role)}
            className="flex flex-col items-start gap-0.5 px-2 py-1.5"
          >
            <span className="text-sm font-medium">{ROLE_DESCRIPTIONS[role].label}</span>
            <span className="text-xs text-muted-foreground">{ROLE_DESCRIPTIONS[role].allows}</span>
          </DropdownMenuItem>
        ))}
        {onRemove && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onRemove} className="px-2 py-1.5 text-sm">
              Remove access
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Avatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold"
    >
      {initial(name)}
    </span>
  );
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
