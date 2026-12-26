import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/clipboard";

export function CopyField({
  label,
  value,
  secret,
  multiline,
  onCopy,
}: {
  label: string;
  value: string;
  secret?: boolean;
  multiline?: boolean;
  /** Called once the value is on the clipboard, by the button or by hand. */
  onCopy?: () => void;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed" | "revealed">("idle");
  const revealed = status === "revealed";
  useEffect(() => {
    if (status !== "copied") return;
    const timeout = setTimeout(() => setStatus("idle"), 1600);
    return () => clearTimeout(timeout);
  }, [status]);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-1.5 text-ui">
      <span>{label}</span>
      <div className="flex min-w-0 items-center gap-2">
        {multiline ? (
          <Textarea
            readOnly
            aria-label={label}
            value={value}
            onFocus={(e) => e.target.select()}
            onCopy={onCopy}
            // A long link has no spaces to wrap at, and would push the copy button off a phone.
            // Only such a link is split: ordinary words move to the next line whole.
            className="min-w-0 resize-none text-xs wrap-anywhere"
          />
        ) : (
          <Input
            readOnly
            type={secret && !revealed ? "password" : "text"}
            autoComplete="off"
            aria-label={label}
            value={value}
            onFocus={(e) => e.target.select()}
            onCopy={onCopy}
            className="font-mono text-xs"
          />
        )}
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={"Copy " + label}
          onClick={() =>
            void copyText(value).then(
              () => {
                setStatus("copied");
                onCopy?.();
              },
              () => setStatus("failed"),
            )
          }
        >
          {status === "copied" ? <Check /> : <Copy />}
        </Button>
      </div>
      {(status === "failed" || revealed) && (
        <div className="grid justify-items-start gap-1.5">
          <span role="alert">
            {secret && !revealed
              ? "Show the key to select and copy it manually."
              : "Select the text and copy it manually."}
          </span>
          {secret && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStatus(revealed ? "failed" : "revealed")}
            >
              {revealed ? "Hide key" : "Show key"}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
