# 0086 — Any assistant connects to the workspace

Status: accepted, January 2027. Builds on [0072](0072-nothing-with-the-password-alone.md),
[0074](0074-code-before-big-actions.md) and [0068](0068-work-near-the-database.md).

A member wants to say to their assistant "mark my attendance for today" and have it done. The workspace is now an MCP
server, the way other companies offer theirs: `https://workspace.craftlyrobot.com/mcp`. Anybody with an account adds that
address once, signs in on our page, chooses what the assistant may do, and it works under their name. Every app that speaks
MCP can be connected: Claude, ChatGPT, Codex, Cursor, VS Code, Antigravity, Gemini CLI, Windsurf and the ones that do not
exist yet.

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

- **The member is told who it is, as far as we know it.** An app only names itself, so what counts is where the code goes.
  `private.app_place_of` knows three kinds, and it is the only list there is:

  | where the code goes | what the page says |
  | --- | --- |
  | *known*: a website of a company in `private.app_name_of` | our name for it |
  | *computer*: a program on the own device (localhost, or a scheme of its own such as `cursor://`) | the name it gives itself, and that nobody can check who made it |
  | *website*: any other, always https | its address as the name, a red box, an extra tick "I started this myself there", only reading ticked beforehand, never deciding for a team, 30 days |

  What would run inside the browser or belongs to the system (`javascript:`, `file:`, `ms-…:`) is refused, and so is an open
  line to another computer. A name that many customers of one company share is not *known*: it says nothing about who is
  behind it.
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
- **One switch** ends it for everybody, a second one closes it for unknown websites only: [runbook](../runbooks/connected-apps.md).

## Chosen against

- *The OAuth server of Supabase Auth*: a token of it is a full session of the member for the whole API, with nothing to
  choose and no second step we could ask for.
- *An API key to paste*: it gets copied into places nobody sees, and claude.ai does not take one.
- *Only a list of known addresses*, which is how it began: every new assistant would have had to wait for us. An unknown
  website can now ask, so the page has to be clear about it; a member who ticks the box for a bad one gives away what they
  can see themselves, for 30 days, and is told about the connection in the workspace too.
- *A password for each app* (`client_secret`): a program on many computers cannot keep one. PKCE does its work.

It can move to our own servers (ADR 0046): `CRAFTLY_SITE_URL` is its only setting besides the two of the database.

Checks: `scripts/lib/connected-apps.checks.mjs` (the official client against the whole function),
`scripts/local-staging/connected-apps.sql`. Tried on a full local copy, with Supabase Auth and a browser, before the first
release: the two official client libraries, Claude Code 2.1, Codex 0.180, Gemini CLI 0.74, opencode 1.19 and mcp-remote
0.21 connect and get their tools. Claude and ChatGPT on the web, Cursor, VS Code, Antigravity and Windsurf were not tried:
they need the public address or a desktop.
