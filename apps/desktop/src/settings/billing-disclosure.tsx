import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Details } from "@/components/ui/details";

export function BillingDisclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Details className="group">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-ds-3 px-ds-4 py-ds-3 text-ui font-medium hover:bg-fill-hover focus-visible:ring-1 focus-visible:ring-focus focus-visible:outline-none focus-visible:ring-inset [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown
          aria-hidden
          className="size-ds-icon-sm text-fg-secondary transition-transform duration-(--ds-motion-duration-quick) ease-ds-move group-data-expanded:rotate-180 motion-reduce:transition-none"
        />
      </summary>
      {children}
    </Details>
  );
}
