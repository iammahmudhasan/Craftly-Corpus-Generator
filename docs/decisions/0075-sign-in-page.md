# 0075 — One look from the sign-in to the code, and shared computers

Date: 1 January 2027. Status: in force.

The sign-in page showed the name Craftly twice, had small grey letters in a card, and turned into a black page with
rings for the code. On a phone part of it could be cut off, because the page was not allowed to scroll. Errors named
Supabase and its dashboard, which a member cannot do anything with.

- **One page for all of it** (`src/components/signIn/`): white, or dark when the device is set to dark; the name once,
  one title, one column, one black button. Signing in, a new account, waiting for approval, a new password and every
  screen of the second step (`MfaFrame`) are this page, so nobody wonders whether the code is still asked by Craftly.
- **The real address stands at the bottom** (`window.location.host`). A copy of the page on another address shows that
  address, or has to lie.
- **Help where it goes wrong**: "Caps Lock is on", Show and Hide, how many characters are still missing, and errors that
  say what to do. Wrong email and wrong password give the same words, so the page tells nobody who has an account.
- **The bot check is invisible** until Cloudflare wants a tap. A form sent before the check is done waits for it.
- **"Shared computer"** (`src/lib/sharedComputer.ts`): the sign-in is kept in the tab and ends with it, and what the
  workspace keeps on the device for that person (chat keys, lists, pictures, notifications) is taken away when they sign
  out, or the next time the workspace is opened there. A browser cannot clean up at the moment a tab is closed, so until
  then it stays; without the sign-in the server answers nothing. A tab that the browser opens again after half an hour
  starts signed out. Off by default: most members use their own phone.
- Tabs tell each other about a sign-in. A tab now only follows one that is kept where its own would be
  (`isOfOtherTab`), or a shared computer would sign the other tabs in too.

Checks: `scripts/lib/sign-in-page.checks.mjs`.
