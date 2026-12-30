import { Field } from "@/components/ui/form-field";
import { useRef, useState } from "react";
import type { TeamHome } from "@concors/api-client";
import { cn } from "cn";
import { api } from "@/auth/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

type Team = TeamHome["teams"][number];
/** Beside a name it has the small corner; larger, in its settings, the fields'. */
const corner = (size: number) => (size > 24 ? "rounded-ds-md" : "rounded-ds-sm");

export function TeamLogo({
  team,
  size = 20,
}: {
  team: Pick<Team, "name" | "logo">;
  size?: number;
}) {
  const style = { width: size, height: size, fontSize: size / 2 };
  return team.logo?.startsWith("data:image/png;base64,") ? (
    <img
      alt=""
      src={team.logo}
      className={cn("shrink-0 object-cover", corner(size))}
      style={style}
    />
  ) : (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center bg-fg-primary font-medium text-surface",
        corner(size),
      )}
      style={style}
    >
      {/* Trimmed to its capital, as a project's tile is: its line is taller than the small sizes,
          and would push the letter down. */}
      <span className="[text-box:trim-both_cap_alphabetic]">
        {Array.from(team.name.trim())[0]?.toUpperCase()}
      </span>
    </span>
  );
}

async function thumbnail(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw new Error("Choose a PNG, JPEG or WebP under 5 MB.");
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const side = Math.min(image.width, image.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image editing unavailable");
    for (const size of [96, 64, 48]) {
      canvas.width = canvas.height = size;
      ctx.drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size,
      );
      const url = canvas.toDataURL("image/png");
      if (url.length <= 16384) return url;
    }
    throw new Error("Try a simpler image.");
  } finally {
    image.close();
  }
}
export function TeamProfile({ team }: { team: Team }) {
  const { user, home } = useTeam();
  const input = useRef<HTMLInputElement>(null);
  const [name, rename] = useState(team.name);
  const [logo, change] = useState(team.logo ?? null);
  const [error, fail] = useState("");
  const [loading, load] = useState(false);
  const save = useSubmit(async () => {
    await api.teamCommand(team.id, { kind: "profile", name: name.trim(), logo });
    await home.refresh();
  });
  if (team.owner !== user)
    return (
      <div className="flex items-center gap-ds-3 p-ds-4 text-ui">
        <TeamLogo team={team} size={40} />
        <div>
          {team.name}
          <p className="text-xs text-fg-secondary">Only the owner can edit this team.</p>
        </div>
      </div>
    );
  return (
    <form className="grid gap-ds-4 p-ds-4" onSubmit={save.onSubmit}>
      <div className="flex items-center gap-ds-3">
        <TeamLogo team={{ name, logo }} size={48} />
        <input
          className="hidden"
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          aria-label="Team logo"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = "";
            fail("");
            load(true);
            try {
              change(await thumbnail(file));
            } catch (err) {
              fail(err instanceof Error ? err.message : "Could not read image");
            } finally {
              load(false);
            }
          }}
        />
        <Button
          type="button"
          size="md"
          variant="outline"
          disabled={loading || save.busy}
          onClick={() => input.current?.click()}
        >
          {logo ? "Change logo" : "Upload logo"}
        </Button>
        {logo && (
          <Button
            type="button"
            variant="ghost"
            size="md"
            disabled={loading || save.busy}
            onClick={() => {
              change(null);
              fail("");
            }}
          >
            Remove
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-ds-3">
        <Field label="Team name" className="min-w-40 flex-1">
          <Input
            value={name}
            disabled={save.busy}
            required
            maxLength={80}
            onChange={(e) => rename(e.target.value)}
          />
        </Field>
        <Button
          disabled={
            loading ||
            save.busy ||
            !name.trim() ||
            (name.trim() === team.name && logo === (team.logo ?? null))
          }
          type="submit"
        >
          {save.busy ? "Saving…" : "Save changes"}
        </Button>
      </div>
      {(error || save.error) && (
        <span role="alert" className="text-ui text-status-danger">
          {error || save.error}
        </span>
      )}
    </form>
  );
}
