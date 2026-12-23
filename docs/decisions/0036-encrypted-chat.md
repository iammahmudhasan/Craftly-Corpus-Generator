# 0036: End-to-end encrypted chat, post-quantum

Status: accepted, 23 December 2026. Decides what [0024](0024-encryption.md) left open; builds on [0035](0035-chat.md).

## What it does

Every new message in a room, a private chat or a group is locked on the writer's device and opens only on the
devices of the people in the conversation. The database, its backups, the live connection and the push service
carry locked text. The database refuses a readable message.

## Which methods

What Cloudflare and Signal use, and what NIST has standardised:

| For | Method |
|---|---|
| Handing a key to a person | X-Wing: ML-KEM-768 (FIPS 203) with X25519. Both have to be broken. Cloudflare's X25519MLKEM768 and Signal's PQXDH pair the same two kinds |
| Signing the key of a conversation | ML-DSA-65 (FIPS 204) and Ed25519, both must hold |
| Messages | AES-256-GCM, signed with Ed25519 |
| Deriving keys | HKDF-SHA-256; the recovery code PBKDF2-SHA-512, 600,000 rounds |

AES, HKDF and PBKDF2 are the browser's own. The rest is `@noble/post-quantum` 0.8.1 and `@noble/curves` 2.5.2, pinned.
A message has only the small classical signature: forging it needs a quantum computer at the moment of writing and
the key of the conversation, while recorded text stays closed for good.

## How

- **A person** has one 32-byte seed; all their keys come from it (`crypto/primitives.ts`). The browser makes it at the first
  visit after the conduct is signed, and keeps it in IndexedDB under a key it does not hand out. Only public keys leave.
- **A conversation** has a key ("epoch"), locked for each person. Whoever writes first makes it. The next writer makes a new one
  when somebody left, changed keys, or a week has passed (over 300 people: only when somebody leaves).
- **People who come later** get the keys from any colleague whose workspace is open (`helpWaiting`). Until then they see "Waiting
  for this message". New people in a group can read what was written before, as 0035 says.
- **Recovery code:** 24 letters (120 bits). It locks a copy of the seed in `chat_key_backups`. A device that is already open
  can make a new code at any time; that is also how a second device is added.
- **Nothing left:** the person starts again with new keys. Old messages stay closed for them, and the others see that
  their keys changed. The database asks for the second sign-in step.
- **Swapped keys:** each device remembers whose keys it met, tells when they change, and hands no older key to changed ones. Two people compare
  a 60-digit security number in the contact page.
- `script-src` and `connect-src` in `vercel.json` let the page run only our code and talk only to our services.

## Opening is instant (24 December)

Locked rows used to be drawn first and opened after four answers of the server, one after another: over 4 seconds on a slow phone.

- The device opens the chats from what it keeps (seed, conversation keys, public keys of the writers) and only then compares its
  identity with the server. Other keys on the account close the chats again.
- The server is asked only for a conversation key or writer this device does not have. Writers are asked for together.
- Rows are opened before they are shown (`openFirst`), for at most two seconds. Never draw a row first and open it afterwards.
- `useUnlocked` hears of every opened row, whoever opened it (`onReadable`). Tied to one effect, a finished opening could be lost.
- Ed25519 checks use the browser's own code where it has it, else noble, as before. The format is the same.
- Outgoing messages (`outbox.controller.ts`) stay until the server has them, also when the chat is left, and are tried again for about
  two minutes while the connection is missing. They are not kept over a reload.

## What it does not hide or stop

- The server knows who writes to whom and when, about how long a message is, names of groups and lines such as "added Rafi".
- Messages from before this change are readable in the database, and the chat marks where the lock begins.
- A push says who wrote, not what.
- The keys of a person last until they are replaced, so whoever takes an unlocked device, or a seed, can read that person's
  chats. Signal's ratchet limits this; it also makes history on several devices hard, which a workspace needs.
- The website delivers the code. Whoever can publish the website could publish one that leaks. All web apps share this.
- The server says who is in a conversation. A person slipped in there would show up in its list of people.
- The noble libraries are checked against the NIST vectors but have no independent audit yet, and neither has our use of them.
  The hybrid keeps X25519 in place if the post-quantum part has a bug. An outside review is worth doing before relying on this for
  matters of law or safety.
- The company cannot read a chat, also not when somebody leaves or in a dispute.
- Support tickets, feedback and tasks are not chat and are not covered.

## Shipping

`20261223090000` first, then the website, then `20261223100000`, which closes the door for readable text. A page left open from before
gets "Reload the page".
