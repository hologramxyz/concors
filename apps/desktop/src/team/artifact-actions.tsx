import { useState, type ReactNode } from "react";
import { Ellipsis, Trash2 } from "lucide-react";
import type { TeamView } from "@concors/api-client";
import { api } from "@/auth/api";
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

export function ArtifactActions({ artifact, personal }: { artifact: Artifact; personal: boolean }) {
  const { team, solo, data, soloData } = useTeam();
  const space = personal ? solo : team;
  const [mode, setMode] = useState<"delete" | null>(null);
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
          <DropdownMenuItem variant="destructive" onSelect={() => setMode("delete")}>
            <Trash2 /> Delete…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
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
