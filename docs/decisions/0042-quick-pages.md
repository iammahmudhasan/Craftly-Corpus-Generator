# 0042: Quick, steady pages

Date: 23 December 2026

## No page zoom in chat

Two fingers or a double tap enlarged the whole page in Chat, so the message field slid off the screen. Chat, Meetings and
an open call now behave like an app: `useNoZoom` (`src/lib/noZoom.ts`) sets `touch-action: pan-x pan-y`, limits the viewport
and refuses Safari's own gesture while they are open. Every other page keeps the zoom, because some of them are long texts.

A photo and a screen shown in a meeting have their own zoom (`src/lib/pictureZoom.ts`): two fingers, a double tap or the mouse
wheel, up to six times, moved with one finger. A swipe goes to the next photo only while the photo is whole.

## Live signals instead of followed tables

On 23 December the database was slow three times, for eight to twenty-four minutes, with every question taking 2 to 30 seconds. Two things kept it down:

- Open pages followed four tables over `postgres_changes`. For that the live server reads the write-ahead log several times a second and
  checks the row rules for every reader of every change. It was the largest single cost of the database, 28 % of its time, also when nobody wrote.
- Pages asked on a fixed clock. When answers took longer than the clock, questions piled up faster than they were answered.

Now the database says once what changed (`live_signals` migration), on private topics:

| Topic | Who may join | Says |
| --- | --- | --- |
| `room:<unit_key>` | people in that chat (`private.my_chat_unit_keys`) | a message as locked as it is stored, a mark, "pins changed" |
| `calls:<user>` | that person | a call, typing, a meeting, "look at the list / keys / bell / sign-ups again", "somebody read your messages" |

- `src/lib/live.ts` is the only file with a live connection. One line and at most one room for each page.
- Nobody can send on these topics from a page: there is no INSERT policy on `realtime.messages`.
- A signal is never the only way. Every page also asks by itself through `src/lib/poll.ts`: seldom while the line is up, often while it is down,
  one question at a time, not while hidden, and less often when the server is slow or failing.
- A new message is announced to the lists of chats with up to 64 people. In larger ones the push notice and asking do it.
- Upload diagnostics are asked for (`startChangePoller`), like the uploads.
- `supabase_realtime` still contains the old tables, for pages that were open during the release. They cost nothing when nobody follows them.

What a removed person can still learn: the right to a room is checked when a page joins and when its session is renewed, so for up to an hour
a changed client could still receive locked messages of that chat. It cannot open them, because the next message has a new key (0036).

Two scheduled jobs called an edge function every minute with nothing to do. They now look first, and run anyway every tenth minute.

A key for somebody who has just joined is announced too. If handing it over fails on the way, the next try comes within seconds.

## A coverage snapshot that may be some minutes old

Every upload shows the coverage snapshot, and every publication threw it away, so with many people uploading nearly each upload computed it
again, several at the same time. A publication now marks it as outdated (`coverage_snapshot_kept` migration). An outdated one is used for up to
three minutes, and while somebody else computes the next. It is advice in the answer to an upload, not a gate.

## A smaller first download

The site was one file of 1.8 MB (520 KB packed), fetched again after each release.

- `src/pages/` lists the parts of the workspace. Each is a download of its own, and the file there is imported by nothing else: a file that is
  also imported directly would belong to the first download. `"sideEffects"` in `package.json` lets the bundler look past the `index.ts` files.
- `lazyPage` shows a part at once when it is here. The first page is fetched while the account is checked, the others one after another while the
  page is idle, but not with "save data" on or on a 2G line.
- A part of an older release may be gone. The page then loads itself again, once a minute at most and never during a call, a meeting, an upload or
  with an unsent message. If that does not help it says so and offers "Try again".
- React, Supabase, the icons and the encryption are files of their own, so a release does not fetch them again. `/assets/*` is kept for a year;
  the names change with the content.
- The fonts come from our own site. Before, every start waited for Google's style sheet, and Google saw the address of everybody who opened it.
- The code of conduct is asked for together with the second step instead of after it. It opens nothing: both answers are still needed.

## Stricter page rules

The Content-Security-Policy now starts with `default-src 'self'`. Styles, fonts, pictures, media, frames and the manifest are listed; anything
else is refused. `'unsafe-inline'` is allowed for styles only (the start screen in `index.html`), never for scripts.

## Do not measure on production

Two of the three slow spells of 23 December were caused by our own measurements: the advisor and `pg_stat_statements` with query texts use as much of the small
processor as a busy hour. Measure on `craftly-staging`, or read the logs.

## The slow spells of 23 December

After midday the database stood still for two to twenty minutes at a time: questions of one millisecond took 20 to 50 seconds. It never had many of them.
The free instance may use about a tenth of a processor core for long; what it saves in quiet minutes is spent in busy ones, and then everything waits.
Three things spent it:

- **Realtime looked for changed rows ten times a second**, six to nine milliseconds each, a quarter of all database time since 17 December. The site no
  longer subscribes to tables (`live_signals`); it goes on only while somebody still has a page of the older version open.
- **The storage audit** opened the hash list of each of 12,000 uploads to count 170 of them. It now asks the side table: 2.9 s became 0.14 s for that
  number, also in the hourly health report. When it was cut off after eight seconds nothing was stored, so every upload began it again; three spells ended in the very second
  in which one of them came through. Now a clean audit stands for an hour, and a try counts also when it is cut off (`light_audit` migration).
- **A slow count was replaced by reading every upload** (contributor directory, leaderboard). It is an error now, and the page can ask again.

