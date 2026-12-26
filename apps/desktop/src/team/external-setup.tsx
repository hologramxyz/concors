import { useState } from "react";
import { Select, SelectOption } from "@/components/ui/select";
import type { ExternalProvider } from "./external-provider";
import { Field, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";

export function ExternalSetup({
  provider,
  replies = false,
}: {
  provider: ExternalProvider;
  replies?: boolean;
}) {
  const [mode, setMode] = useState("session");
  const devin = provider === "devin";
  const session = devin && (!replies || mode === "session");
  return (
    <div key={provider} className={fieldStack}>
      {devin && replies && (
        <Field label="Connection">
          <Select aria-label="Connection" value={mode} onValueChange={setMode}>
            <SelectOption value="session">New session</SelectOption>
            <SelectOption value="automation">Existing automation</SelectOption>
          </Select>
        </Field>
      )}
      {session ? (
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] gap-ds-3">
          <Field label="Organization ID">
            <Input
              required
              name="organization"
              placeholder="org_… or org-…"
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
        <Field label={devin ? "Automation webhook" : "Routine webhook"}>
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
      <Field label={session ? "Devin API key" : "Webhook key"}>
        <Input
          type="password"
          required
          name="providerKey"
          autoComplete="off"
          maxLength={2055}
          key={session ? "session" : "webhook"}
          placeholder={session ? "Service user key" : "Key or Bearer header"}
          spellCheck={false}
        />
      </Field>
      <p className="text-xs text-fg-secondary">
        {session
          ? "Devin bills your organization up to the session limit. Use a dedicated key with UseDevinSessions. Follow-ups require ManageOrgSessions, which grants wider access to organization sessions."
          : replies
            ? "Each message triggers a separate run billed by your provider. After connecting, open Bot settings to set up replies via MCP."
            : "Set the routine to read the message field. Check Grok Bot for results and approvals."}{" "}
        Only messages to this bot are sent. Concors encrypts the key on the server.
      </p>
    </div>
  );
}
