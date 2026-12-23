# 0040: Groups as on WhatsApp, and one with everybody

Status: accepted, 23 December 2026. Builds on [0035](0035-chat.md) and [0036](0036-encrypted-chat.md).

## The group for everybody

"All of Craftly" holds everyone who signed the conduct and can sign in. The database adds people the moment they sign
and takes them out on dismissal. The Chairman and the Interim CEO are its admins. Nobody leaves it; it can be muted.
Everybody writes in it until an admin says otherwise. Who may *start* a private chat or a group is unchanged (0035).

## What a chat can do

Reactions, changing a text for 15 minutes, forwarding (up to five chats), pins (three, for 1, 7 or 30 days), stars, delete for me
or for everybody (in a group also by an admin), who has seen a message, @names, polls, *bold* _italic_ ~struck~ `code`, search, "typing…",
disappearing messages, group picture and description, rules (who writes, changes the info, adds people), a link to join, and per
person: mute, pin, archive, mark as unread.

## What is locked

- Reactions, changed texts, votes, group pictures and descriptions are locked and signed like messages (`crypto/extra.ts`). A mark names
  its message inside the lock, so the server cannot put it under another one. Only the writer's own mark changes a text.
- @names, "forwarded" and poll answers were added at the end of the locked list of a message. The format `e1` stays: a page from before
  shows the text and ignores the rest.
- Search runs on the device, over what it has opened, and fetches back up to 3,000 messages. The server cannot search.

## What the server learns

Who reacted, voted or changed a text and when, but not what; which message is pinned or starred; whose name was called (`mentions`), so that a
push reaches somebody who muted the chat; who is typing, passed on and not kept. It could withhold a mark or show an
older one of the same person. Group names stay readable, as before.

## Limits

- "Typing…" and calls work in chats of up to 32 people: each signal goes to every person.
- "Seen" says that somebody opened the chat after the message, not when.
- Disappearing messages are deleted from the database with their files every ten minutes. Backups keep them until they expire.
- Not built: stickers, location, status, channels.
