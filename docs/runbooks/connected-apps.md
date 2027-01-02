# Runbook: connected apps (Claude, ChatGPT and all others)

Decision: [0086](../decisions/0086-assistants-connect-to-the-workspace.md). Address for members:
`https://workspace.craftlyrobot.com/mcp`. The steps for members are on the website, under API & CLI and Account Profile.
SQL runs in the SQL editor of the project.

## Switch it off, and on again

```sql
UPDATE private.app_switch SET is_open = false;  -- true: on again
```

It counts from the next call. Connections stay and work again afterwards.

Only for websites we do not know (well-known assistants and programs on the own device go on):

```sql
UPDATE private.app_switch SET other_websites = false;
SELECT private.end_apps(user_id, 'admin', id) FROM private.app_connections WHERE place = 'website' AND ended_at IS NULL;  -- and those already connected
```

## End connections

```sql
SELECT private.end_apps('<user id>', 'admin');                       -- all of one member
SELECT private.end_apps(user_id, 'admin') FROM private.app_connections WHERE ended_at IS NULL GROUP BY user_id;  -- everybody
```

The members connect again themselves. A member does it for one app under Account Profile.

## Who uses it

```sql
SELECT app, place, count(*) AS connections, count(DISTINCT user_id) AS members, max(used_at) AS last_used
FROM private.app_connections WHERE ended_at IS NULL AND ends_at > now() GROUP BY app, place;
SELECT tool, count(*), count(*) FILTER (WHERE refused IS NOT NULL) AS refused
FROM private.app_calls WHERE at > now() - interval '1 day' GROUP BY tool ORDER BY 2 DESC;
```

## Another assistant

It can be connected already; nothing has to be added. What can be made nicer for its members:

1. Our name instead of its address, without the red box: one line in `private.app_name_of`, in a new migration, when its
   documentation says to which address it sends the code and that address belongs to one company alone.
2. Its steps on the website: `guidesFor` in `src/features/connect/connect.guides.ts`.

## Another tool

It needs a line in `tools.ts`, one in `private.app_scope_of` (and `private.app_writes` when it changes something), its
function in `public.app_tool`, and for a change its words in `DONE_TEXT` on the website. The check names what is missing. It
must ask what the website asks for the same thing, and it is called as the member.

## When somebody cannot connect

| what they see | why |
| --- | --- |
| "does not know this app" | its registration is gone, the document that names it could not be read (the function log says why), or it sends the code to an address that is never allowed: remove the connector there and add it again |
| "Only well-known assistants" | the second switch above |
| the app cannot sign in with OAuth at all | let it start `npx -y mcp-remote https://workspace.craftlyrobot.com/mcp`, which signs in for it |
| "switched off at the moment" | the switch above |
| a 401 in the app again and again | the connection ended (password changed, 30 days unused, disconnected): connect again |
| 503 | the function or the database did not answer: `edge_error_events` with `fn = 'mcp'`, and the health report (`edge_boot`) |

Test from outside without an account:

```bash
curl -si -X POST https://workspace.craftlyrobot.com/mcp | grep -i '^HTTP\|www-authenticate'   # 401 and resource_metadata
curl -s https://workspace.craftlyrobot.com/.well-known/oauth-authorization-server
```
