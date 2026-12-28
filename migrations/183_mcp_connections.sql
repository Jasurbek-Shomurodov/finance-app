-- Apps a person connected to their finances through the read-only MCP address (/mcp): Claude and other MCP clients.
-- One row is one connection, and its tokens are rows beside it. The code and the tokens are kept only as SHA-256
-- hashes, so nothing here can be used to sign in. Personal and server-only: row level security is on with no policy, so only
-- the server's own key reaches it, and deleting the account deletes its connections. No existing rows change.
-- Apply after 182. Re-runnable.
BEGIN;
CREATE TABLE IF NOT EXISTS public.mcp_connections (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 client_hash text NOT NULL CHECK (client_hash ~ '^[0-9a-f]{64}$'),
 client_name text NOT NULL CHECK (char_length(client_name) BETWEEN 1 AND 80),
 redirect_uri text NOT NULL CHECK (char_length(redirect_uri) <= 512),
 code_hash text NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$'),
 code_challenge text NOT NULL CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
 code_expires_at timestamptz NOT NULL,
 code_used_at timestamptz,
 -- When its newest refresh token runs out; empty until the code is exchanged.
 expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 last_used_at timestamptz
);
CREATE INDEX IF NOT EXISTS mcp_connections_user_idx ON public.mcp_connections(user_id,created_at DESC);
-- Several of a connection's tokens can be good at once: an app may renew from two places in the same moment.
CREATE TABLE IF NOT EXISTS public.mcp_tokens (
 token_hash text PRIMARY KEY CHECK (token_hash ~ '^[0-9a-f]{64}$'),
 connection_id uuid NOT NULL REFERENCES public.mcp_connections(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('access','refresh')),
 expires_at timestamptz NOT NULL,
 -- A refresh token already renewed: shown again long after, it ends the connection.
 replaced_at timestamptz
);
CREATE INDEX IF NOT EXISTS mcp_tokens_connection_idx ON public.mcp_tokens(connection_id);
ALTER TABLE public.mcp_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_tokens FROM PUBLIC,anon,authenticated;
ALTER TABLE public.mcp_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_connections FROM PUBLIC,anon,authenticated;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
 GRANT SELECT,INSERT,UPDATE,DELETE ON public.mcp_connections,public.mcp_tokens TO service_role;
END IF; END $$;

-- The capability version moves to 183, so the app can ask for this migration.
CREATE OR REPLACE FUNCTION public.finance_capabilities() RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=public AS $$
 SELECT jsonb_build_object('schema_version',183,'record_revisions',true,'verified_restore',true)
$$;

NOTIFY pgrst,'reload schema';
COMMIT;
