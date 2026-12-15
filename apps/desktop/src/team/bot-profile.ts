const value = (f: FormData, key: string) => String(f.get(key) ?? "").trim();

export function botProfile(form: FormData) {
  const instructions = value(form, "instructions");
  if (!instructions) throw new Error("Describe the bot’s responsibilities.");
  return { name: value(form, "name").toLowerCase(), role: value(form, "role"), instructions };
}
