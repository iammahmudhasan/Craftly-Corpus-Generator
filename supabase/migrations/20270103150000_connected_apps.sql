-- Claude, ChatGPT and any other assistant work in the workspace for a member who connected them (docs/decisions/0086).
-- The edge function `mcp` speaks their protocol; who may do what is decided here. Safe to run twice.
SET lock_timeout = '3s';

-- 1. What is kept. Nothing of it is open to a browser; a code or token is kept as its hash only.
CREATE TABLE IF NOT EXISTS private.app_clients (
  client_id TEXT PRIMARY KEY CHECK (char_length(client_id) <= 300),
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  redirect_uris TEXT[] NOT NULL CHECK (cardinality(redirect_uris) BETWEEN 1 AND 10),
  -- The address of a document that says who the program is, against a program that registered itself.
  by_document BOOLEAN NOT NULL DEFAULT false,
  -- Written down below, so never thrown away.
  built_in BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_app_clients_unused ON private.app_clients (created_at) WHERE used_at IS NULL AND NOT built_in;

CREATE TABLE IF NOT EXISTS private.app_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  app TEXT NOT NULL,
  place TEXT NOT NULL CHECK (place IN ('known', 'computer', 'website')),
  scopes TEXT[] NOT NULL,
  time_zone TEXT NOT NULL DEFAULT 'UTC',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ends_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ,
  ended_why TEXT
);
CREATE INDEX IF NOT EXISTS idx_app_connections_user ON private.app_connections (user_id) WHERE ended_at IS NULL;

