import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { copyText } from "@/lib/clipboard";

export function CopyField({
  label,
  value,
  secret,
}: {
  label: string;
  value: string;
  secret?: boolean;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <div className="grid gap-1.5 text-ui">
      <span>{label}</span>
      <div className="flex items-center gap-2">
        <Input
          readOnly
          type={secret ? "password" : "text"}
          autoComplete="off"
          aria-label={label}
          value={value}
          onFocus={(e) => e.target.select()}
          className="font-mono text-xs"
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={"Copy " + label}
          onClick={() =>
            void copyText(value).then(
              () => setStatus("copied"),
              () => setStatus("failed"),
            )
          }
        >
          {status === "copied" ? <Check /> : <Copy />}
        </Button>
      </div>
      {status === "failed" && <span role="alert">Select the text and copy it manually.</span>}
    </div>
  );
}
