import { Cloud, Laptop } from "lucide-react";
import { DevinIcon, GrokIcon } from "./provider-mark";

export const runners = {
  cloud: {
    icon: Cloud,
    label: "Concors Cloud",
    description: "Always online. Uses Concors credits.",
  },
  local: {
    icon: Laptop,
    label: "Your computer",
    description: "Uses your agent subscription or API key.",
  },
  "grok-bot": {
    icon: GrokIcon,
    label: "Grok Bot",
    description: "Connect an existing Grok Bot routine.",
  },
  devin: { icon: DevinIcon, label: "Devin", description: "Connect your Devin account." },
} as const;
export type Runner = keyof typeof runners;
