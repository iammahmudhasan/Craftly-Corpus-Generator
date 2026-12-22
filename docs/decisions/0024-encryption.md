# 0024: Encryption, post-quantum included, and who can read chat

Date: 2026-12-22. Status: accepted.

## Where we stand

| Data | Protection | Against a quantum computer |
|---|---|---|
| Browser to site, database, files, chat | TLS 1.3 | Hybrid key exchange X25519MLKEM768 (ML-KEM-768, FIPS 203); all three hosts accept it, measured 2026-12-22 |
| Archives in R2, database on Supabase | AES-256 at rest, by the provider | AES-256 stays safe |
| Nightly database backup | GPG symmetric, AES-256, our passphrase | AES-256 stays safe |

The threat that matters today is recording traffic now and decrypting it later. The hybrid key exchange answers it. It is used when the member's browser supports it (Chrome 131, Firefox 132, Safari 26 and newer); older browsers fall back to X25519. Certificates and sign-in tokens still use classical signatures: these cannot be broken retroactively, and the providers will move them.

`scripts/pq-check.mjs` connects with this key exchange only, every day (`pq-check.yml`), so losing it is noticed.

We do not encrypt archives in the browser: the server has to read them to check, search and train on them.

## Chat access

Encryption does not help if the database hands messages to the wrong person. Until now any member could read every unit's chat except the chairmen's through the API, and send under any name. Now `private.can_use_chat_unit` admits only the unit's own people (until 0025 also admins), and the database writes the sender's name, title and time. CEO rights need the second sign-in step, like admin rights.

## End-to-end encrypted chat

Decided on 23 December 2026: built, see [0036](0036-encrypted-chat.md). What was weighed before:

With end-to-end encryption not even we could read messages. The price: no server-side search, no message text in phone notifications, no company access when someone leaves, and lost history when a member loses every device. A web app also has to trust the server that delivers its code. For a company workspace, encryption in transit and at rest plus strict access is the recommended start; direct messages may add end-to-end encryption later, with an audited library and a post-quantum hybrid (X25519 with ML-KEM), never our own cryptography.
