# 0080 — What reaches other people's screens has a limit per person

Status: accepted, January 2027.

A typing sign, a reaction in a meeting, a switched microphone, a message: each goes at once to everybody in the room, to
60 people in a meeting, to the whole company in "All of Craftly". Only calls, meetings, files and the lines of a meeting
had a limit. One page that sends without end, by a fault or on purpose, could keep every other page busy, and messages
also stay in the database, which has 500 MB.

`private.take_turn(what, most)` counts what one person did in the last minute and says no when it is enough:

| What | A minute | Then |
| --- | --- | --- |
| messages of the chat | 120 | refused, with the reason; the message stays in the box with "Try again" |
| changed or deleted messages; reactions and votes | 120 each | refused |
| typing signs | 60 | dropped |
| lines and reactions in a meeting | 60 each | refused (a reaction without a word) |
| switches in a meeting; joining and leaving a call | 180; 120 | done, but the others are not told at once: their pages see it at the next beat |
| actions of a host; keys of a meeting | 120; 240 | refused |

The busiest minute so far had 4 messages of one person. A page of ours never comes near these numbers.

- Every turn is a row of its own in `private.member_turns`, an unlogged table. Counting in one row per person would make
  two things a person does at once wait for each other, and with the lock of a meeting that can end in a deadlock. So
  many requests at the same moment may pass a little over the limit (126 instead of 120 with 20 connections).
- Scheduled jobs and the server (no person) have no limit.
- A new function that sends to other people takes a turn, or is on the list in the check with the reason why what it
  tells happens once.

The stand-in for Supabase of the local staging had no `realtime.send`, and our functions swallow that error: no check
ever saw a sign arrive. It has one now.

Checks: `scripts/local-staging/turns.sql`, `scripts/lib/turns.checks.mjs`.
