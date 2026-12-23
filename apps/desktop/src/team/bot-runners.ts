import { Cloud, Laptop, Code, Zap } from "lucide-react";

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
    icon: Zap,
    label: "Grok Bot",
    description: "Connect an existing Grok Bot routine.",
  },
  devin: { icon: Code, label: "Devin", description: "Connect your Devin account." },
} as const;
export type Runner = keyof typeof runners;
