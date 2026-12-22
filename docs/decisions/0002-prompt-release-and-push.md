# 0002 — Prompt release notes and Web Push for prompt updates

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Contributors must switch to a new generator prompt as soon as it changes, or their uploads
fail the R12 gate. The site already detects a new prompt (12-char SHA-256 of the LF-normalized
`public/Craftly-Alphabet-R12.1-Corpus-Generator-Prompt.md`). Two gaps remained:

1. "What changed" text was hard-coded in TypeScript next to a hash, so any prompt edit without a
   matching text edit failed CI, and anyone editing the prompt had to know about it.
2. Notifications only appeared while the site was open.

## Decision

**Release notes are data, keyed by prompt hash.** `public/prompt-changelog.json`
(`{version: 1, entries: [{hash, date, title, changes[], source, commit}]}`, newest first,
at most 50) is served next to the prompt. The website shows the entry whose `hash` equals the
served prompt; without one it shows only the generic "what to do" steps. Notes can never
describe the wrong prompt.

**The `prompt-release` workflow writes the notes**, whoever pushes a prompt change to `main`
(`.github/workflows/prompt-release.yml` → `scripts/prompt-release.mjs`):

- `sync-copies` makes the root and `public/` copies identical; the copy edited in the push wins
  (if both differ, the served `public/` copy wins).
- `changelog` adds an entry for the new hash if none exists. Text comes from a block in the
  commit message, otherwise from the changed markdown sections ("Updated section: …"). Notes are written in English:

  ```text
  Prompt-Title: Prompt update — Dec 17, 2026   (optional)
  Prompt-Changelog:
  - First change
  - Second change
  ```

- A hand-written entry already in the push is kept as-is. A broken JSON file is rebuilt, never
  blocking the release. CI runs the same `sync-copies` before tests and only validates the
  changelog's format; a missing entry is a warning.

**Web Push announces each version once.** The `prompt-push` edge function (VAPID, aes128gcm via
`npm:web-push`) stores subscriptions in `public.push_subscriptions` (RLS: own rows only; insert
through `upsert_push_subscription`). pg_cron runs `?action=dispatch` every 5 minutes with a
vault-stored secret. The dispatcher fetches the live prompt and changelog from `PROMPT_SITE_URL`,
waits up to 15 minutes for release notes, claims the version atomically in
`prompt_release_state`, and sends to every subscription, removing gone (404/410) or repeatedly
failing endpoints. The first run only records a baseline. While the site is open, the page still
shows a local notification when push is off for that device; both use the tag
`craftly-prompt-<hash>`, so a device never shows two.

## Setup (once per Supabase project)

1. Apply migration `20261216140000_prompt_push_notifications.sql`.
2. Set function secrets `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
   (`https://…` or `mailto:`), and `PROMPT_SITE_URL` (the deployed site).
3. Deploy `prompt-push` (`verify_jwt = false`; it checks the secret or user JWT itself).
4. `select public.schedule_prompt_push_dispatch('https://<ref>.supabase.co/functions/v1/prompt-push');`

## Consequences

- Editing the prompt needs nothing else; adding a `Prompt-Changelog:` block gives better text.
- iPhone/iPad receive push only after the site is added to the Home Screen (iOS 16.4+).
- Rotating VAPID keys invalidates all subscriptions; devices re-subscribe on their next visit.

**Update (20 Dec 2026).** The opt-in moved out of the collapsed release-notes panel on the Data
Generation page, where few people found it, to a **Prompt update alerts** card at the top of the
Notifications page (`PromptNotifyCard.tsx`). Its **Allow notifications** button asks the browser and,
once granted, subscribes this device to Web Push. The sidebar and phone bells show a red dot until
the device has answered. The small bell button on the prompt notice still works as a shortcut.

**Update (20 Dec 2026, later).** The card became one switch for every push, **Turn on
notifications** (`NotificationsOptInCard.tsx`, replacing `PromptNotifyCard` and
`PromptNotifyToggle`). There is no topic picker. One subscription per device is enough because
the server already picks the audience: prompt releases go to every subscribed device, and the
admin pushes (sign-ups, ops health, the weekly review report) go to every device of an admin
account (`list_ops_alert_user_ids` → `loadSubscriptionsForUsers`). The card lists what this
account will get, and the test push no longer talks only about prompts.

**Update (22 Dec 2026).** One registration per browser (`one_push_per_device` migration). The page
sends an id it keeps in the browser, and the server drops that browser's earlier registrations, and
those from before the id for the same kind of browser. Phones registered on the old Vercel address
rang twice; that address now redirects to `workspace.craftlyrobot.com`.

The small notification icon is `public/craftly-badge.png`, the word Craftly on a transparent background.
The phone picks its colour and draws only the opaque part, so the square logo appeared as a plain block.
