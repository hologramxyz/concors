/**
 * A failure in plain words, for cards, rows and notices; the raw error stays where it is opened.
 * A process that exited or lost its connection stopped unexpectedly; a start that timed out took
 * too long to start; a permission request whose channel closed was the approval request closing.
 * Anything else, or no error at all, went wrong.
 */
export function failureWords(error: string | null | undefined): string {
  const text = error ?? "";
  if (/(permission|approval)[^\n]*(closed|cancel|abort)|stream closed/i.test(text))
    return "The approval request was closed";
  if (
    /(start|startup|launch|initiali[sz]|spawn)[^\n]*time(d)? ?out|time(d)? ?out[^\n]*(start|launch|initiali[sz])/i.test(
      text,
    )
  )
    return "Took too long to start";
  if (
    /exited|exit code|killed|SIGTERM|SIGKILL|connection (closed|ended|lost|reset)|disconnect|ECONNRESET|EPIPE|socket hang up|daemon restarted|terminated|crashed/i.test(
      text,
    )
  )
    return "Stopped unexpectedly";
  return "Something went wrong";
}
