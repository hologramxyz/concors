/** The chat a `concors://session/<id>` link names, as a bot reporting on its work writes one. */
export function linkedSession(href: string): string | null {
  return /^concors:\/\/session\/([0-9a-f-]{36})$/i.exec(href)?.[1] ?? null;
}