CREATE TABLE IF NOT EXISTS private.app_codes (
  code_hash TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  challenge TEXT NOT NULL,
  scopes TEXT[] NOT NULL,
  time_zone TEXT NOT NULL,
  days INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  used_at TIMESTAMPTZ,
  connection_id UUID REFERENCES private.app_connections(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS private.app_tokens (
  token_hash TEXT PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES private.app_connections(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
  expires_at TIMESTAMPTZ NOT NULL,
  spent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_app_tokens_connection ON private.app_tokens (connection_id);

-- What was done through an app: the name of the tool and the time, never what was asked or answered.
CREATE TABLE IF NOT EXISTS private.app_calls (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  connection_id UUID NOT NULL REFERENCES private.app_connections(id) ON DELETE CASCADE,
  user_id UUID NOT NULL,
  tool TEXT NOT NULL,
  wrote BOOLEAN NOT NULL,
  refused TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS idx_app_calls_user ON private.app_calls (user_id, at DESC);
CREATE INDEX IF NOT EXISTS idx_app_calls_connection ON private.app_calls (connection_id, at DESC);

-- The switches for everybody: UPDATE private.app_switch SET is_open = false; the second one is for websites we do not know.
CREATE TABLE IF NOT EXISTS private.app_switch (
  only_row BOOLEAN PRIMARY KEY DEFAULT true CHECK (only_row),
  is_open BOOLEAN NOT NULL DEFAULT true,
  other_websites BOOLEAN NOT NULL DEFAULT true
);
INSERT INTO private.app_switch DEFAULT VALUES ON CONFLICT DO NOTHING;

REVOKE ALL ON private.app_clients, private.app_connections, private.app_codes, private.app_tokens, private.app_calls, private.app_switch FROM PUBLIC, anon, authenticated, service_role;

-- Programs that are always the same, as they ask today. Written down here so that they work also while their document cannot be fetched.
INSERT INTO private.app_clients (client_id, name, redirect_uris, by_document, built_in, checked_at) VALUES
  ('https://claude.ai/oauth/mcp-oauth-client-metadata', 'Claude', ARRAY['https://claude.ai/api/mcp/auth_callback'], true, true, 'epoch'),
  ('https://claude.ai/oauth/claude-code-client-metadata', 'Claude Code', ARRAY['http://localhost/callback', 'http://127.0.0.1/callback'], true, true, 'epoch'),
  ('https://chatgpt.com/oauth/codex/client.json', 'Codex', ARRAY['http://127.0.0.1/callback', 'http://localhost/callback'], true, true, 'epoch')
ON CONFLICT DO NOTHING;

-- 2. Where a code may be sent. Any assistant can be connected, so this does not say who is good, it says what the member is told.
-- The assistants of companies we know, at the addresses of these companies. An address that many customers of a company share
-- (Copilot Studio, Zapier) does not belong here: it says nothing about who is behind it.
CREATE OR REPLACE FUNCTION private.app_name_of(p_uri TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_uri ~ '^https://claude\.(ai|com)/.' THEN 'Claude'
    WHEN p_uri ~ '^https://chatgpt\.com/.' THEN 'ChatGPT'
    WHEN p_uri ~ '^https://(www\.)?cursor\.com/.' THEN 'Cursor'
    WHEN p_uri ~ '^https://(insiders\.)?vscode\.dev/redirect$' THEN 'VS Code'
    WHEN p_uri ~ '^https://antigravity\.google/.' THEN 'Antigravity'
    WHEN p_uri ~ '^https://grok\.com/.' THEN 'Grok'
    WHEN p_uri ~ '^https://(www\.)?perplexity\.(ai|com)/.' THEN 'Perplexity'
    WHEN p_uri ~ '^https://(chat|callback)\.mistral\.ai/.' THEN 'Mistral'
    WHEN p_uri ~ '^https://app\.kiro\.dev/.' THEN 'Kiro'
  END;
$$;

-- known: one of the above. computer: a program on the own device. website: any other. NULL: never.
-- A program on a device is reached through the device itself or through a scheme of its own (cursor://, com.example.app:/).
-- What runs inside the browser (javascript:, data:) or belongs to the system is never one, and a question mark would let the
-- address carry an order for the program.
CREATE OR REPLACE FUNCTION private.app_place_of(p_uri TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_uri IS NULL OR char_length(p_uri) > 500 OR p_uri ~ '[^!-~]|[\\#<>"]' THEN NULL
    WHEN private.app_name_of(p_uri) IS NOT NULL THEN 'known'
    WHEN p_uri ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]{1,5})?(/|$)' THEN 'computer'
    WHEN p_uri ~ '^https://([a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?(/|$)' THEN 'website'
    WHEN p_uri ~ '^(https?|wss?|s?ftps?|ssh|telnet|smb|nfs|ldaps?|file|filesystem|blob|data|javascript|vbscript|about|jar|res|mk|hcp|shell|intent|android-app|market|magnet|mailto|tel|sms|search|facetime.*|itms.*|ms-.*|search-ms|view-source|chrome.*|edge|x-.*):' THEN NULL
    WHEN p_uri ~ '^[a-z][a-z0-9+-]{1,40}://[^?]*$' OR p_uri ~ '^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:/[^?]*$' THEN 'computer'
  END;
$$;

-- What the member reads as the name: ours for a company we know, the address of any other website, and for a program on the
-- device the name it gives itself.
CREATE OR REPLACE FUNCTION private.app_title(p_uri TEXT, p_says TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE private.app_place_of(p_uri)
    WHEN 'known' THEN private.app_name_of(p_uri)
    WHEN 'website' THEN substring(p_uri FROM '^https://([^/]+)')
    ELSE COALESCE(p_says, 'An app') END;
$$;

-- A program on a computer listens where there is room, so its port says nothing (RFC 8252, 7.3).
CREATE OR REPLACE FUNCTION private.app_address_key(p_uri TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT regexp_replace(p_uri, '^(http://(localhost|127\.0\.0\.1|\[::1\])):[0-9]{1,5}(?=/|$)', '\1') $$;

CREATE OR REPLACE FUNCTION private.app_scope_of(p_tool TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_tool IN ('get_my_day', 'list_my_attendance', 'list_my_work', 'list_my_leave', 'list_my_uploads', 'list_my_notifications', 'list_department_items') THEN 'workspace:read'
    WHEN p_tool IN ('mark_attendance', 'submit_work', 'withdraw_work', 'request_leave', 'cancel_leave', 'report_blocker', 'mark_notifications_read') THEN 'workspace:write'
    WHEN p_tool IN ('get_team_today', 'list_team_requests', 'review_work', 'decide_leave') THEN 'team:manage'
  END;
$$;
CREATE OR REPLACE FUNCTION private.app_writes(p_tool TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT private.app_scope_of(p_tool) = 'workspace:write' OR p_tool IN ('review_work', 'decide_leave') $$;

-- NULL: this member may work through an app. Asked at every call, so leaving the company ends it at once.
CREATE OR REPLACE FUNCTION private.app_member_refusal(p_user UUID)
RETURNS TEXT
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN NOT (SELECT s.is_open FROM private.app_switch s) THEN 'closed'
    WHEN NOT EXISTS (SELECT 1 FROM public.profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = p_user AND (u.banned_until IS NULL OR u.banned_until < now())) THEN 'ended'
    WHEN EXISTS (SELECT 1 FROM public.org_members m WHERE m.user_id = p_user AND m.dismissed_at IS NOT NULL) THEN 'ended'
    WHEN NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = p_user AND f.status::TEXT = 'verified') THEN 'ended'
    WHEN NOT private.conduct_signed(p_user) THEN 'conduct'
  END;
$$;

-- Whether the caller decides over somebody.
CREATE OR REPLACE FUNCTION private.app_leads()
RETURNS BOOLEAN
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$ SELECT (SELECT private.is_current_user_ceo()) OR (SELECT private.my_led_unit()) IS NOT NULL OR cardinality((SELECT private.led_people_ids())) > 0 $$;

CREATE OR REPLACE FUNCTION private.end_apps(p_user UUID, p_why TEXT, p_id UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ended INTEGER;
BEGIN
  UPDATE private.app_connections c SET ended_at = now(), ended_why = p_why
  WHERE c.user_id = p_user AND c.ended_at IS NULL AND (p_id IS NULL OR c.id = p_id);
  GET DIAGNOSTICS v_ended = ROW_COUNT;
  DELETE FROM private.app_tokens t USING private.app_connections c
  WHERE t.connection_id = c.id AND c.user_id = p_user AND c.ended_at IS NOT NULL;
  IF p_id IS NULL THEN
    DELETE FROM private.app_codes d WHERE d.user_id = p_user AND d.used_at IS NULL;
  END IF;
  RETURN v_ended;
END;
$$;

-- 3. The page where a member says yes. It asks the same question twice: to show it, and when the button is pressed.
CREATE OR REPLACE FUNCTION private.app_request(p_client TEXT, p_redirect TEXT, p_scope TEXT, p_challenge TEXT, p_method TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_client private.app_clients;
  v_place TEXT := private.app_place_of(p_redirect);
  v_asked TEXT[] := string_to_array(COALESCE(p_scope, ''), ' ');
  v_scopes TEXT[];
  v_why TEXT := private.app_member_refusal(auth.uid());
BEGIN
  PERFORM private.my_session();
  IF v_why = 'closed' THEN
    RAISE EXCEPTION 'Connecting apps is switched off at the moment.' USING ERRCODE = '22023', HINT = 'closed';
  ELSIF v_why IS NOT NULL THEN
    RAISE EXCEPTION 'This account cannot connect an app.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_client FROM private.app_clients c WHERE c.client_id = p_client;
  IF v_client.client_id IS NULL OR v_place IS NULL
     OR NOT EXISTS (SELECT 1 FROM unnest(v_client.redirect_uris) r WHERE private.app_address_key(r) = private.app_address_key(p_redirect)) THEN
    RAISE EXCEPTION 'The workspace does not know this app. Remove the connection there and add it again.' USING ERRCODE = '22023', HINT = 'bad_client';
  ELSIF v_place = 'website' AND NOT (SELECT w.other_websites FROM private.app_switch w) THEN
    RAISE EXCEPTION 'Only well-known assistants can be connected at the moment.' USING ERRCODE = '22023', HINT = 'closed';
  END IF;
  IF p_method IS DISTINCT FROM 'S256' OR COALESCE(p_challenge, '') !~ '^[A-Za-z0-9_-]{43}$' THEN
    RAISE EXCEPTION 'The app did not ask in a safe way, so nothing was connected.' USING ERRCODE = '22023', HINT = 'bad_request';
  END IF;
  SELECT array_agg(s.scope ORDER BY s.n) INTO v_scopes
  FROM unnest(ARRAY['workspace:read', 'workspace:write', 'team:manage']) WITH ORDINALITY s(scope, n)
  WHERE (s.scope = ANY (v_asked) OR NOT v_asked && ARRAY['workspace:read', 'workspace:write', 'team:manage'])
    AND (s.scope <> 'team:manage' OR v_place <> 'website' AND private.app_leads());
  RETURN jsonb_build_object(
    'app', private.app_title(p_redirect, v_client.name),
    'says', v_client.name,
    'place', v_place,
    'scopes', COALESCE(to_jsonb(v_scopes), '["workspace:read"]'::JSONB),
    -- Somebody who decides over others, or runs the workspace, says yes again every month, and everybody for a website we do not know.
    'days', CASE WHEN v_place = 'website' OR private.app_leads() OR private.is_admin_account(auth.uid()) THEN 30 ELSE 90 END);
END;
$$;

CREATE OR REPLACE FUNCTION public.connect_request(p_client TEXT, p_redirect TEXT, p_scope TEXT, p_challenge TEXT, p_method TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$ SELECT private.app_request(p_client, p_redirect, p_scope, p_challenge, p_method) $$;

-- Another program that acts for the member is a big action: the trigger below asks for a fresh code (docs/decisions/0074).
CREATE OR REPLACE FUNCTION public.connect_app(p_client TEXT, p_redirect TEXT, p_scope TEXT, p_challenge TEXT, p_method TEXT, p_scopes TEXT[], p_tz TEXT)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_request JSONB := private.app_request(p_client, p_redirect, p_scope, p_challenge, p_method);
  v_scopes TEXT[];
  v_code TEXT := 'cwc_' || replace(gen_random_uuid()::TEXT || gen_random_uuid()::TEXT, '-', '');
BEGIN
  SELECT array_agg(x ORDER BY n) INTO v_scopes FROM jsonb_array_elements_text(v_request -> 'scopes') WITH ORDINALITY s(x, n) WHERE x = ANY (p_scopes);
  IF v_scopes IS NULL OR NOT 'workspace:read' = ANY (v_scopes) THEN
    RAISE EXCEPTION 'An app has to be able to read at least.' USING ERRCODE = '22023';
  END IF;
  IF (SELECT count(*) FROM private.app_connections c WHERE c.user_id = auth.uid() AND c.ended_at IS NULL AND c.ends_at > now()) >= 20 THEN
    RAISE EXCEPTION 'You have 20 connected apps. Disconnect one under Account Profile first.' USING ERRCODE = '22023', HINT = 'too_many';
  END IF;
  INSERT INTO private.app_codes (code_hash, user_id, client_id, redirect_uri, challenge, scopes, days, time_zone)
  VALUES (encode(sha256(convert_to(v_code, 'UTF8')), 'hex'), auth.uid(), p_client, p_redirect, p_challenge, v_scopes, (v_request ->> 'days')::INTEGER,
    CASE WHEN EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names z WHERE z.name = p_tz) THEN p_tz ELSE 'UTC' END);
  RETURN v_code;
END;
$$;
CREATE OR REPLACE TRIGGER trg_app_codes_fresh_code BEFORE INSERT ON private.app_codes
  FOR EACH STATEMENT EXECUTE FUNCTION private.require_fresh_code();

-- The list of the member, with what was done lately.
CREATE OR REPLACE FUNCTION public.my_connected_apps()
RETURNS JSONB
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.my_session();
  RETURN (SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', c.id, 'app', c.app, 'place', c.place, 'scopes', c.scopes, 'connected_at', c.created_at, 'used_at', c.used_at, 'ends_at', c.ends_at,
      'done', (SELECT COALESCE(jsonb_agg(jsonb_build_object('tool', d.tool, 'at', d.at) ORDER BY d.at DESC), '[]'::JSONB)
               FROM (SELECT l.tool, l.at FROM private.app_calls l WHERE l.connection_id = c.id AND l.wrote AND l.refused IS NULL ORDER BY l.at DESC LIMIT 5) d)
    ) ORDER BY c.used_at DESC), '[]'::JSONB)
    FROM private.app_connections c
    WHERE c.user_id = auth.uid() AND c.ended_at IS NULL AND c.ends_at > now() AND c.used_at > now() - interval '30 days');
END;
$$;

CREATE OR REPLACE FUNCTION public.disconnect_app(p_id UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM private.my_session();
  RETURN private.end_apps(auth.uid(), 'member', p_id);
END;
$$;

-- 4. What the edge function asks. It sends hashes; the secrets themselves never reach the database.
CREATE OR REPLACE FUNCTION public.app_client_age(p_client TEXT)
RETURNS INTEGER
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$ SELECT LEAST(EXTRACT(EPOCH FROM now() - c.checked_at), 2000000000)::INTEGER FROM private.app_clients c WHERE c.client_id = p_client $$;

-- Returns the addresses that may be used; none of them: nothing is saved. Anybody may register a program, so the list keeps
-- 5,000 that nobody has used yet: a flood pushes out the oldest of them and never refuses a new one.
CREATE OR REPLACE FUNCTION public.app_client_save(p_client TEXT, p_name TEXT, p_redirects TEXT[], p_by_document BOOLEAN)
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_good TEXT[] := (SELECT COALESCE(array_agg(r ORDER BY n), '{}') FROM (SELECT r, n FROM unnest(p_redirects) WITH ORDINALITY u(r, n) WHERE private.app_place_of(r) IS NOT NULL ORDER BY n LIMIT 10) g);
BEGIN
  IF cardinality(v_good) = 0 THEN
    RETURN v_good;
  END IF;
  INSERT INTO private.app_clients AS c (client_id, name, redirect_uris, by_document) VALUES (p_client, p_name, v_good, p_by_document)
  ON CONFLICT (client_id) DO UPDATE SET checked_at = now(), name = EXCLUDED.name, redirect_uris = EXCLUDED.redirect_uris
    WHERE c.by_document AND EXCLUDED.by_document;
  DELETE FROM private.app_clients c WHERE c.client_id IN (
    SELECT x.client_id FROM private.app_clients x WHERE x.used_at IS NULL AND NOT x.built_in ORDER BY x.created_at DESC OFFSET 5000);
  RETURN v_good;
END;
$$;

CREATE OR REPLACE FUNCTION private.give_app_tokens(p_connection UUID, p_access TEXT, p_refresh TEXT)
RETURNS JSONB
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.app_tokens (token_hash, connection_id, kind, expires_at)
  SELECT p_access, c.id, 'access', LEAST(now() + interval '1 hour', c.ends_at) FROM private.app_connections c WHERE c.id = p_connection
  UNION ALL
  SELECT p_refresh, c.id, 'refresh', c.ends_at FROM private.app_connections c WHERE c.id = p_connection;
  SELECT jsonb_build_object('scope', array_to_string(c.scopes, ' '), 'expires_in', GREATEST(1, EXTRACT(EPOCH FROM LEAST(now() + interval '1 hour', c.ends_at) - now())::INTEGER))
  FROM private.app_connections c WHERE c.id = p_connection;
$$;

-- A code for two tokens. NULL: refused. A code that comes a second time was stolen by one of the two, so what came of it ends.
CREATE OR REPLACE FUNCTION public.app_take_code(p_code TEXT, p_client TEXT, p_redirect TEXT, p_challenge TEXT, p_access TEXT, p_refresh TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_code private.app_codes;
  v_id UUID;
  v_name TEXT;
BEGIN
  SELECT * INTO v_code FROM private.app_codes d WHERE d.code_hash = p_code FOR UPDATE;
  IF v_code.code_hash IS NULL THEN
    RETURN NULL;
  ELSIF v_code.used_at IS NOT NULL THEN
    IF v_code.connection_id IS NOT NULL THEN
      PERFORM private.end_apps(v_code.user_id, 'code_twice', v_code.connection_id);
    END IF;
    RETURN NULL;
  END IF;
  UPDATE private.app_codes d SET used_at = now() WHERE d.code_hash = p_code;
  IF v_code.created_at < now() - interval '5 minutes' OR v_code.client_id IS DISTINCT FROM p_client OR v_code.redirect_uri IS DISTINCT FROM p_redirect
     OR v_code.challenge IS DISTINCT FROM p_challenge OR private.app_member_refusal(v_code.user_id) IS NOT NULL THEN
    RETURN NULL;
  END IF;
  v_name := private.app_title(v_code.redirect_uri, (SELECT c.name FROM private.app_clients c WHERE c.client_id = v_code.client_id));
  INSERT INTO private.app_connections (user_id, client_id, app, place, scopes, time_zone, ends_at)
  VALUES (v_code.user_id, v_code.client_id, v_name, private.app_place_of(v_code.redirect_uri), v_code.scopes, v_code.time_zone, now() + make_interval(days => v_code.days))
  RETURNING id INTO v_id;
  UPDATE private.app_codes d SET connection_id = v_id WHERE d.code_hash = p_code;
  UPDATE private.app_clients c SET used_at = now() WHERE c.client_id = v_code.client_id;
  PERFORM public.record_user_notifications(ARRAY[v_code.user_id], 'security', v_name || ' was connected to your account',
    'It can now work in the workspace for you. If this was not you, disconnect it under Account Profile and change your password.', '/#account', NULL, 0);
  RETURN private.give_app_tokens(v_id, p_access, p_refresh);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_is_live(p_row private.app_connections)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT p_row.ended_at IS NULL AND p_row.ends_at > now() AND p_row.used_at > now() - interval '30 days' $$;

-- New tokens for an old one, which then is spent. NULL: refused. Whoever shows a spent one again more than a minute later is
-- not the app, or the app is not the only one who has it: the connection ends. Within the minute it is an answer that got lost.
CREATE OR REPLACE FUNCTION public.app_renew(p_token TEXT, p_client TEXT, p_access TEXT, p_refresh TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_token private.app_tokens;
  v_row private.app_connections;
BEGIN
  SELECT * INTO v_token FROM private.app_tokens t WHERE t.token_hash = p_token AND t.kind = 'refresh' FOR UPDATE;
  SELECT * INTO v_row FROM private.app_connections c WHERE c.id = v_token.connection_id;
  IF v_row.id IS NULL OR v_row.client_id IS DISTINCT FROM p_client OR NOT private.app_is_live(v_row) THEN
    RETURN NULL;
  ELSIF v_token.spent_at < now() - interval '1 minute' THEN
    PERFORM private.end_apps(v_row.user_id, 'token_twice', v_row.id);
    RETURN NULL;
  ELSIF private.app_member_refusal(v_row.user_id) = 'ended' THEN
    PERFORM private.end_apps(v_row.user_id, 'account');
    RETURN NULL;
  END IF;
  UPDATE private.app_tokens t SET spent_at = COALESCE(t.spent_at, now()) WHERE t.token_hash = p_token;
  UPDATE private.app_connections c SET used_at = now() WHERE c.id = v_row.id;
  RETURN private.give_app_tokens(v_row.id, p_access, p_refresh);
END;
$$;

-- The app itself lets go (RFC 7009).
CREATE OR REPLACE FUNCTION public.app_let_go(p_token TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row private.app_connections;
BEGIN
  SELECT c.* INTO v_row FROM private.app_tokens t JOIN private.app_connections c ON c.id = t.connection_id WHERE t.token_hash = p_token;
  IF v_row.id IS NOT NULL THEN
    PERFORM private.end_apps(v_row.user_id, 'app', v_row.id);
  END IF;
END;
$$;

-- Whose token it is. NULL: nobody's any more.
CREATE OR REPLACE FUNCTION public.app_session(p_token TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT jsonb_build_object('connection', c.id, 'client', c.client_id, 'scopes', c.scopes, 'expires_at', EXTRACT(EPOCH FROM t.expires_at)::BIGINT)
  FROM private.app_tokens t JOIN private.app_connections c ON c.id = t.connection_id
  WHERE t.token_hash = p_token AND t.kind = 'access' AND t.expires_at > now() AND private.app_is_live(c)
    AND private.app_member_refusal(c.user_id) IS DISTINCT FROM 'ended';
$$;

-- 5. What an app can do. Each of these runs as the member, under the same row rules and triggers as the website, and only ever
-- for that member: no name of anybody else is taken from the app but the number of a request the rules already show them.
CREATE OR REPLACE FUNCTION private.app_my_day(p_today DATE, p_tz TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'today', p_today, 'time_zone', p_tz,
    'name', (SELECT me.full_name FROM public.profiles me WHERE me.id = (SELECT auth.uid())),
    'position', (SELECT x ->> 'title' FROM public.my_position() x),
    'department', (SELECT x ->> 'department' FROM public.my_position() x),
    'attendance', (SELECT jsonb_build_object('status', a.status, 'note', a.note, 'marked_at', a.marked_at)
                   FROM public.work_attendance a WHERE a.user_id = (SELECT auth.uid()) AND a.attendance_date = p_today),
    'work_waiting_for_review', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = (SELECT auth.uid()) AND t.status IN ('submitted', 'in_review')),
    'work_that_needs_changes', (SELECT count(*) FROM public.work_tasks t WHERE t.submitted_by = (SELECT auth.uid()) AND t.status = 'needs_revision'),
    'leave_now_or_ahead', (SELECT COALESCE(jsonb_agg(jsonb_build_object('leave_id', l.id, 'type', l.leave_type, 'start_date', l.start_date, 'end_date', l.end_date, 'status', l.status) ORDER BY l.start_date), '[]'::JSONB)
                           FROM public.work_leave_requests l WHERE l.requester_id = (SELECT auth.uid()) AND l.status IN ('pending', 'approved') AND l.end_date >= p_today),
    'corpus_uploads_today', (SELECT COALESCE(sum(d.uploads), 0) FROM public.my_upload_days(p_tz) d WHERE d.day = p_today),
    'corpus_uploads_last_7_days', (SELECT COALESCE(sum(d.uploads), 0) FROM public.my_upload_days(p_tz) d WHERE d.day > p_today - 7),
    'unread_notifications', public.my_unread_notification_count());
$$;

CREATE OR REPLACE FUNCTION private.app_my_attendance(p JSONB, p_today DATE)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('today', p_today, 'from', w.since, 'to', w.until, 'days', COALESCE((
    SELECT jsonb_agg(jsonb_build_object('date', a.attendance_date, 'status', a.status, 'note', a.note) ORDER BY a.attendance_date DESC)
    FROM public.work_attendance a WHERE a.user_id = (SELECT auth.uid()) AND a.attendance_date BETWEEN w.since AND w.until), '[]'::JSONB))
  FROM (SELECT GREATEST(COALESCE((p ->> 'from')::DATE, u.until - 29), u.until - 365) AS since, u.until FROM (SELECT COALESCE((p ->> 'to')::DATE, p_today) AS until) u) w;
$$;

CREATE OR REPLACE FUNCTION private.app_work_row(t public.work_tasks)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('work_id', t.id, 'submitted_at', t.created_at, 'department', t.department_id, 'as_intern', t.as_intern, 'notes', left(t.notes, 2000),
    'files', (SELECT COALESCE(jsonb_agg(f ->> 'name'), '[]'::JSONB) FROM jsonb_array_elements(t.attachments) f), 'status', t.status, 'review_note', t.review_note, 'reviewed_at', t.reviewed_at);
$$;

CREATE OR REPLACE FUNCTION private.app_my_work(p JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('work', COALESCE(jsonb_agg(private.app_work_row(t) ORDER BY t.created_at DESC), '[]'::JSONB))
  FROM (SELECT * FROM public.work_tasks x WHERE x.submitted_by = (SELECT auth.uid()) AND (p ->> 'status' IS NULL OR x.status = p ->> 'status')
        ORDER BY x.created_at DESC LIMIT LEAST(GREATEST(COALESCE((p ->> 'limit')::INTEGER, 10), 1), 50)) t;
$$;

CREATE OR REPLACE FUNCTION private.app_leave_row(l public.work_leave_requests)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('leave_id', l.id, 'type', l.leave_type, 'start_date', l.start_date, 'end_date', l.end_date, 'reason', l.reason, 'status', l.status, 'asked_at', l.created_at, 'decided_at', l.reviewed_at);
$$;

CREATE OR REPLACE FUNCTION private.app_my_leave(p JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('leave', COALESCE(jsonb_agg(private.app_leave_row(l) ORDER BY l.start_date DESC), '[]'::JSONB))
  FROM (SELECT * FROM public.work_leave_requests x WHERE x.requester_id = (SELECT auth.uid())
        ORDER BY x.start_date DESC LIMIT LEAST(GREATEST(COALESCE((p ->> 'limit')::INTEGER, 10), 1), 50)) l;
$$;

CREATE OR REPLACE FUNCTION private.app_my_uploads(p JSONB, p_tz TEXT)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'uploads', COALESCE((SELECT jsonb_agg(jsonb_build_object('corpus_number', u.corpus_seq, 'file', u.original_filename, 'uploaded_at', u.created_at, 'status', u.status, 'training', u.training_status, 'quality', u.quality_status) ORDER BY u.created_at DESC)
      FROM (SELECT * FROM public.corpus_uploads x WHERE x.uploaded_by = (SELECT auth.uid()) AND NOT x.is_trashed
            ORDER BY x.created_at DESC LIMIT LEAST(GREATEST(COALESCE((p ->> 'limit')::INTEGER, 10), 1), 50)) u), '[]'::JSONB),
    'per_day', COALESCE((SELECT jsonb_agg(jsonb_build_object('date', d.day, 'uploads', d.uploads) ORDER BY d.day DESC) FROM (SELECT * FROM public.my_upload_days(p_tz) LIMIT 14) d), '[]'::JSONB));
$$;

CREATE OR REPLACE FUNCTION private.app_my_notifications(p JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('unread', public.my_unread_notification_count(),
    'notifications', COALESCE(jsonb_agg(jsonb_build_object('title', n.title, 'text', n.body, 'about', n.kind, 'at', n.created_at, 'unread', n.read_at IS NULL) ORDER BY n.created_at DESC), '[]'::JSONB))
  FROM (SELECT * FROM public.user_notifications x WHERE x.user_id = (SELECT auth.uid()) AND (x.read_at IS NULL OR NOT COALESCE((p ->> 'unread_only')::BOOLEAN, false))
        ORDER BY x.created_at DESC LIMIT LEAST(GREATEST(COALESCE((p ->> 'limit')::INTEGER, 15), 1), 50)) n;
$$;

CREATE OR REPLACE FUNCTION private.app_department_items(p JSONB)
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('my_departments', to_jsonb(private.my_units()),
    'items', COALESCE(jsonb_agg(jsonb_build_object('kind', CASE i.resource_type WHEN 'projects' THEN 'project' ELSE 'blocker' END, 'department', i.department_id, 'title', i.title, 'text', left(i.summary, 1000), 'status', i.status, 'by', i.owner_name, 'since', i.created_at) ORDER BY i.created_at DESC), '[]'::JSONB))
  FROM (SELECT * FROM public.department_resources x WHERE x.resource_type = ANY (CASE p ->> 'kind' WHEN 'project' THEN ARRAY['projects'] WHEN 'blocker' THEN ARRAY['blockers'] ELSE ARRAY['projects', 'blockers'] END)
        ORDER BY x.created_at DESC LIMIT 50) i;
$$;

CREATE OR REPLACE FUNCTION private.app_mark_attendance(p JSONB, p_today DATE)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_before TEXT := (SELECT a.status FROM public.work_attendance a WHERE a.user_id = auth.uid() AND a.attendance_date = p_today);
  v_row public.work_attendance;
BEGIN
  INSERT INTO public.work_attendance AS a (user_id, attendance_date, status, note)
  VALUES (auth.uid(), p_today, COALESCE(p ->> 'status', 'present'), COALESCE(p ->> 'note', ''))
  ON CONFLICT (user_id, attendance_date) DO UPDATE SET status = EXCLUDED.status, note = CASE WHEN p ? 'note' THEN EXCLUDED.note ELSE a.note END
  RETURNING * INTO v_row;
  RETURN jsonb_build_object('date', v_row.attendance_date, 'status', v_row.status, 'note', v_row.note, 'marked_at', v_row.marked_at, 'was_before', v_before);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_submit_work(p JSONB, p_today DATE)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_notes TEXT := trim(COALESCE(p ->> 'notes', ''));
  v_row public.work_tasks;
  v_marked BOOLEAN := false;
BEGIN
  IF char_length(v_notes) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'Say what was done, in at most 5,000 characters.' USING ERRCODE = '22023';
  END IF;
  -- An assistant that got no answer asks again. The same words within ten minutes are the same work.
  SELECT * INTO v_row FROM public.work_tasks t
  WHERE t.submitted_by = auth.uid() AND t.notes = v_notes AND t.status = 'submitted' AND t.created_at > now() - interval '10 minutes' LIMIT 1;
  IF v_row.id IS NOT NULL THEN
    RETURN private.app_work_row(v_row) || jsonb_build_object('already_submitted', true);
  END IF;
  INSERT INTO public.work_tasks (submitted_by, notes, as_intern) VALUES (auth.uid(), v_notes, COALESCE((p ->> 'as_intern')::BOOLEAN, false)) RETURNING * INTO v_row;
  -- As on the page: who submits work is there.
  INSERT INTO public.work_attendance (user_id, attendance_date, status, note) VALUES (auth.uid(), p_today, 'present', 'Marked automatically via task submission')
  ON CONFLICT (user_id, attendance_date) DO NOTHING;
  v_marked := FOUND;
  RETURN private.app_work_row(v_row) || jsonb_build_object('marked_present_today', v_marked);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_withdraw_work(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row public.work_tasks;
BEGIN
  DELETE FROM public.work_tasks t WHERE t.id = (p ->> 'work_id')::UUID AND t.submitted_by = auth.uid() AND t.status = 'submitted' RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Only your own work that nobody has looked at yet can be taken back.' USING ERRCODE = '22023';
  END IF;
  RETURN private.app_work_row(v_row) || jsonb_build_object('status', 'withdrawn');
END;
$$;

CREATE OR REPLACE FUNCTION private.app_request_leave(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_from DATE := (p ->> 'start_date')::DATE;
  v_to DATE := COALESCE((p ->> 'end_date')::DATE, v_from);
  v_reason TEXT := trim(COALESCE(p ->> 'reason', ''));
  v_clash TEXT;
  v_row public.work_leave_requests;
BEGIN
  IF v_from IS NULL OR v_to < v_from THEN
    RAISE EXCEPTION 'End date must be on or after the start date.' USING ERRCODE = '22023';
  ELSIF char_length(v_reason) NOT BETWEEN 3 AND 2000 THEN
    RAISE EXCEPTION 'Give a short reason for the leave, in at most 2,000 characters.' USING ERRCODE = '22023';
  END IF;
  SELECT CASE l.status WHEN 'approved' THEN 'approved' ELSE 'waiting' END INTO v_clash FROM public.work_leave_requests l
  WHERE l.requester_id = auth.uid() AND l.status IN ('pending', 'approved') AND l.start_date <= v_to AND l.end_date >= v_from LIMIT 1;
  IF v_clash IS NOT NULL THEN
    RAISE EXCEPTION 'You already have % leave on some of these days.', v_clash USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.work_leave_requests (requester_id, leave_type, start_date, end_date, reason) VALUES (auth.uid(), COALESCE(p ->> 'type', 'casual'), v_from, v_to, v_reason) RETURNING * INTO v_row;
  RETURN private.app_leave_row(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_cancel_leave(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row public.work_leave_requests;
BEGIN
  UPDATE public.work_leave_requests l SET status = 'cancelled' WHERE l.id = (p ->> 'leave_id')::UUID AND l.requester_id = auth.uid() AND l.status = 'pending' RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'Only your own leave that nobody has decided yet can be cancelled here.' USING ERRCODE = '22023';
  END IF;
  RETURN private.app_leave_row(v_row);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_report_blocker(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_title TEXT := trim(COALESCE(p ->> 'title', ''));
  v_mine TEXT[] := ARRAY(SELECT d.id FROM public.departments d WHERE d.id = ANY (private.my_units()) ORDER BY d.id);
  v_department TEXT := COALESCE(p ->> 'department', CASE WHEN cardinality(v_mine) = 1 THEN v_mine[1] END);
  v_row public.department_resources;
BEGIN
  IF v_department IS NULL OR NOT v_department = ANY (v_mine) THEN
    RAISE EXCEPTION '%', CASE WHEN cardinality(v_mine) = 0 THEN 'You have no department yet, so there is nobody to report it to.' ELSE 'Say which of your departments: ' || array_to_string(v_mine, ', ') || '.' END USING ERRCODE = '22023';
  ELSIF char_length(v_title) NOT BETWEEN 1 AND 160 THEN
    RAISE EXCEPTION 'Give the blocker a title of at most 160 characters.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_row FROM public.department_resources d
  WHERE d.owner_id = auth.uid() AND d.department_id = v_department AND d.resource_type = 'blockers' AND d.title = v_title AND d.status = 'open' AND d.created_at > now() - interval '10 minutes' LIMIT 1;
  IF v_row.id IS NULL THEN
    INSERT INTO public.department_resources (department_id, resource_type, title, summary, status)
    VALUES (v_department, 'blockers', v_title, left(trim(COALESCE(p ->> 'text', '')), 2000), 'open') RETURNING * INTO v_row;
  END IF;
  RETURN jsonb_build_object('department', v_row.department_id, 'title', v_row.title, 'text', v_row.summary, 'status', v_row.status, 'since', v_row.created_at);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_team_requests()
RETURNS JSONB
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'work_to_review', (SELECT COALESCE(jsonb_agg(private.app_work_row(t) || jsonb_build_object('member', t.submitter_name) ORDER BY t.created_at), '[]'::JSONB)
      FROM (SELECT * FROM public.work_tasks x WHERE x.submitted_by <> (SELECT auth.uid()) AND x.status IN ('submitted', 'in_review') ORDER BY x.created_at LIMIT 30) t),
    'leave_to_decide', (SELECT COALESCE(jsonb_agg(private.app_leave_row(l) || jsonb_build_object('member', l.requester_name) ORDER BY l.created_at), '[]'::JSONB)
      FROM (SELECT * FROM public.work_leave_requests x WHERE x.requester_id <> (SELECT auth.uid()) AND x.status = 'pending' ORDER BY x.created_at LIMIT 30) l));
$$;

CREATE OR REPLACE FUNCTION private.app_review_work(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_note TEXT := trim(COALESCE(p ->> 'note', ''));
  v_row public.work_tasks;
BEGIN
  IF p ->> 'decision' IS NULL OR p ->> 'decision' NOT IN ('accepted', 'needs_revision') THEN
    RAISE EXCEPTION 'Work is either accepted or needs changes.' USING ERRCODE = '22023';
  ELSIF p ->> 'decision' = 'needs_revision' AND v_note = '' THEN
    RAISE EXCEPTION 'Say in the note what has to change.' USING ERRCODE = '22023';
  ELSIF char_length(v_note) > 1000 THEN
    RAISE EXCEPTION 'A note has at most 1,000 characters.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.work_tasks t SET status = p ->> 'decision', review_note = v_note
  WHERE t.id = (p ->> 'work_id')::UUID AND t.submitted_by <> auth.uid() AND t.status IN ('submitted', 'in_review') RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This work is already decided, or it is not yours to review.' USING ERRCODE = '22023';
  END IF;
  RETURN private.app_work_row(v_row) || jsonb_build_object('member', v_row.submitter_name);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_decide_leave(p JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_row public.work_leave_requests;
BEGIN
  IF p ->> 'decision' IS NULL OR p ->> 'decision' NOT IN ('approved', 'declined') THEN
    RAISE EXCEPTION 'Leave is either approved or declined.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.work_leave_requests l SET status = p ->> 'decision'
  WHERE l.id = (p ->> 'leave_id')::UUID AND l.requester_id <> auth.uid() AND l.status = 'pending' RETURNING * INTO v_row;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'This leave is already decided, or it is not yours to decide.' USING ERRCODE = '22023';
  END IF;
  RETURN private.app_leave_row(v_row) || jsonb_build_object('member', v_row.requester_name);
END;
$$;

-- 6. One call. The token is looked up, the limits are checked, and then the transaction becomes the member. It carries no session,
-- so everything that asks for a fresh code, a sign-in or a device refuses by itself.
CREATE OR REPLACE FUNCTION private.app_open(p_token TEXT, p_tool TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_row private.app_connections;
  v_why TEXT;
  v_writes BOOLEAN := private.app_writes(p_tool);
BEGIN
  SELECT c.* INTO v_row FROM private.app_tokens t JOIN private.app_connections c ON c.id = t.connection_id
  WHERE t.token_hash = p_token AND t.kind = 'access' AND t.expires_at > now();
  v_why := CASE WHEN v_row.id IS NULL OR NOT private.app_is_live(v_row) THEN 'ended' ELSE private.app_member_refusal(v_row.user_id) END;
  v_why := COALESCE(v_why, CASE
    WHEN private.app_scope_of(p_tool) IS NULL THEN 'unknown_tool'
    WHEN NOT private.app_scope_of(p_tool) = ANY (v_row.scopes) THEN 'not_allowed'
    WHEN (SELECT count(*) FROM private.app_calls l WHERE l.user_id = v_row.user_id AND l.at > clock_timestamp() - interval '1 minute') >= 60
      OR v_writes AND (SELECT count(*) FILTER (WHERE l.at > clock_timestamp() - interval '1 minute') >= 20 OR count(*) >= 200
                       FROM private.app_calls l WHERE l.user_id = v_row.user_id AND l.wrote AND l.at > clock_timestamp() - interval '1 day') THEN 'busy'
  END);
  IF v_why IS NOT NULL THEN
    RETURN jsonb_build_object('refused', v_why);
  END IF;
  IF v_row.used_at < now() - interval '1 minute' THEN
    UPDATE private.app_connections c SET used_at = now() WHERE c.id = v_row.id;
  END IF;
  RETURN jsonb_build_object('connection', v_row.id, 'user', v_row.user_id, 'tz', v_row.time_zone, 'wrote', v_writes);
END;
$$;

CREATE OR REPLACE FUNCTION private.app_note_call(p_open JSONB, p_tool TEXT, p_refused TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  INSERT INTO private.app_calls (connection_id, user_id, tool, wrote, refused)
  VALUES ((p_open ->> 'connection')::UUID, (p_open ->> 'user')::UUID, p_tool, (p_open ->> 'wrote')::BOOLEAN, p_refused);
$$;

CREATE OR REPLACE FUNCTION public.app_tool(p_token TEXT, p_tool TEXT, p_args JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_open JSONB := private.app_open(p_token, p_tool);
  p JSONB := COALESCE(p_args, '{}'::JSONB);
  v_tz TEXT := v_open ->> 'tz';
  v_today DATE;
  v_out JSONB;
  v_refused TEXT;
  v_says TEXT;
  v_role TEXT := current_user;
BEGIN
  IF v_open ? 'refused' THEN
    RETURN v_open;
  END IF;
  v_today := (now() AT TIME ZONE v_tz)::DATE;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_open -> 'user', 'role', 'authenticated', 'aal', 'aal2')::TEXT, true);
  PERFORM set_config('request.jwt.claim.sub', v_open ->> 'user', true);
  PERFORM set_config('role', 'authenticated', true);
  BEGIN
    v_out := CASE p_tool
      WHEN 'get_my_day' THEN private.app_my_day(v_today, v_tz)
      WHEN 'list_my_attendance' THEN private.app_my_attendance(p, v_today)
      WHEN 'list_my_work' THEN private.app_my_work(p)
      WHEN 'list_my_leave' THEN private.app_my_leave(p)
      WHEN 'list_my_uploads' THEN private.app_my_uploads(p, v_tz)
      WHEN 'list_my_notifications' THEN private.app_my_notifications(p)
      WHEN 'list_department_items' THEN private.app_department_items(p)
      WHEN 'mark_attendance' THEN private.app_mark_attendance(p, v_today)
      WHEN 'submit_work' THEN private.app_submit_work(p, v_today)
      WHEN 'withdraw_work' THEN private.app_withdraw_work(p)
      WHEN 'request_leave' THEN private.app_request_leave(p)
      WHEN 'cancel_leave' THEN private.app_cancel_leave(p)
      WHEN 'report_blocker' THEN private.app_report_blocker(p)
      WHEN 'mark_notifications_read' THEN jsonb_build_object('marked_read', public.mark_my_notifications_read())
      WHEN 'get_team_today' THEN public.workspace_today(v_tz)
      WHEN 'list_team_requests' THEN private.app_team_requests()
      WHEN 'review_work' THEN private.app_review_work(p)
      WHEN 'decide_leave' THEN private.app_decide_leave(p)
    END;
  EXCEPTION
    -- Words of our own are for the member. Of anything else only the edge function hears, for its log.
    WHEN invalid_parameter_value OR program_limit_exceeded THEN v_refused := 'said_no'; v_says := SQLERRM;
    WHEN insufficient_privilege THEN v_refused := 'not_yours'; v_says := SQLERRM;
    WHEN OTHERS THEN v_refused := 'failed'; v_says := SQLSTATE || ' ' || SQLERRM;
  END;
  PERFORM set_config('role', v_role, true);
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM private.app_note_call(v_open, p_tool, v_refused);
  RETURN CASE WHEN v_refused IS NULL THEN jsonb_build_object('result', v_out) ELSE jsonb_build_object('refused', v_refused, 'says', v_says) END;
END;
$$;

-- 7. A new password, or an account whose last authenticator is gone (account recovery), ends every connection.
CREATE OR REPLACE FUNCTION private.end_apps_of_changed_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_TABLE_NAME = 'users' THEN
    PERFORM private.end_apps(NEW.id, 'password');
  ELSIF NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = OLD.user_id AND f.status::TEXT = 'verified') THEN
    PERFORM private.end_apps(OLD.user_id, 'account');
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE TRIGGER trg_end_apps_on_new_password AFTER UPDATE OF encrypted_password ON auth.users
  FOR EACH ROW WHEN (OLD.encrypted_password IS DISTINCT FROM NEW.encrypted_password) EXECUTE FUNCTION private.end_apps_of_changed_account();
CREATE OR REPLACE TRIGGER trg_end_apps_without_factor AFTER DELETE ON auth.mfa_factors
  FOR EACH ROW WHEN (OLD.status::TEXT = 'verified') EXECUTE FUNCTION private.end_apps_of_changed_account();

-- 8. What is over is thrown away once a day.
CREATE OR REPLACE FUNCTION private.clean_apps()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $$
  DELETE FROM private.app_tokens t WHERE t.expires_at < now() - interval '1 day' OR t.spent_at < now() - interval '7 days';
  DELETE FROM private.app_codes d WHERE d.created_at < now() - interval '1 day';
  DELETE FROM private.app_calls l WHERE l.at < now() - interval '90 days';
  DELETE FROM private.app_connections c WHERE LEAST(c.ended_at, c.ends_at, c.used_at + interval '30 days') < now() - interval '90 days';
  DELETE FROM private.app_clients c WHERE COALESCE(c.used_at + interval '400 days', c.created_at + interval '30 days') < now() AND NOT c.built_in
    AND NOT EXISTS (SELECT 1 FROM private.app_connections x WHERE x.client_id = c.client_id);
$$;
SELECT cron.unschedule('connected-apps-cleanup') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'connected-apps-cleanup');
SELECT cron.schedule('connected-apps-cleanup', '52 2 * * *', 'SELECT private.clean_apps();');

-- 9. Who may call what.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT p.oid::REGPROCEDURE AS sig, p.proname, n.nspname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE (n.nspname = 'private' AND (p.proname LIKE 'app\_%' OR p.proname IN ('end_apps', 'end_apps_of_changed_account', 'give_app_tokens', 'clean_apps')))
       OR (n.nspname = 'public' AND p.proname IN ('connect_request', 'connect_app', 'my_connected_apps', 'disconnect_app', 'app_client_age', 'app_client_save', 'app_take_code', 'app_renew', 'app_let_go', 'app_session', 'app_tool')) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f.sig);
    IF f.nspname = 'public' AND f.proname LIKE 'app\_%' OR f.proname IN ('app_open', 'app_note_call') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    ELSIF f.nspname = 'public' OR f.proname IN ('app_my_day', 'app_my_attendance', 'app_work_row', 'app_my_work', 'app_leave_row', 'app_my_leave', 'app_my_uploads', 'app_my_notifications', 'app_department_items',
        'app_mark_attendance', 'app_submit_work', 'app_withdraw_work', 'app_request_leave', 'app_cancel_leave', 'app_report_blocker', 'app_team_requests', 'app_review_work', 'app_decide_leave') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END $$;
