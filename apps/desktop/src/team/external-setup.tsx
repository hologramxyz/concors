import { useRef, useState } from "react";
import { Select, SelectOption } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { StepList } from "./step-list";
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
  if (link.state === "expired") return <Notice>This link expired. Copy a new prompt.</Notice>;
  return (
    <div className={fieldStack} ref={reveal}>
      <StepList label="Connection progress" steps={setupSteps(link.state)} />
      {link.detail && <Notice tone="warning">{link.detail}</Notice>}
      <CopyField label="Prompt" value={link.prompt} multiline />
      <p className={fieldHelp}>
        {link.copied ? "Paste it into " + bot + "." : "Copy it into " + bot + "."} The link works
        once and expires in 24 hours; a new prompt replaces it.
        {provider === "devin" ? " Devin asks you to approve its webhook once." : ""}
      </p>
    </div>
  );
}

export function ExternalSetup({
  provider,
  replies = false,
  connect,
  draft,
  onDraft,
}: {
  provider: ExternalProvider;
  replies?: boolean;
  /** What was typed for this provider earlier in the same dialog, by field, and how to keep more. */
  draft?: Record<string, string> | undefined;
  onDraft?: (field: string, value: string) => void;
  /** Present when the server lets a bot connect itself from a copied prompt. */
  connect?: { mode: ConnectMode; onMode: (mode: ConnectMode) => void; link: SetupLink | null };
}) {
  const [mode, setMode] = useState(draft?.["mode"] ?? (connect ? "automation" : "session"));
  const fields = useRef<HTMLDivElement>(null);
  const kept = (field: string) => ({
    defaultValue: draft?.[field],
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onDraft?.(field, event.target.value),
  });
  const devin = provider === "devin";
  // The prompt path hands back a webhook, so pasting one is the like-for-like backup.
  const session = devin && (!replies || mode === "session");
  const prompt = connect?.mode === "prompt";
  const bot = runners[provider].label;
  return (
    <div key={provider} className={fieldStack}>
      {prompt && connect.link && <PromptProgress provider={provider} link={connect.link} />}
      {prompt && !connect.link && (
        <p className={fieldHelp}>
          Copy one prompt into {bot}. It connects itself
          {devin ? " and asks you to approve its webhook once." : ", so you paste no key here."}
        </p>
      )}
      {!prompt && !devin && (
        <p className={fieldHelp}>
          Ask Grok Bot to create a routine with a webhook trigger, then copy the routine’s URL and
          key here.
        </p>
      )}
      {!prompt && connect?.link?.state === "manual" && (
        <Notice>{bot} could not connect itself. Paste its webhook and key here.</Notice>
      )}
      {!prompt && (
        <div ref={fields} className={fieldStack}>
          {devin && replies && (
            <Field label="Connection">
              <Select
                aria-label="Connection"
                value={mode}
                onValueChange={(next) => {
                  setMode(next);
                  onDraft?.("mode", next);
                }}
              >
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
                  {...kept("organization")}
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
                  {...kept("maxAcu")}
                  defaultValue={draft?.["maxAcu"] ?? 5}
                />
              </Field>
            </div>
          ) : (
            <Field label={devin ? "Automation webhook" : "Routine webhook"}>
              <Input
                required
                type="url"
                name="webhook"
                {...kept("webhook")}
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
              {...kept(session ? "sessionKey" : "webhookKey")}
              placeholder={session ? "Service user key" : "Key or Bearer header"}
              spellCheck={false}
            />
          </Field>
        </div>
      )}
      {!prompt && (
        <p className="text-xs text-fg-secondary">
          {session
            ? "Devin bills your organization up to the session limit. Use a dedicated key with UseDevinSessions. Follow-ups require ManageOrgSessions, which grants wider access to organization sessions."
            : replies
              ? "Each message triggers a separate run billed by your provider. After connecting, set up replies from the chat."
              : "Set the routine to read the message field. Check Grok Bot for results and approvals."}{" "}
          Only messages to this bot are sent. Concors encrypts the key on the server.
        </p>
      )}
      {connect && (
        // Copying a prompt is the way in; pasting a webhook is the backup, one press away.
        <Button
          type="button"
          variant="link"
          // No side padding: the link starts where the text and fields above it do.
          className="justify-self-start px-0"
          onClick={() => {
            connect.onMode(prompt ? "paste" : "prompt");
            // The fields to fill in open below the fold of a short dialog: bring them to the person.
            // The link sits under them, so focus moves up to the first one: Tab would skip them.
            if (prompt)
              requestAnimationFrame(() => {
                fields.current
                  ?.querySelector<HTMLElement>("button, input")
                  ?.focus({ preventScroll: true });
                fields.current?.scrollIntoView({ block: "nearest" });
              });
          }}
        >
          {prompt ? "Paste a webhook instead" : "Copy a prompt instead"}
        </Button>
      )}
    </div>
  );
}
