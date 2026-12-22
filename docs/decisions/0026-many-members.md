# 0026: Many members at once

Date: 22 December 2026

## Measured

Local copy with the free plan's memory and connections, 5,000 members, 300,000 attendance rows, 100,000 tasks:

| Read | Before | After |
|---|---|---|
| A member's tasks | over 30 s (the API stops at 8 s) | 13 ms, 0.6 ms with the page's own filter |
| A member's leave | 11.8 s | 3 ms |
| Chat rooms with their people | 337 ms | 7 ms |
| 200 messages of a room | 71 ms | 17 ms |
| Structure page, size | 688 KB | 32 KB |

Opening the whole workspace with 10 connections: 330 a second, none failed. The hosted free server
does the same work about three times slower. On staging 120 sign-ups at once took 6.4 s and all were
held for approval; 200 people opening the page (1,600 requests) had no failure. That test ran at
the 60 requests a second the test machine's own network allows, so it says nothing about the server's ceiling.

## Decision

- **Row rules look things up once per query.** `private.led_member_ids()` and
  `private.my_chat_unit_keys()` inside `(SELECT ...)`. A function that takes a column of the row runs for every stored row.
- **Live connections only on Chat, Feedback and the diagnostics card.** (Since [0038](0038-chat-calls.md) every open page holds one, to ring.) The plan allows 200 at once and
  every open page held one. Work and leave reload when a notification arrives, when Work is opened
  and when the tab comes back.
- **Chat does not depend on the live connection.** An open room asks `unit_chat_state` every 20–30 s,
  and every 5–8 s while the connection is down.
- **"Seen" is one row per member and room** (`unit_chat_reads`), not a rewrite of each message.
- Lists sent to every member are capped with a count of the rest: 100 people of a room, 30 holders of a position.
- The token limit per network address (`rate_limit_token_refresh`) is 600 in five minutes instead of
  150, because an office or a mobile network shares one address. Passwords stay behind the captcha.
- `scripts/local-staging/workspace-load.sh` runs in CI and fails when a read is slow.

## Limits that stay

- Supabase allows about 15 authenticator codes a minute from one address, and this cannot be raised.
  The website waits and tries again, up to three times.
- 200 live connections and 100 live messages a second (free plan). Past that, chat is 5–8 s behind.
- Sign-ups stop at 1,000 an hour (`account-signup`).
- Free compute has 60 database connections and shared CPU. A paid compute size raises them.
