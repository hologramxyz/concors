import { EmptyState } from "@/components/ui/empty-state";
import { useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { QUICK_EMOJIS } from "./emojis";

const groups = [
  [
    "Quick picks",
    QUICK_EMOJIS.join(" "),
    "thumbsup like yes|fire hot|eyes looking|check done|party tada|heart love|rocket ship|raised hands|laugh joy|thinking|hundred|clap|lightning|pray thanks|sparkles|idea bulb",
  ],
  [
    "Faces",
    "😀 😁 😅 🤣 😊 😍 🥹 😎 🥳 😇 😌 😏 😜 🤓 🫡 🫠 😮 😬 🙄 😴 😭 😱 😤 😡 🤯 🥲 🤗 😔 🥺 🫣 🤩 😆 🤭 🤨 😢 😵‍💫",
    "grin|smile|sweat|rofl laugh|blush|heart eyes|happy tears|cool sunglasses|party|angel|relieved|smirk|wink tongue|nerd|salute|melting|wow|grimace|roll eyes|sleep|cry sob|scream|triumph|angry|mind blown|tear|hug|sad|please|peek|star eyes|laugh|giggle|skeptical|cry|dizzy",
  ],
  [
    "Hands & hearts",
    "👋 👎 👌 🤌 🤞 ✌️ 🤟 🤘 💪 🤝 👊 🫶 👇 👆 👉 🫰 💔 🧡 💛 💚 💙 💜 🖤 🤍 🩷",
    "wave hello|thumbsdown dislike no|ok|pinch|fingers crossed|peace|love|rock|muscle|handshake|punch|heart hands|down|up|right|love|broken heart|orange heart|yellow heart|green heart|blue heart|purple heart|black heart|white heart|pink heart",
  ],
  [
    "Work & play",
    "🟢 🟡 🔴 ❌ ⏳ 🚧 🛠️ 🔍 🐛 🎯 📝 📌 🗓️ 🏁 🏆 🥇 🌟 💥 💻 🎨 🧪 📈 💬 💰 🔔 🎁 🎂 ☕ 🍕 🍻 🌈 ☀️ 🐶 🐱 🦄 🐳 🦖 🐝 🌱 🌻 🌍",
    "green|yellow|red|cross no|wait hourglass|construction|tools|search|bug|target|memo|pin|calendar|finish|trophy|gold|star|boom|computer|design|test|growth|chat|money|bell|gift|cake|coffee|pizza|cheers|rainbow|sun|dog|cat|unicorn|whale|dinosaur|bee|sprout|flower|earth",
  ],
] as const;
export function EmojiPicker({
  select,
  close,
}: {
  select: (emoji: string) => void;
  close: () => void;
}) {
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase().replaceAll(":", "");
  const matches = groups
    .map(([name, icons, description]) => ({
      name,
      items: icons
        .split(" ")
        .map((emoji, i) => ({ emoji, label: description.split("|")[i] ?? "" }))
        .filter(({ emoji, label }) => emoji.includes(search) || label.includes(search)),
    }))
    .filter((g) => g.items.length);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent className="max-h-[80dvh] gap-3 overflow-hidden p-4 sm:max-w-[352px]">
        <DialogTitle>Choose an emoji</DialogTitle>
        <Input
          placeholder="Search emoji"
          aria-label="Search emoji"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            const first = matches[0]?.items[0];
            if (e.key === "Enter" && first) {
              e.preventDefault();
              select(first.emoji);
              close();
            }
          }}
        />
        <div className="h-[min(42dvh,320px)] overflow-y-auto">
          {matches.map((g) => (
            <div key={g.name}>
              <p className="py-2 text-xs font-medium text-muted-foreground">{g.name}</p>
              <div className="grid grid-cols-7 gap-0.5">
                {g.items.map(({ emoji, label }) => (
                  <button
                    type="button"
                    key={emoji}
                    title={label}
                    className="rounded-md py-1.5 text-xl hover:bg-muted focus-visible:bg-muted"
                    onClick={() => {
                      select(emoji);
                      close();
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          ))}
          {!matches.length && <EmptyState compact title="No matching emoji" inset="flush" />}
        </div>
      </DialogContent>
    </Dialog>
  );
}
