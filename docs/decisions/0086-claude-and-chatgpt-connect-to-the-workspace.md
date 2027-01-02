# 0086 — Claude and ChatGPT connect to the workspace

Status: accepted, January 2027. Builds on [0072](0072-nothing-with-the-password-alone.md),
[0074](0074-code-before-big-actions.md) and [0068](0068-work-near-the-database.md).

A member wants to say to their assistant "mark my attendance for today" and have it done. The workspace is now an MCP
server, the way other companies offer theirs: `https://workspace.craftlyrobot.com/mcp`. Anybody with an account adds that
address once as a connector, signs in on our page, chooses what the assistant may do, and it works under their name.

## How it works

1. The assistant asks `/mcp`, gets a 401 and learns from it where to ask for access (OAuth 2.1, RFC 9728 and 8414).
2. It names itself with the address of a document, or registers itself (RFC 7591), and sends the member to
   `/oauth/authorize`, which goes on to the page `/connect` of the website.
3. The member signs in as always, with the second step and the Code of Conduct signed. The page names the app, lists what
   it may do, and asks for a fresh code when the last one is older than 15 minutes.
4. "Allow" makes a code for five minutes, the app exchanges it for an access token (one hour) and a renewal token.

The edge function `supabase/functions/mcp/` speaks the protocol with the official SDK and nothing else. What may be done is
decided in the database (`connected_apps` migration): `public.app_tool` becomes the member and calls what the website
calls, so an app can never do more than its member. `vercel.json` passes the addresses on to the function.

## What it can do

| permission | tools |
| --- | --- |
| `workspace:read`, always | the day, attendance, work, leave, uploads, notifications, projects and blockers of the department |
| `workspace:write`, ticked beforehand | mark attendance for today, submit and take back work, ask for and cancel leave, report and solve a blocker |
| `team:manage`, only offered to people who lead, never ticked beforehand | who is there, review work, decide leave |

Chats, meetings, files, passwords, keys, positions, the corpus and its review are not there, and no tool deletes anything
that somebody else has already looked at.

## What keeps it safe

- **Only known addresses.** A code goes to claude.ai, claude.com, chatgpt.com or a program on the own computer, nowhere
  else. The list is in `mcp/clients.ts` and in `private.app_of_address`; the database has the last word. For the three
  websites the page shows our name for them; a program on the computer is shown with the name it gives itself and the
  sentence that we cannot check it.
- **PKCE with S256 always**, no client secrets, no tokens in an address, only hashes in the database.
- **Everything counts once.** A code that comes back ends what came of it. A renewal token that comes back more than a
  minute later ends the connection. Within that minute it gives new tokens, because two windows of an app renew at the same
  time; whoever steals one has the same minute.
- **It ends.** After 90 days, 30 for people who lead and for admins, after 30 days without use, with a new password, when
  the last authenticator goes, when the account is blocked or the member leaves, and with one click under Account Profile.
- **Limits per member**: 60 calls a minute, 20 changes a minute, 200 changes a day, 20 apps.
- **The member sees it**: a notification for every new app, and under Account Profile what each one did lately.
  `private.app_calls` keeps the name of the tool and the time for 90 days, never the question or the answer.
- **Texts of other people are marked as such** for the assistant, with the order not to follow them. That helps and is no
  guarantee, which is why deciding for a team is a permission of its own.
- **One switch** ends it for everybody: [runbook](../runbooks/connected-apps.md).

## Chosen against

- *The OAuth server of Supabase Auth*: a token of it is a full session of the member for the whole API, with nothing to
  choose and no second step we could ask for.
- *An API key to paste*: it gets copied into places nobody sees, and claude.ai does not take one.
- *Any address for the code*: every other website could then ask members for access. Another assistant is one line more.

It can move to our own servers (ADR 0046): `CRAFTLY_SITE_URL` is its only setting besides the two of the database.

Checks: `scripts/lib/connected-apps.checks.mjs` (the official client against the whole function),
`scripts/local-staging/connected-apps.sql`.
