# Decisions

What was settled, and why. To change one, change it here in the same pull request as the code.

- **Buttons are monochrome.** Ink in light, white in dark, one primary per view. Colour is then free to
  mean one thing: something needs you. The one exception is Send in a bot's own chat, in the bot's
  colour as your messages to it are: it says who it goes to, and turns into an ink Stop.
- **One attention colour, the Supervisor bot's.** Yellow (`#FECE00`) by default, for what waits for the
  person and nothing else. Many warm colours at once read as many alarms. `team/supervisor-attention.ts`
  is the one place a saved colour plugs in.
- **Text on a pill is ink or white by APCA.** Perceived contrast picks the one that reads better on
  yellow, orange and pink, where the 4.5:1 ratio picks wrongly. All other text keeps 4.5:1.
- **Glass has a hairline rim.** Half a pixel, brightest at the top left, at half the strength on a 1x
  screen, where it is a whole pixel. A thicker edge read as an outline. Only layers that float are glass;
  dialogs are solid.
- **The band is the page header.** The strip above the content holds the page's title and actions, so a
  page starts with its content and every page starts at the same height.
- **Side panels use the pane header.** A thread, a sub-agent and a split pane are the same kind of thing
  to the person, so they have one header.
- **Content lines up with the composer.** Messages and other content start and end where the composer
  does, so the eye has one column to follow.
- **Motion has four durations.** `fast` 100ms, `quick` 150ms, `base` 200ms and `slow` 240ms, with shorter
  ones for leaving. More than four look like accidents.
- **Selection is instant.** It answers a press, and any fade there feels like lag.
- **Empty states are EmptyState, in one fixed position.** Centred on the content panel, with the icon at
  the same height on every page, so it does not jump from page to page. What else the page shows never
  moves it unless the two would overlap.
- **A page with something on it is not empty.** The full empty state is for a page with nothing else to
  show. Otherwise the empty section keeps its heading and action, and says so in one compact line.
- **Pages have no descriptions.** The title and the content say what a page is for. What someone must
  know goes in the empty state's sentence or in a notice.
- **No "·".** Space separates things with less to read.
- **"Project", not "workspace".** It is what people call the folder they work in. Code and settings keys
  keep their old names.
- **The suggested option stays preselected** in the Needs you popup (`5857a766`). Most answers are the
  suggestion, so one key confirms it. A plain question without one starts with nothing selected.
