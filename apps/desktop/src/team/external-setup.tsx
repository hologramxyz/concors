import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "cn";
import { Select, SelectOption } from "@/components/ui/select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Notice } from "@/components/ui/notice";
import { StatusMark } from "@/components/ui/status-mark";
import {
  setupSteps,
  type ConnectMode,
  type ExternalProvider,
  type SetupLink,
} from "./external-provider";
import { runners } from "./bot-runners";
import { Field, fieldHelp, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { CopyField } from "./copy-field";

// The steps open below the fold of a short dialog: bring them to the person once. Declared
// outside the component so the status poll's rerenders do not pull the dialog back.
const reveal = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: "nearest" });

function PromptProgress({ provider, link }: { provider: ExternalProvider; link: SetupLink }) {
  const bot = runners[provider].label;
  // A dead link's prompt is left out: copying it would send the bot to a link that refuses it.
  if (link.state === "expired")
    return <Notice tone="warning">This link expired. Copy a new prompt.</Notice>;
  return (
    <div className={fieldStack} ref={reveal}>
      <ol aria-label="Connection progress" className="grid gap-ds-2 text-ui">
        {setupSteps(link.state).map((step, index) => (
          <li
            key={index}
            data-status={step.status}
            className={cn(
              "flex items-center gap-ds-2",
              step.status === "pending" && "text-fg-secondary",
            )}
          >
            <span className="grid size-ds-4 shrink-0 place-items-center">
              {step.status === "done" ? (
                <Check aria-label="Done" className="size-ds-icon-sm" />
              ) : step.status === "working" ? (
                <StatusMark status="working" label="Waiting" />
              ) : null}
            </span>
            {step.label}
          </li>
        ))}
      </ol>
      {link.detail && <Notice tone="warning">{link.detail}</Notice>}
      <CopyField label="Prompt" value={link.prompt} multiline />
      <p className={fieldHelp}>
        {link.copied ? "Paste it into " + bot + "." : "Copy it into " + bot + "."} The link works
        once and expires in 24 hours.
        {provider === "devin" ? " Devin asks you to approve its webhook once." : ""}
      </p>
    </div>
  );
}

export function ExternalSetup({
  provider,
  replies = false,
  connect,
}: {
  provider: ExternalProvider;
  replies?: boolean;
  /** Present when the server lets a bot connect itself from a copied prompt. */
  connect?: { mode: ConnectMode; onMode: (mode: ConnectMode) => void; link: SetupLink | null };
}) {
  const [mode, setMode] = useState(connect ? "automation" : "session");
  const devin = provider === "devin";
  // The prompt path hands back a webhook, so pasting one is the like-for-like backup.
  const session = devin && (!replies || mode === "session");
  const prompt = connect?.mode === "prompt";
  const bot = runners[provider].label;
  return (
    <div key={provider} className={fieldStack}>
      {connect && (
        <SegmentedControl
          aria-label="How to connect"
          className="w-full"
          value={connect.mode}
          onValueChange={connect.onMode}
          options={[
            { value: "prompt", label: "Copy a prompt" },
            { value: "paste", label: "Paste a webhook" },
          ]}
        />
      )}
      {prompt && connect.link && <PromptProgress provider={provider} link={connect.link} />}
      {prompt && !connect.link && (
        <p className={fieldHelp}>
          Copy one prompt into {bot}. It connects itself, so you paste no key here.
          {devin
            ? " Devin asks you to approve its webhook once."
            : " If it cannot read its own webhook, paste it here instead."}
        </p>
      )}
      {!prompt && connect?.link?.state === "manual" && (
        <Notice>{bot} could not connect itself. Paste its webhook and key here.</Notice>
      )}
      {!prompt && devin && replies && (
        <Field label="Connection">
          <Select aria-label="Connection" value={mode} onValueChange={setMode}>
            <SelectOption value="session">New session</SelectOption>
            <SelectOption value="automation">Existing automation</SelectOption>
          </Select>
        </Field>
      )}
      {prompt ? null : session ? (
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
      {!prompt && (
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
      )}
      {!prompt && (
        <p className="text-xs text-fg-secondary">
          {session
            ? "Devin bills your organization up to the session limit. Use a dedicated key with UseDevinSessions. Follow-ups require ManageOrgSessions, which grants wider access to organization sessions."
            : replies
              ? "Each message triggers a separate run billed by your provider. After connecting, open Bot settings to set up replies via MCP."
              : "Set the routine to read the message field. Check Grok Bot for results and approvals."}{" "}
          Only messages to this bot are sent. Concors encrypts the key on the server.
        </p>
      )}
    </div>
  );
}
