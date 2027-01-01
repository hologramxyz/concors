import { useEffect, useRef, useState } from "react";
import { Select, SelectOption } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { StepList } from "./step-list";
import {
  connectionMode,
  setupSteps,
  type ConnectMode,
  type ExternalProvider,
  type SetupLink,
} from "./external-provider";
import { runners } from "./bot-runners";
import { Field, fieldHelp, fieldStack } from "@/components/ui/form-field";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/clipboard";
import { cn } from "cn";

// The steps open below the fold of a short dialog: bring them to the person once. Declared
// outside the component so the status poll's rerenders do not pull the dialog back.
const reveal = (el: HTMLDivElement | null) => el?.scrollIntoView({ block: "nearest" });

/** A prompt's first sentence and its link without the scheme, for a box too small for the whole. */
function promptPreview(prompt: string) {
  const url = /https?:\/\/(\S+)/.exec(prompt)?.[1] ?? "";
  return { says: prompt.split("\n")[0] ?? "", link: url };
}

/** What the bot is sent, shown before it is copied: the link itself is made on copy. */
function PromptCard({
  provider,
  link,
  copy = { busy: false, ready: true },
}: {
  provider: ExternalProvider;
  link: SetupLink | null;
  copy?: { busy: boolean; ready: boolean } | undefined;
}) {
  const bot = runners[provider].label;
  const [again, setAgain] = useState<false | "same" | "new">(false);
  // How the last copy of a link went here; before one, how its first copy went.
  const [tried, setTried] = useState<{ id: string; ok: boolean }>();
  useEffect(() => {
    if (!again) return;
    const timeout = setTimeout(() => setAgain(false), 1600);
    return () => clearTimeout(timeout);
  }, [again]);
  // "Get a new prompt" replaces what is on the clipboard, and the two shortened prompts look
  // alike, so the button says the new one was copied.
  const [renewing, setRenewing] = useState(false);
  if (copy.busy && link && !renewing) {
    setRenewing(true);
    // An earlier copy, or refusal, is not about the prompt being fetched now.
    setAgain(false);
    setTried(undefined);
  }
  if (!copy.busy && renewing) {
    setRenewing(false);
    setAgain(link?.copied ? "new" : false);
  }
  const live = link && link.state !== "expired" ? link : null;
  const preview = promptPreview(live?.prompt ?? "");
  const copied = !!live && (tried?.id === live.id ? tried.ok : live.copied);
  const manual = !!live && !copied;
  return (
    <div className={fieldStack} ref={link ? reveal : undefined}>
      {link?.state === "expired" && <Notice>This link expired. Copy a new prompt.</Notice>}
      {live ? (
        // The whole prompt is what gets copied. The box shows what it says, with the link cut
        // short on purpose: nobody reads 43 random characters, and a full one overflows a phone.
        // Where the clipboard refused, the whole prompt is here to select by hand instead.
        <p
          aria-label="Prompt"
          // Where copying failed this is the only way to the prompt, so Tab reaches it and
          // selects it, ready for the keyboard's own copy.
          tabIndex={manual ? 0 : undefined}
          onFocus={
            manual ? (event) => getSelection()?.selectAllChildren(event.currentTarget) : undefined
          }
          className={cn(
            "rounded-ds-md bg-fill-control p-ds-3 font-mono text-xs text-fg-secondary",
            manual &&
              "wrap-anywhere whitespace-pre-wrap text-fg-primary select-all focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-focus focus-visible:outline-solid",
          )}
        >
          {manual ? (
            live.prompt
          ) : (
            <>
              {preview.says}
              <span className="block truncate text-fg-primary">{preview.link}</span>
            </>
          )}
        </p>
      ) : (
        !link && (
          <p className="rounded-ds-md bg-fill-control p-ds-3 font-mono text-xs text-fg-secondary">
            Connect yourself to Concors as a bot: fetch this link and follow the steps it returns.
            <span className="block text-fg-primary">A one-time link is added when you copy.</span>
          </p>
        )
      )}
      {live ? (
        <Button
          type="button"
          size="lg"
          className="w-full"
          onClick={() =>
            void copyText(live.prompt).then(
              () => (setTried({ id: live.id, ok: true }), setAgain("same")),
              () => setTried({ id: live.id, ok: false }),
            )
          }
        >
          {again === "new" ? "New prompt copied" : again ? "Copied" : "Copy prompt"}
        </Button>
      ) : (
        <Button type="submit" size="lg" className="w-full" disabled={!copy.ready}>
          {copy.busy ? "Copying…" : link ? "Copy a new prompt" : "Copy prompt"}
        </Button>
      )}
      {live ? (
        <>
          <p className={fieldHelp}>
            {manual ? "Copying did not work here. Select the prompt and paste it" : "Paste it"} into{" "}
            {bot}. The link works once and expires in 24 hours.
            {/* In the help line, not under the steps: there it fell below the dialog's fold. On a
                phone it keeps the line's height and takes taps from the area around it. */}{" "}
            <Button
              type="submit"
              variant="link"
              className="mobile-hit-area h-auto min-h-0! overflow-visible p-0 align-baseline text-xs"
              disabled={!copy.ready}
            >
              {copy.busy ? "Copying…" : "Get a new prompt"}
            </Button>
          </p>
          <StepList label="Connection progress" steps={setupSteps(live.state, copied)} />
          {live.detail && <Notice tone="warning">{live.detail}</Notice>}
        </>
      ) : (
        !link && (
          <p className={fieldHelp}>
            Paste it into {bot}. It connects itself
            {provider === "devin"
              ? " and asks you to approve its webhook once."
              : ", so you paste no key here."}
          </p>
        )
      )}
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
  connect?: {
    mode: ConnectMode;
    onMode: (mode: ConnectMode) => void;
    link: SetupLink | null;
    /** The dialog's one action, drawn here under the prompt it copies. */
    copy?: { busy: boolean; ready: boolean };
  };
}) {
  const [mode, setMode] = useState(connectionMode(draft, !!connect));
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
      {prompt && <PromptCard provider={provider} link={connect.link} copy={connect.copy} />}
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
            ? "Devin bills your organization up to the session limit. Use a dedicated key with UseDevinSessions. Follow-ups require ManageOrgSessions, which grants wider access to organization sessions. Tasks lists its sessions only with ViewOrgSessions."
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
