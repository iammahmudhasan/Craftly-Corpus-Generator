# 0038: Voice and video calls

Status: accepted, 23 December 2026. Builds on [0036](0036-encrypted-chat.md) and [0037](0037-chat-files.md).

## Where

Private chats and groups of up to 32 people, 8 in a call at once. Rooms have no call: ringing a whole department was not asked for.
Everyone in such a chat may call. Who may start the chat itself is still `private.can_start_chat`.

## How it works

- Sound and picture go from browser to browser (WebRTC), each person to each other one. With more people the picture gets smaller.
- **Encryption:** each page makes a random key for the call and gives it to the others in a note that is locked with the key of the chat and
  signed, exactly like a message, so it has the same post-quantum protection. A worker locks every frame with it (AES-256-GCM,
  `frames.ts`) before the browser encrypts the connection once more (DTLS-SRTP). The notes also carry the fingerprints of that
  connection, so nobody can step in between. A browser that cannot lock frames makes no calls. Only VP8 is used, because its frames can be locked everywhere.
- **Finding each other:** `private.calls`, `call_people`, `call_signals`, through RPCs only. A nudge on the private live topic
  `calls:<user id>` brings a locked note or says "look again"; the pages also ask by themselves (1.5 s while connecting, 5 s in a call,
  20–28 s otherwise), so a call works while the live connection is down.
- **Ringing:** the live topic for open pages, and a push that is thrown away after 40 seconds. After 45 seconds it is a missed call, and the
  notification says so.
- **"Calling" and "Ringing":** the caller reads "Ringing" once a device of the other person rings: an open page that shows the call, or a phone
  whose service worker got the push and sent its token back (`call_rang`). From the answer on the clock runs; "Weak connection" appears only
  after six seconds without a connection.
- **Answering never waits for the microphone.** The first call on a phone asks for permission, and waiting for that kept the very first real
  call from connecting. The page now joins and hears at once, and adds the microphone when it is allowed.
- **`report_call`** keeps how many milliseconds a connection took and whether it went directly or over the relay, nothing else.
- **End:** `private.settle_call` ends a call in which nobody is left to talk to, writes "made a voice call, 4 min" into the chat (shown as a card, `callOf`) and deletes the
  notes. Pages that are silent for 40 seconds have left. The job `chat-calls-settle` does the same when all pages are gone.
- **Relay:** many mobile networks let no direct connection through. `chat-calls` then gives a Cloudflare TURN relay to people in a call. It
  passes on packets it cannot read. It needs the secrets `CF_TURN_KEY_ID` and `CF_TURN_KEY_TOKEN`; without them only direct
  connections work.

## Cost of the live topic

Every open page holds one live connection now; the free plan allows 200 and Pro 500 ([0026](0026-many-members.md)). Past that, pages ask
by themselves and a push still rings.

## What it does not hide or do

- The server knows who called whom, when and for how long. In a direct connection the two sides see each other's network address.
- A website cannot ring like the phone app: a closed phone shows a notification that vibrates.
- A person in the call can record it.

Checks: `scripts/lib/chat-calls.checks.mjs`.

## At the ear, and the loudspeaker (23 December 2026)

A voice call starts at the ear, or in a headset; a Speaker button makes it loud. A video call starts loud, and so does
a voice call from the moment its owner turns a camera on.

- A page cannot name an output on a phone: `setSinkId` is not reliable there. Chrome on Android instead offers its
  communication devices as microphones, and sound follows the microphone that is open. With none named it takes the
  loudspeaker, which is why calls were loud. `calls/route.ts` picks the microphone by Chrome's fixed names
  (`CommunicationDeviceSelector.java`), so a change of those names in Chrome would bring the loud call back, not break it.
- The button is shown only where those names exist. On an iPhone and a computer the system decides.
- On Android the other side's sound is held until the microphone question is answered: an output opened before that is
  a media output and stays on the loudspeaker.
- A page has no proximity sensor. After 8 seconds without a touch at the ear the buttons are replaced by a black page,
  and two taps bring them back, so a cheek cannot hang up.
- The browser tests can only imitate the devices. Where the sound really comes out has to be heard on a phone.

The chat and the call screen are black, white and grey; violet marks only the lock, a quote and a message that was read.

A call nobody answered is red on both sides. A new message rises into its place while the thread glides up
(`thread.motion.ts`, 280 ms, off when the phone asks for less motion). On a touch screen a message is held for its options.

## Showing the screen (23 December 2026)

- **The screen takes the place of the camera picture.** It goes over the same connection through the same worker, so every frame is locked
  with the key of the call (AES-256-GCM) that travelled in a post-quantum locked note. No second key, no second path, nothing new on the server.
  It also starts at once, because the two pages need not agree on anything again. Stopping brings the camera back if it was on.
- The locked note `state` says `screen: true`, so the other side shows it whole, with its own zoom and a full-screen button. A page from before
  this change shows it as a camera picture. In a group the screen is large and the faces are below it.
- The screen keeps its full size and is sent with at most 15 pictures a second, 2.5 Mbit/s to one person and less to each in a group, so letters stay readable.
- The own screen is not shown back to its owner, only a bar with Stop. The browser's own "Stop sharing" does the same.
- The sound of the computer is not sent in a call. A meeting sends it, and the face next to the screen ([0041](0041-meetings.md)).
- **Where it works:** every current browser on a computer, and iPhones from iOS 27. No browser on Android lets a website show the screen
  (MDN compatibility data 8.1.14, December 2026), so there the button is not shown; watching works everywhere. The page asks the browser
  (`lib/screen.ts`) and not its name, so the button appears by itself when Android allows it. Until then only an Android app could do it.
