# 0041: Meetings for the whole company

Status: accepted, 23 December 2026. Builds on [0036](0036-encrypted-chat.md) and [0038](0038-chat-calls.md).

## Why not a bigger call

In a call (0038) everybody sends to everybody. With ten people that is nine uploads from each phone. A meeting sends each
picture once, to a media server that passes it on. We use Cloudflare Realtime (SFU): no server of ours to run, close to
Bangladesh, 1,000 GB a month free and 0.05 USD per GB after that. An hour with 48 people is roughly 30 GB (an estimate, not measured).

## How it is locked

- The media server is not trusted. A worker locks every frame with AES-256-GCM before it leaves (`frames.worker.ts`), as in calls.
- All pages share one key of the moment. Whoever comes makes a new one; when somebody goes, the person who is in it longest
  does, and the others take over if that page is silent. So nobody opens what was said before they came or after they left.
- The key is sealed for each person with X-Wing (ML-KEM-768 with X25519) and signed with ML-DSA-65 and Ed25519, with the chat keys of
  0036. A page takes a key only from somebody it has seen in this meeting. From it comes one key per sender and thing (voice, camera,
  screen, its sound), so nothing can be shown as somebody else's.
- The database accepts a key only if it follows the current one and covers exactly the people who are in.
- All see the same security number. Read aloud, it shows that nobody put a key in between.
- The chat of a meeting is locked with the same key and deleted when the meeting ends.

## Who

Department heads, chiefs, the CEOs and the board start and plan meetings (`private.can_start_chat`, as for chats). Every member
joins. People who are not invited knock, unless the host opens the door. Who was taken out has to knock too. The door opens 15 minutes
before a planned meeting. Invitations, a reminder ten minutes before, and the start arrive in the inbox and as a push.

## How it works

- `meeting_people` is the truth about who is in. Each change has a number (`rev`) and goes out on the live connection the chat has
  already, `calls:<user>`. A page that missed one reads everything again; it also asks every ten seconds. Silent for a minute means gone.
- The edge function `meetings` holds the password of the media server. It asks the database, as the caller, what this page may
  take. Session ids of the media server never reach a browser.
- Each page has one connection per thing it sends and one for all it receives. A broken one is made anew. A camera is sent in three
  sizes, and a page asks only for the faces it shows, in the size of the tile.

## What the server learns

Title, times, who is invited, who is in and when, whose microphone, camera or screen is on, raised hands. Cloudflare sees IP
addresses, the size and time of packets, how loud a voice is (a number beside the sound) and the first bytes of a frame, which say
only "key frame" and the picture size.

## Limits

- 60 people. Recording: [0045](0045-meeting-recording.md). No blurred background, no captions, no telephone line.
- "Mute" by a host is a request that the page follows; a changed page could ignore it. Taking somebody out is enforced by the keys.
- Android lets no website show the screen; computers and iPhones from iOS 27 do (`lib/screen.ts`). The browser must be able to lock frames (Chrome, Edge, Safari 15.4, Firefox 117 or later).
- A note-taker comes later. It has to run on the device of somebody in the meeting, since no server can listen.
