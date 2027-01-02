# Runbook: connected apps (Claude, ChatGPT)

Decision: [0086](../decisions/0086-claude-and-chatgpt-connect-to-the-workspace.md). Address for members:
`https://workspace.craftlyrobot.com/mcp`. The steps for members are on the website, under API & CLI and Account Profile.
SQL runs in the SQL editor of the project.

## Switch it off, and on again

```sql
UPDATE private.app_switch SET is_open = false;  -- true: on again
```

It counts from the next call. Connections stay and work again afterwards.

## End connections

```sql
SELECT private.end_apps('<user id>', 'admin');                       -- all of one member
SELECT private.end_apps(user_id, 'admin') FROM private.app_connections WHERE ended_at IS NULL GROUP BY user_id;  -- everybody
```

The members connect again themselves. A member does it for one app under Account Profile.

## Who uses it

```sql
SELECT app, count(*) AS connections, count(DISTINCT user_id) AS members, max(used_at) AS last_used
FROM private.app_connections WHERE ended_at IS NULL AND ends_at > now() GROUP BY app;
SELECT tool, count(*), count(*) FILTER (WHERE refused IS NOT NULL) AS refused
FROM private.app_calls WHERE at > now() - interval '1 day' GROUP BY tool ORDER BY 2 DESC;
```

## Another assistant

1. Find in its documentation the exact address to which it sends the code, and its host only if it belongs to one company.
2. Add the host to `WEBSITES` in `supabase/functions/mcp/clients.ts`, and in a new migration to `private.app_of_address`
   with the name that members are to see. `connected-apps.checks.mjs` compares the two.
3. Add its steps to `guidesFor` in `src/features/connect/connect.constants.ts`.

## Another tool

It needs a line in `tools.ts`, one in `private.app_scope_of` (and `private.app_writes` when it changes something), its
function in `public.app_tool`, and for a change its words in `DONE_TEXT` on the website. The check names what is missing. It
must ask what the website asks for the same thing, and it is called as the member.

## When somebody cannot connect

| what they see | why |
| --- | --- |
| "does not know this app" | the app sends the code to an address that is not on the list, or its registration is gone: remove the connector there and add it again |
| "switched off at the moment" | the switch above |
| a 401 in the app again and again | the connection ended (password changed, 30 days unused, disconnected): connect again |
| 503 | the function or the database did not answer: `edge_error_events` with `fn = 'mcp'`, and the health report (`edge_boot`) |

Test from outside without an account:

```bash
curl -si -X POST https://workspace.craftlyrobot.com/mcp | grep -i '^HTTP\|www-authenticate'   # 401 and resource_metadata
curl -s https://workspace.craftlyrobot.com/.well-known/oauth-authorization-server
```
