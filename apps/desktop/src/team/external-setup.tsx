import type { ExternalProvider } from "./external-provider";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export function ExternalSetup({ provider }: { provider: ExternalProvider }) {
  const devin = provider === "devin";
  return (
    <div key={provider} className={fieldStack}>
      {devin ? (
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-ds-3">
          <Field label="Organization ID">
            <Input
              required
              name="organization"
              placeholder="org-…"
              autoComplete="off"
              spellCheck={false}
            />
          </Field>
          <Field label="ACU limit">
            <Input
              type="number"
              required
              name="maxAcu"
              min={1}
              max={100}
              step={1}
              defaultValue={5}
            />
          </Field>
        </div>
      ) : (
        <Field label="Routine webhook">
          <Input
            required
            type="url"
            name="webhook"
            placeholder="https://…"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
      )}
      <Field label={devin ? "Devin API key" : "Webhook key"}>
        <Input
          type="password"
          required
          name="providerKey"
          autoComplete="off"
          maxLength={2055}
          placeholder={devin ? "Service user key" : "Key or Bearer header"}
          spellCheck={false}
        />
      </Field>
      <p className="text-xs text-fg-secondary">
        {devin
          ? "Each bot uses one Devin session. Devin bills your organization up to the limit you set. Use a key with session access only to the repositories you need."
          : "Each message goes to this Grok Bot routine. Set it to read the message field. Results and approvals stay in Grok Bot."}{" "}
        Only your messages are sent. Concors encrypts the key on the server.
      </p>
    </div>
  );
}
