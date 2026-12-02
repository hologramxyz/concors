import { useState } from "react";

import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { useApiResource } from "@/data/api-resource";
import { SettingsCard } from "@/views/settings-primitives";

/**
 * Teams that invited the signed-in person, in Settings → Account. Joining one adds them to the
 * team, and whatever was already shared with their address becomes theirs.
 */
export function Invitations({ onJoined }: { onJoined: (organizationId: string) => void }) {
  const list = useApiResource("my-invitations", () => api.listMyInvitations());
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invitations = list.data ?? [];
  if (!invitations.length && !error) return null;
  const answer = async (id: string, accept: boolean) => {
    setBusy(id);
    setError(null);
    try {
      const organizationId = await api.answerInvitation(id, accept);
      await list.refresh();
      // Joined: the team becomes the active organization, which also reloads the list of them.
      if (accept) onJoined(organizationId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not answer the invitation");
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {invitations.map((invitation) => (
        <SettingsCard
          key={invitation.id}
          className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium text-foreground">
              {invitation.inviterName} invited you to {invitation.organizationName}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Join to see what they share with you there.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="outline"
              disabled={busy !== null}
              onClick={() => void answer(invitation.id, false)}
            >
              Decline
            </Button>
            <Button disabled={busy !== null} onClick={() => void answer(invitation.id, true)}>
              Join
            </Button>
          </div>
        </SettingsCard>
      ))}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </>
  );
}
