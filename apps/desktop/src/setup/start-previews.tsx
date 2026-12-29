import { ChannelName } from "@/team/channel-name";
import { BotAvatar } from "@/team/avatars";
import { Badge } from "@/components/ui/badge";

export function BotPreview({ name, instructions }: { name: string; instructions: string }) {
  return (
    <figure
      aria-label="Bot preview"
      className="relative flex aspect-[4/3] min-w-0 flex-col items-center justify-center gap-ds-2 rounded-ds-lg bg-surface-sunken px-ds-6 pr-(--space-16) text-center"
    >
      <BotAvatar name={name} size={80} animate />
      <strong className="max-w-full truncate text-lg font-medium">{name}</strong>
      <p className="line-clamp-3 max-w-full text-ui wrap-anywhere text-fg-secondary">
        {instructions}
      </p>
      <div
        aria-hidden
        className="absolute right-ds-3 bottom-ds-3 flex max-w-4/5 items-end gap-ds-2"
      >
        <span className="truncate rounded-ds-sm bg-fill-control px-ds-2 py-ds-1 text-xs">
          {name}
        </span>
        <div className="flex shrink-0 flex-col items-center gap-ds-2 rounded-ds-pill bg-surface-raised p-ds-2">
          <BotAvatar name="engineer" size={24} />
          <BotAvatar name="designer" size={24} />
          <BotAvatar name={name} size={28} className="rounded-ds-pill ring-1 ring-fg-primary" />
        </div>
      </div>
    </figure>
  );
}

export function ChannelPreview({ personal }: { personal: boolean }) {
  const channel = {
    name: "design",
    visibility: personal ? ("private" as const) : ("public" as const),
  };
  return (
    <figure
      aria-label="Channel preview"
      className="flex aspect-[4/3] min-w-0 flex-col justify-between gap-ds-4 rounded-ds-lg bg-surface-sunken p-ds-6 text-ui"
    >
      <span className="font-medium">
        <ChannelName channel={channel} />
      </span>
      <div className="flex gap-ds-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-ds-pill bg-fill-control">
          {personal ? "Y" : "M"}
        </span>
        <div>
          <span className="font-medium">{personal ? "You" : "Maya"}</span>
          <p>@reviewer Can we review the new layout?</p>
        </div>
      </div>
      <div className="flex gap-ds-3">
        <BotAvatar name="reviewer" size={32} />
        <div>
          <span className="font-medium">reviewer</span>{" "}
          <Badge variant="secondary" size="sm">
            Bot
          </Badge>
          <p>I’ll check the latest changes.</p>
        </div>
      </div>
      <span className="rounded-ds-lg bg-fill-control p-ds-3 text-fg-secondary">
        Message <ChannelName channel={channel} />
      </span>
    </figure>
  );
}
