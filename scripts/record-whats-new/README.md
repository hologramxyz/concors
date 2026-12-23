# Recording What's new clips

A What's new card can name a clip: a few seconds of the real app showing the change, played at the
top of its page. This folder records them with Playwright and the acceptance tests' fixture data,
in light and dark, at twice the frame's size.

## Each release

**Every card in a release needs a clip or a still, or no page shows a picture.** A walkthrough
shows pictures only when each of its pages has one, so a single card without one leaves them all
plain.

1. In `apps/desktop/src/whats-new/highlights.json`, give each card a `"clip"` name, such as
   `"clip": "faster-file-open"`. A change a recording cannot show (a saved request, a fix to
   stored data) gets a `"still"` instead: a picture of where it shows, saved as
   `<name>-light.png` and `<name>-dark.png` (or `.jpg`) in `apps/desktop/src/assets/whats-new`,
   at 2x, 16:10.
2. Add a scenario of that name to [scenarios.ts](scenarios.ts): set the app up with fixture data,
   say what to film around, and play the change once. Start the clip where it ends (open the
   result, step back, do it again), so it loops without a jump and its first frame shows the
   change. Film a part small enough to read in the 512-pixel frame: a small window, or `zoom` for
   a view that scrolls. A part that is not 16:10, a column say, can be filmed to its own edges and
   centred on a field of its colour (`edit.pad`), or on a field of a given height, which draws it
   at another shot's scale. An empty stretch between two parts it shows can be closed
   (`edit.close`). A view that redraws on every keystroke can be held while
   the input changes and fade once to the result (`edit.freeze`). A change that ends somewhere
   else (a form, then what it made) can be filmed as shots, each framed on its own part, which
   cross over and open on the last one's result. `scale` films a small part at more than 2x so
   it fills the frame sharply. Or tell it as one scene (`scene`): a page in [scene/](scene) that
   puts the app's own components in one view and draws each moment the recorder asks for, so
   the motion keeps exact time and uses the motion tokens ([motion.ts](scene/motion.ts)). It
   plays the change rather than running the app, so keep it to what the app shows.
3. Record the release's clips (the newest release in `highlights.json`, or the one you name):

   ```sh
   pnpm exec playwright test -c scripts/record-whats-new/playwright.config.ts
   WHATS_NEW_VERSION=0.20.21 pnpm exec playwright test -c scripts/record-whats-new/playwright.config.ts
   ```

   It needs `ffmpeg` on the path (`brew install ffmpeg`), or `FFMPEG=/path/to/ffmpeg`.
   `WHATS_NEW_CLIPS=a,b` records only those. A screen that has changed since its release is
   filmed from that release, so the clip matches the card: check it out beside this one, install
   it, and point `WHATS_NEW_APP` at it. The scenarios and fixtures still come from here.

   ```sh
   git worktree add --detach ../concors-0.20.21 desktop-v0.20.21
   (cd ../concors-0.20.21 && pnpm install --frozen-lockfile)
   WHATS_NEW_APP=../concors-0.20.21 WHATS_NEW_CLIPS=bot-from-character \
     pnpm exec playwright test -c scripts/record-whats-new/playwright.config.ts
   git worktree remove --force ../concors-0.20.21
   ```

4. Watch each clip in `apps/desktop/src/assets/whats-new`, in light and dark, then commit them
   with the cards. Run `pnpm --filter @concors/desktop storybook` and open UI/What's new to see a
   page with a clip.

Each clip is four files: `<name>-light.mp4`, `<name>-dark.mp4` and a first-frame `.jpg` of each,
which people who ask for reduced motion see instead. A card whose files are missing shows no clip.
The clips are H.264 MP4, 1024 by 640, 30 frames a second, silent, and each under 300 KB; the
script raises the compression until they fit, and stops if one still does not. On Linux, WebKitGTK
plays H.264 only with `gst-libav` installed; without it the still shows in the clip's place.

The script uses the same servers as the acceptance tests (fixture daemons on ports 7429 and 7430,
and the built app), so it cannot run while they do. It is not part of CI or the release workflow.
