# 0046: Everything moves to our own machines; nothing new may stand in the way

Status: accepted, 23 December 2026 (decision of the Interim CEO).

Supabase Cloud, Vercel and Cloudflare are temporary. The workspace, its database, files, functions, calls and meetings will run on
the company's Mac minis ([runbook](../runbooks/self-host-mac-mini.md)) as one platform.

It stays where it is for two to four months: the Mac minis (two, 16 GB memory, 256 GB disk) do other work until then.

Decided on 2 January 2027: those two keep their own work. The workspace gets a new Mac mini (M6, 24 GB memory, 1 TB disk).
The order of the steps, and what must not go wrong, is in [move-to-m6](../runbooks/move-to-m6.md).

## The rule for new work

- Prefer what runs anywhere: Postgres, standard web APIs, S3-compatible storage, open protocols.
- An outside service is reached in one place, with its address and keys in the environment, so that it can be exchanged there.
- No feature may depend on something only a cloud provider can give. If there is no other way, say so before building it.
- No AI of an outside company reads our meetings or chats. Such features wait for our own machine.

## What has to be exchanged

| Now | On our machine | Bound to it in |
|---|---|---|
| Supabase Cloud | Supabase in Docker, the same software | environment only |
| Vercel | Caddy; the headers of `vercel.json` have to be carried over | `vercel.json` |
| Cloudflare R2 | an S3-compatible store | the R2 modules of the edge functions, CSP |
| Cloudflare Realtime (meetings) | a media server of our own | edge function `meetings` |
| Cloudflare TURN and STUN (calls) | coturn | edge function `chat-calls`, `meetings` |
| Turnstile | a check of our own, or Turnstile stays | `account-signup`, sign-in page |

## Meeting notes

Written by our machine, not by Cloudflare AI. A note-taker on the Mac mini joins a meeting as a visible participant when a host asks for it, with
a key of its own like everybody else (0041), so the media server still opens nothing. It writes down and sums up with models that run there,
and sends the PDF to the private chat of the host. Not built yet: first the quality in Bangla is measured on the machine itself. A small model
in the browser was tried and misspells even clear speech.
