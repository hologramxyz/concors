import { useState, type ReactNode } from "react";
import { Ellipsis, Pencil, Share2, Trash2 } from "lucide-react";
import type { TeamView } from "@concors/api-client";
import { apiCache } from "@/data/api-resource";
import { api } from "@/auth/api";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useTeam } from "./state";
import { useSubmit } from "./use-submit";

type Artifact = TeamView["artifacts"][number];

const field = "grid min-w-0 grid-cols-1 gap-1.5 text-ui";

function required(form: FormData, key: string) {
  const value = String(form.get(key) ?? "").trim();
  if (!value) throw new Error("Enter a " + key + ".");
  return value;
}

function link(form: FormData) {
  const value = required(form, "url");
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.searchParams.has("access_token") ||
    new URLSearchParams(url.hash.slice(1)).has("access_token") ||
    /(^|\.)localhost$|^127\.|^0\.0\.0\.0$|^\[::1?\]$/.test(url.hostname.replace(/\.$/, ""))
  )
    throw new Error("Use an HTTPS link without credentials that others can open.");
  return value;
}

function LinkField({ url }: { url: string }) {
  return (
    <label className={field}>
      HTTPS link
      <Input
        required
        name="url"
        type="url"
        defaultValue={url}
        maxLength={2048}
        placeholder="https://…"
      />
    </label>
  );
}

function ArtifactDialog({
  title,
  description,
  action,
  destructive,
  close,
  submit,
  children,
}: {
  title: string;
  description: string;
  action: string;
  destructive?: boolean;
  close: () => void;
  submit: (form: FormData) => Promise<void>;
  children?: ReactNode;
}) {
  const { busy, error, onSubmit } = useSubmit(async (form) => {
    await submit(form);
    close();
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid min-w-0 grid-cols-1 gap-4">
          {children}
          {error && (
            <p role="alert" className="text-ui wrap-anywhere text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy} variant={destructive ? "destructive" : "default"}>
              {busy ? "Working…" : action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export type ShareSource = Pick<Artifact, "id" | "title" | "url"> | { title: string };

export function ShareArtifactDialog({
  source,
  close,
  onShared,
}: {
  source: ShareSource;
  close: () => void;
  onShared: (team: { id: string; name: string }) => void;
}) {
  const { home } = useTeam();
  const teams = home.data?.teams ?? [];
  const saved = "id" in source;
  return (
    <ArtifactDialog
      title="Share with team"
      description={
        saved
          ? `Everyone on the team can view, edit or delete a copy of “${source.title}”. Your personal version stays private and won’t sync with the copy.`
          : `To share “${source.title}”, enter a deployed link your team can open. Sharing a link doesn’t grant access to this machine.`
      }
      action="Share"
      close={close}
      submit={async (form) => {
        const destination = teams.find((t) => t.id === form.get("team"));
        if (!destination) throw new Error("Choose a team.");
        await api.teamCommand(destination.id, {
          kind: "share_artifact",
          source: saved ? { id: source.id } : { title: source.title, url: link(form) },
        });
        apiCache().invalidate("team:" + destination.id);
        onShared(destination);
      }}
    >
      <label className={field}>
        Team
        <select
          name="team"
          required
          defaultValue={teams.length === 1 ? teams[0]?.id : ""}
          className="h-9 w-full min-w-0 truncate rounded-md border bg-background px-2"
        >
          <option disabled value="">
            Choose a team
          </option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {saved ? (
        source.url && (
          <p className="text-xs wrap-anywhere text-muted-foreground">
            Sharing the link won’t change access to the linked page.
          </p>
        )
      ) : (
        <LinkField url="" />
      )}
    </ArtifactDialog>
  );
}

export function ArtifactActions({
  artifact,
  personal,
  onShare,
}: {
  artifact: Artifact;
  personal: boolean;
  onShare?: ((source: ShareSource) => void) | undefined;
}) {
  const { team, solo, data, soloData } = useTeam();
  const space = personal ? solo : team;
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  if (!space) return null;
  const close = () => setMode(null);
  const refresh = () => (personal ? soloData : data).resource.invalidate();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${artifact.title}`}>
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {personal && onShare && (
            <DropdownMenuItem onSelect={() => onShare(artifact)}>
              <Share2 /> Share with team…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setMode("edit")}>
            <Pencil /> Edit…
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setMode("delete")}>
            <Trash2 /> Delete…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode === "edit" && (
        <ArtifactDialog
          title={artifact.url ? "Edit link" : "Edit note"}
          description={
            personal
              ? "Only your personal copy will change."
              : `Everyone in ${space.name} will see your changes.`
          }
          action="Save changes"
          close={close}
          submit={async (form) => {
            await api.teamCommand(space.id, {
              kind: "update_artifact",
              id: artifact.id,
              title: required(form, "title"),
              content: artifact.url ? { url: link(form) } : { body: required(form, "note") },
            });
            refresh();
          }}
        >
          <label className={field}>
            Title
            <Input required name="title" defaultValue={artifact.title} maxLength={120} />
          </label>
          {artifact.url ? (
            <LinkField url={artifact.url} />
          ) : (
            <label className={field}>
              Note
              <Textarea
                required
                name="note"
                defaultValue={artifact.body ?? ""}
                maxLength={4000}
                className="max-h-[40dvh] min-h-36"
              />
            </label>
          )}
        </ArtifactDialog>
      )}
      {mode === "delete" && (
        <ArtifactDialog
          title={artifact.url ? "Delete link?" : "Delete note?"}
          description={
            personal
              ? `This permanently deletes “${artifact.title}” from your personal artifacts. Any team copies will stay available.`
              : `This permanently deletes “${artifact.title}” for everyone in ${space.name}.`
          }
          action="Delete"
          destructive
          close={close}
          submit={async () => {
            await api.teamCommand(space.id, { kind: "delete_artifact", id: artifact.id });
            refresh();
          }}
        />
      )}
    </>
  );
}
