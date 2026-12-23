# 0043: What was read stays read, and a new message is ready before it is opened

Date: 23 December 2026

Two people reported it on the same evening: a chat still showed "3" after its messages had been read, and after a notice the message itself took more
than five seconds. The database was slow at that moment, but the site made it worse.

## Read

- The report "read" was sent once. An error of the server counted as a success, so nothing tried again and the next list brought the old number back.
- It was sent only after the messages had been fetched anew. Whoever read them from the device and went back at once had read nothing.
- The list knew only what the server said.

`src/features/chat/read.ts` now keeps what was on the screen, on the device. The list counts from it at once (`stillNew`), and the server is told until it has
heard it: again after an error (later when the server is slow), when the connection is back, and after a new start of the page.

`mark_unit_chat_seen` takes the time of the last message that was shown (`read_until` migration). A late report must not mark what was written in between, and
never moves the time back. The other devices of the same person hear of it on their own line, so the number goes away there too. The notice of a chat leaves the
phone when the chat is read.

## Ready

- **A notice says which chat it is about** to the pages that are open. They fetch and open the new messages at once, also in the background and on every page
  (`src/features/chat/warm.ts`). The live line does the same for chats of up to 64 people. The push still never carries anything of the message.
- **Only what is new is fetched.** Opening a chat, and every return to it, fetched its last 200 messages. Each carries a post-quantum signature of about four
  kilobytes, so that was up to a megabyte. Now a list of 80 names is compared with what the device has, and only new or changed messages are fetched.
- **The start does not wait for two answers.** The second step is read from the signed session on the device, and a signature under the code of conduct that the
  server has confirmed once is remembered. Both are asked again in the background and may still close the workspace. The page was never what
  protects the data: the powers of admins, chiefs and heads need the second step and the signature in the database, and that has not changed.
- **Who is in a chat is asked while somebody writes**, not when they press Send. Whether the key may still be used is checked as before, with an answer that is at
  most eight seconds old (0036).
