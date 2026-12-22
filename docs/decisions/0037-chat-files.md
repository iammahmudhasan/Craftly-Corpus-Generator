# 0037: Photos, videos, files and voice messages in chat

Status: accepted, 23 December 2026. Builds on [0036](0036-encrypted-chat.md).

## How it works

- The browser locks each file with a random key of its own (AES-256-GCM, parts of 1 MiB; the number of a part and "last" are in the
  nonce). The key, the name, the type and a 20-pixel preview travel inside the locked and signed message, so they have the same
  post-quantum protection as its text. R2 holds bytes nobody there can open.
- `chat-files` (edge function) only gives links: 15 minutes, for one object, an upload link for exactly the announced size. The
  database decides, asked with the caller's own session: `start_chat_files`, `open_chat_files`. The bytes go straight between browser and R2
  (`chat/<id>` in the main bucket, which the locked vault never copies).
- `unit_chat_messages.files` names the files of a message. A trigger takes only new files the writer put into this chat.
- Photos are drawn again as JPEG, 2,048 pixels at most: small, and without the place and device a photo carries. "File" sends the original.
- Voice is recorded as AAC where the browser can, else Opus, 32 kbit/s, 15 minutes at most.
- Locked copies stay in the Cache Storage of the device (250 files, 20 MB each), so photos are there at once next time. Sign-out removes them.

## Limits

100 MB a file, 10 in a message, 500 files and 2 GB a person and day.

## Deleting

Deleting a message removes its files: a trigger queues them in `private.chat_file_trash` and the job `chat-files-sweep` deletes
them from R2 within five minutes. Uploads that never became a message go after a day.

## What it does not hide

The server knows how large a file is, who sent it and when. Somebody who has opened a file may have saved it.

Checks: `scripts/lib/chat-files.checks.mjs`. `POST chat-files?action=check` (dispatch secret) tries the links against the real R2.
