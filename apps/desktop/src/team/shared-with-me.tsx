import { AgentProviderIdSchema } from "@concors/protocol";
import { MessageSquare } from "lucide-react";
import { ProviderIcon } from "@/agents/provider-icon";
import { SidebarItem } from "@/components/ui/sidebar-item";
import type { ChatShare } from "@concors/api-client";
import { useSharing } from "./sharing";
import { useTeam } from "./state";

/** Chats other people gave this person, with read or steer access. A chat posted to a
 * channel stays in that channel: only a chat given to the person by name belongs here. */
export function sharedWithMe(shares: readonly ChatShare[], user: string) {
  return shares.filter(
    (s) => !s.revoked && s.hostId !== user && s.to?.kind === "person" && s.to.id === user,
  );
}

/** Other people's chats sit under Projects beside this person's own. */
export function SharedWithMe() {
  const sharing = useSharing();
  const members = useTeam().data.data?.members;
  if (!sharing) return null;
  const chats = sharedWithMe(sharing.shares, sharing.user);
  if (!chats.length) return null;
  return (
    <section aria-label="Shared with you" className="space-y-0.5">
      <p className="px-ds-2 pt-ds-2 ds-sidebar-meta text-fg-secondary">Shared with you</p>
      {chats.map((share) => {
        const provider = AgentProviderIdSchema.safeParse(share.provider);
        const host = members?.find((m) => m.id === share.hostId)?.name;
        return (
          <SidebarItem
            key={share.id}
            selected={sharing.selectedId === share.id}
            title={share.title + (host ? " from " + host : "")}
            icon={
              provider.success ? (
                <ProviderIcon provider={provider.data} />
              ) : (
                <MessageSquare aria-hidden className="size-ds-icon-sm" />
              )
            }
            label={<span className="ds-sidebar-name">{share.title}</span>}
            trailing={
              <span className="shrink-0 ds-sidebar-meta text-fg-secondary">
                {share.access === "steer" ? "Can steer" : "Can read"}
              </span>
            }
            onClick={() => sharing.select(share.id)}
          />
        );
      })}
    </section>
  );
}
