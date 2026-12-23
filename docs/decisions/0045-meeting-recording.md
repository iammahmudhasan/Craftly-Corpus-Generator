# 0045: A meeting is recorded on the device of a host

Status: accepted, 23 December 2026. Changes the limits of [0041](0041-meetings.md).

## Why on the device

Nobody but the people in a meeting can open its sound and pictures, our servers included. A recording on a server would end that.
So the page of a host makes the film, and the film goes from there into the downloads of that device. The server learns only that
somebody records. What happens to the file afterwards is up to who has it.

## Why not the recording of the browser's screen

Android lets no website record the screen, and a phone is where most of us are. The page therefore paints the meeting itself: a shared
screen with four faces beside it, or up to nine faces, names, who speaks, title and time. That works the same on phones and computers,
and no notification or other window gets into the film.

## How it works (`src/features/meetings/record/`)

- `recordPicture.ts` paints, `scene.ts` says where things stand, `recordSound.ts` mixes all voices and the sound of a screen.
- `record.worker.ts` makes the MP4 (H.264 and AAC, `mediabunny`) and writes it into the private storage of the browser while it runs, so
  the length is limited by the storage of the device and not by its memory. The worker also gives the beat: a tab in the background is slowed
  down, a worker is not. A slow device gets fewer pictures, never a longer or shorter film.
- While it runs the file is in pieces that play even if the page dies. At the end it is rewritten as an ordinary MP4, without encoding it again.
  The next visit finishes what a crash left behind and offers it.
- It downloads by itself on Stop, on leaving and when the meeting ends. Our own copy in the browser is removed a day later or by hand.
- Browsers without an AAC encoder (Firefox, Linux) load one in WebAssembly. Only the worker that makes the film may
  start WebAssembly: it has a CSP of its own (`/assets/record.worker*` in `vercel.json`), which also forbids it every connection.
  The page keeps the strict one.
- About 800 MB an hour from a computer (1600x900) and 500 MB from a phone (1280x720).

## Who

Only hosts, one at a time (`record_meeting`, checked in the database). Everybody sees REC all the time and is told once in words who records.
Who stops being a host stops recording. A host can make somebody else a host.

## Limits

- A changed page could record without saying so, as somebody could film their screen. No software prevents that.
- A phone stops a website that is not on the screen: the meeting has to stay open there. On a computer other tabs and windows are fine.
- iPhones may ask for a tap on "Download again" before they keep the file.
