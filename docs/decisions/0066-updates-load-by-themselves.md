# 0066: A new version loads by itself, behind a plain loading screen

Date: 1 January 2027. Status: in force. Replaces the written word of [0054](0054-the-word-is-written-at-the-door.md).

After every deploy an open page showed "Craftly was updated" with a Reload button. People had to click it,
or went on with the old version. And the opening screen, "Craftly" written by hand, did not look like loading.

- **Nothing to click.** The new version loads by itself when somebody opens the workspace or comes back to it,
  while the page is out of sight, or after five minutes without a touch. It never comes in the middle of work.
- **Nothing is lost.** It waits while there is an upload queue, a call or a recording, a draft, typed text, chosen
  files, an open dialog, or a key or recovery codes that are shown only once. Then it takes the next of the moments above.
  It also stays away between two sign-in steps, where a new load would throw away the key of the authenticator.
- **No circle.** The same version is loaded at most once in ten minutes, should the server still hand out the old page.
- **The loading screen is a ring in the middle**, white or dark as the theme. The same one is there when the workspace
  opens, so an update looks like one single wait. It leaves as soon as the page is ready; the old one always took 1.6 s.

Pages opened before this version still show the button once.

Checks: `scripts/lib/app-update.checks.mjs`, `scripts/lib/boot.checks.mjs`.
