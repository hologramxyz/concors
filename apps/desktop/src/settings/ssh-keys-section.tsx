import { EmptyState } from "@/components/ui/empty-state";
import { ApiError, type Organization } from "@concors/api-client";
import { KeyRound, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { useSshKeys } from "@/data/ssh-keys";
import { api } from "@/auth/api";
import { describeAuthError } from "@/auth/auth-state";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { sameSshKey, useDeviceSsh } from "@/machines/device-ssh";
import { Textarea } from "@/components/ui/textarea";
import { formatDate } from "@/lib/format-date";
import { Mono, Section, SettingsCard } from "@/views/settings-primitives";

interface SshKeysSectionProps {
  readonly organization: Organization | undefined;
}

/**
 * Keys for connecting to your machines from your own terminal. Concors never needs them: it manages
 * machines with its own key. Added and removed keys reach running machines within seconds.
 */
export function SshKeysSection({ organization }: SshKeysSectionProps) {
  const organizationId = organization?.id;
  const query = useSshKeys(organizationId);
  const keys = query.data;
  const setKeys = query.resource.set;
  const [actionError, setError] = useState<string | null>(null);
  const error = actionError ?? (query.error ? describeApiError(query.error) : null);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const device = useDeviceSsh(organizationId);
  const setUp = device.supported && !device.registered && (
    <Button size={keys?.length ? "md" : "lg"} disabled={device.settingUp} onClick={device.setUp}>
      <KeyRound data-icon="inline-start" aria-hidden="true" />
      {device.settingUp ? "Setting up…" : "Set up SSH on this computer"}
    </Button>
  );
  const add = (variant: "default" | "outline" | "ghost") => (
    <Button variant={variant} size={keys?.length ? "md" : "lg"} onClick={() => setAdding(true)}>
      {variant !== "ghost" && <Plus data-icon="inline-start" aria-hidden="true" />}
      Add your own key
    </Button>
  );

  return (
    <Section
      title="SSH keys"
      description="Keys for connecting to your machines from your own terminal."
    >
      {error && (
        <p role="alert" className="py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      {keys?.length === 0 ? (
        <EmptyState
          className="min-h-[50dvh]"
          icon={<KeyRound />}
          title="No SSH keys yet"
          description="Add a public key to connect from your own terminal."
          action={setUp || add("default")}
          secondary={setUp && add("ghost")}
        />
      ) : (
        <SettingsCard>
          {keys === null && !error ? (
            <p role="status" className="p-4 text-sm text-muted-foreground">
              Loading keys…
            </p>
          ) : (
            <ul className="flex flex-col divide-y">
              {(keys ?? []).map((key) => (
                <li key={key.id} className="flex items-center justify-between gap-6 px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 font-medium">
                      <KeyRound className="size-ds-icon-xs text-fg-secondary" aria-hidden="true" />
                      <span className="truncate">{key.name}</span>
                      {device.key && sameSshKey(key.publicKey, device.key.publicKey) && (
                        <Badge variant="secondary">This computer</Badge>
                      )}
                    </div>
                    <div className="selectable mt-0.5 flex gap-2 truncate text-xs text-muted-foreground">
                      <Mono>{key.type}</Mono>
                      <span className="min-w-0 truncate">
                        <Mono>{key.fingerprint}</Mono>
                      </span>
                      <span className="shrink-0">Added {formatDate(key.createdAt)}</span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Remove ${key.name}`}
                    disabled={removing === key.id}
                    onClick={() => {
                      setRemoving(key.id);
                      setError(null);
                      void api
                        .removeSshKey(key.id)
                        .then(() =>
                          setKeys((current) => (current ?? []).filter((k) => k.id !== key.id)),
                        )
                        .catch((cause: unknown) => setError(describeApiError(cause)))
                        .finally(() => setRemoving(null));
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div data-empty-state-actions className="flex flex-wrap items-center gap-2 border-t p-4">
            {setUp}
            {add("outline")}
          </div>
        </SettingsCard>
      )}
      {device.error && (
        <p role="alert" className="pb-2 text-sm break-words text-destructive">
          {device.error}
        </p>
      )}

      {adding && (
        <AddSshKeyDialog
          onAdd={async (input) => {
            const key = await api
              .addSshKey(organizationId === undefined ? input : { ...input, organizationId })
              .catch((cause: unknown) => {
                throw new Error(describeApiError(cause));
              });
            setKeys((current) => [...(current ?? []), key]);
          }}
          onClose={() => setAdding(false)}
        />
      )}
    </Section>
  );
}

function AddSshKeyDialog({
  onAdd,
  onClose,
}: {
  readonly onAdd: (input: { name: string; publicKey: string }) => Promise<void>;
  readonly onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add SSH key</DialogTitle>
          <DialogDescription>
            Paste a public key, usually the contents of <Mono>~/.ssh/id_ed25519.pub</Mono>. The
            private key never leaves your computer.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            setPending(true);
            setError(null);
            onAdd({
              name: String(data.get("name") ?? "").trim(),
              publicKey: String(data.get("publicKey") ?? "").trim(),
            })
              .then(onClose)
              .catch((cause: unknown) => {
                setError(cause instanceof Error ? cause.message : "Could not add the key");
              })
              .finally(() => setPending(false));
          }}
        >
          <label className="block space-y-2 text-sm">
            <span>Name</span>
            <Input
              name="name"
              placeholder="Work laptop"
              required
              maxLength={64}
              autoFocus
              disabled={pending}
            />
          </label>
          <label className="block space-y-2 text-sm">
            <span>Public key</span>
            <Textarea
              name="publicKey"
              required
              rows={4}
              spellCheck={false}
              placeholder="ssh-ed25519 AAAA… you@laptop"
              className="font-mono text-xs"
              disabled={pending}
            />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Adding…" : "Add key"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function describeApiError(cause: unknown): string {
  if (cause instanceof ApiError && cause.status < 500) return cause.message;
  return describeAuthError(cause);
}
