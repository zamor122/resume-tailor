-- ============================================================================
-- Round 3 Manifestation Fixes Migration (Dec 18, 2026)
-- ART-113: Drop orphaned auth.users delete trigger referencing missing public.qr_codes
-- ART-037: Move internal audit/security tables out of PostgREST-exposed public schema
-- ART-114: Server-side token revocation blocklist for immediate post-signout 401s
-- ART-126: Zero-cost free-audit email lead capture storage in internal schema
-- ============================================================================

-- 1. ART-113: Remove orphaned QR-bin trigger blocking every auth.users deletion
DROP TRIGGER IF EXISTS before_user_delete_cleanup_bins ON auth.users;
DROP FUNCTION IF EXISTS public.trigger_cleanup_bins_on_user_delete();
DROP FUNCTION IF EXISTS public.cleanup_user_bins(UUID);

-- 2. ART-037: Isolate internal tables in non-exposed `internal` schema
CREATE SCHEMA IF NOT EXISTS internal;
REVOKE ALL ON SCHEMA internal FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA internal TO service_role;

DO $$
BEGIN
  IF to_regclass('public.account_deletions_audit') IS NOT NULL
     AND to_regclass('internal.account_deletions_audit') IS NULL THEN
    ALTER TABLE public.account_deletions_audit SET SCHEMA internal;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS internal.account_deletions_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deleted_user_id UUID NOT NULL,
  reason TEXT,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

REVOKE ALL ON TABLE internal.account_deletions_audit FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE internal.account_deletions_audit TO service_role;

CREATE OR REPLACE FUNCTION public.log_account_deletion(
  p_deleted_user_id UUID,
  p_reason TEXT DEFAULT 'user_requested'
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = internal, public
AS $$
BEGIN
  INSERT INTO internal.account_deletions_audit (deleted_user_id, reason)
  VALUES (p_deleted_user_id, COALESCE(p_reason, 'user_requested'));
END;
$$;

REVOKE ALL ON FUNCTION public.log_account_deletion(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_account_deletion(UUID, TEXT) TO service_role;

-- 3. ART-114: Server-side token revocation blocklist so replaying pre-signout JWTs 401s immediately
CREATE TABLE IF NOT EXISTS internal.revoked_auth_tokens (
  token_hash TEXT PRIMARY KEY,
  user_id UUID,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '2 hours')
);

CREATE INDEX IF NOT EXISTS idx_internal_revoked_tokens_exp
  ON internal.revoked_auth_tokens (expires_at);

REVOKE ALL ON TABLE internal.revoked_auth_tokens FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE internal.revoked_auth_tokens TO service_role;

CREATE OR REPLACE FUNCTION public.revoke_auth_token(
  p_token_hash TEXT,
  p_user_id UUID DEFAULT NULL,
  p_expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '2 hours')
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = internal, public
AS $$
BEGIN
  INSERT INTO internal.revoked_auth_tokens (token_hash, user_id, expires_at)
  VALUES (p_token_hash, p_user_id, p_expires_at)
  ON CONFLICT (token_hash) DO UPDATE
    SET revoked_at = NOW(),
        expires_at = GREATEST(internal.revoked_auth_tokens.expires_at, EXCLUDED.expires_at);
END;
$$;

REVOKE ALL ON FUNCTION public.revoke_auth_token(TEXT, UUID, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_auth_token(TEXT, UUID, TIMESTAMPTZ) TO service_role;

CREATE OR REPLACE FUNCTION public.is_auth_token_revoked(p_token_hash TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = internal, public
AS $$
DECLARE
  found_revoked BOOLEAN := FALSE;
BEGIN
  SELECT EXISTS (
    SELECT 1
    FROM internal.revoked_auth_tokens
    WHERE token_hash = p_token_hash
      AND expires_at > NOW()
  ) INTO found_revoked;
  RETURN COALESCE(found_revoked, FALSE);
END;
$$;

REVOKE ALL ON FUNCTION public.is_auth_token_revoked(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_auth_token_revoked(TEXT) TO service_role;

-- 4. ART-126: Zero-cost /free-audit email lead capture stored outside public schema
CREATE TABLE IF NOT EXISTS internal.free_audit_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email_hash TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'free-audit',
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirmed_at TIMESTAMPTZ
);

REVOKE ALL ON TABLE internal.free_audit_leads FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE internal.free_audit_leads TO service_role;

CREATE OR REPLACE FUNCTION public.upsert_free_audit_lead(
  p_email_hash TEXT,
  p_email TEXT,
  p_source TEXT DEFAULT 'free-audit',
  p_confirmed BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = internal, public
AS $$
BEGIN
  INSERT INTO internal.free_audit_leads (email_hash, email, source, confirmed, confirmed_at)
  VALUES (
    p_email_hash,
    p_email,
    COALESCE(p_source, 'free-audit'),
    COALESCE(p_confirmed, FALSE),
    CASE WHEN COALESCE(p_confirmed, FALSE) THEN NOW() ELSE NULL END
  )
  ON CONFLICT (email_hash) DO UPDATE
    SET email = EXCLUDED.email,
        source = EXCLUDED.source,
        confirmed = internal.free_audit_leads.confirmed OR EXCLUDED.confirmed,
        confirmed_at = COALESCE(internal.free_audit_leads.confirmed_at, EXCLUDED.confirmed_at);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_free_audit_lead(TEXT, TEXT, TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.upsert_free_audit_lead(TEXT, TEXT, TEXT, BOOLEAN) TO service_role;

-- Include revoked token cleanup inside existing purge job
CREATE OR REPLACE FUNCTION public.purge_expired_guest_runs()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, internal
AS $$
DECLARE
  deleted_count INT := 0;
BEGIN
  DELETE FROM public.resumes
  WHERE is_guest_run = true
    AND user_id IS NULL
    AND guest_expires_at IS NOT NULL
    AND guest_expires_at <= NOW();
  GET DIAGNOSTICS deleted_count = ROW_COUNT;

  DELETE FROM public.sessions
  WHERE (expires_at IS NOT NULL AND expires_at <= NOW())
     OR (revoked_at IS NOT NULL AND revoked_at <= NOW() - INTERVAL '7 days');

  DELETE FROM public.rate_limit_buckets
  WHERE updated_at <= NOW() - INTERVAL '24 hours';

  DELETE FROM public.tailor_result_cache
  WHERE expires_at IS NOT NULL AND expires_at <= NOW();

  DELETE FROM internal.revoked_auth_tokens
  WHERE expires_at <= NOW();

  RETURN deleted_count;
END;
$$;
