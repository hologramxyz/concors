import { useRef, useState } from "react";
import { activeOrganization, type SignedInAuth } from "@/auth/auth-state";
import { Badge } from "@/components/ui/badge";
import { MobileSelect } from "./select";

/** Account and Settings use the same organization drawer, never a separate team model. */
export function MobileOrganizationPicker({
  auth,
  onSelect,
}: {
  auth: SignedInAuth;
  onSelect(id: string): unknown;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef(false);
  const organization = activeOrganization(auth);
  const select = async (id: string) => {
    if (pending.current || id === organization?.id) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await onSelect(id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not switch organization");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="min-w-0 space-y-2">
      <MobileSelect
        label="Organization"
        presentation="sheet"
        value={organization?.id ?? ""}
        placeholder="Choose an organization"
        disabled={busy || !auth.organizations.length}
        onValueChange={(id) => void select(id)}
        groups={[
          {
            label: "Your organizations",
            options: auth.organizations.map((item) => ({
              value: item.id,
              label: item.name,
              ...(item.isPersonal && { tag: "Personal" }),
              // Only a role other than the default is tagged: a plain member shows none.
              ...(item.role && item.role.toLowerCase() !== "member"
                ? {
                    trailing: (
                      <Badge variant="secondary">
                        {item.role.charAt(0).toUpperCase() + item.role.slice(1)}
                      </Badge>
                    ),
                  }
                : {}),
            })),
          },
        ]}
      />
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          Switching organization…
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
