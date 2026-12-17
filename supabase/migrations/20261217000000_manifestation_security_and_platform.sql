-- ============================================================================
-- Manifestation Fix Pass Migration (ART-001..ART-085)
--
-- HOTFIX CANDIDATE (ART-033): Section 1 below closes anonymous/non-owner reads
-- on public.sessions immediately and invalidates legacy timestamp session IDs.
-- ============================================================================

-- 1. ART-033 HOTFIX: Lock down public.sessions RLS & revoke anon grants
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.sessions FROM anon;
REVOKE ALL ON public.sessions FROM public;

DROP POLICY IF EXISTS "Users can view own sessions" ON public.sessions;
CREATE POLICY "Users can view own sessions" ON public.sessions
  FOR SELECT USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own sessions" ON public.sessions;
CREATE POLICY "Users can update own sessions" ON public.sessions
  FOR UPDATE
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own sessions" ON public.sessions;
CREATE POLICY "Users can delete own sessions" ON public.sessions
  FOR DELETE USING ((select auth.uid()) = user_id);

-- Add TTL/revocation columns to sessions and invalidate legacy predictable timestamp IDs
-- (legacy format: session-<13-digit-ms-timestamp>-<short-random>)
ALTER TABLE public.sessions
  ADD COLUMN IF NOT EXISTS token_hash TEXT,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

UPDATE public.sessions
SET revoked_at = COALESCE(revoked_at, NOW()),
    data = '{}'::jsonb
WHERE id ~ '^session-[0-9]{10,15}-'
  AND revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON public.sessions(token_hash) WHERE token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON public.sessions(expires_at) WHERE expires_at IS NOT NULL;

-- 2. ART-001 / ART-002 / ART-025 / ART-013: Guest token hash, 24h TTL, non-double-count, attestation
ALTER TABLE public.resumes
  ADD COLUMN IF NOT EXISTS guest_token_hash TEXT,
  ADD COLUMN IF NOT EXISTS guest_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS is_guest_run BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS counted_against_quota BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS attestation_state JSONB,
  ADD COLUMN IF NOT EXISTS rubric_version TEXT,
  ADD COLUMN IF NOT EXISTS model_version TEXT,
  ADD COLUMN IF NOT EXISTS input_hash TEXT;

CREATE INDEX IF NOT EXISTS idx_resumes_guest_token_hash ON public.resumes(guest_token_hash) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_resumes_guest_expires_at ON public.resumes(guest_expires_at) WHERE guest_expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_resumes_user_counted ON public.resumes(user_id, counted_against_quota) WHERE user_id IS NOT NULL;

-- Scheduled/on-demand purge for unclaimed expired guest runs (ART-025)
CREATE OR REPLACE FUNCTION public.purge_expired_guest_runs()
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  RETURN deleted_count;
END;
$$;

-- 3. ART-007 / ART-041: Deterministic Winner Cache (keyed by input_hash + model + rubric version)
CREATE TABLE IF NOT EXISTS public.tailor_result_cache (
  cache_key TEXT PRIMARY KEY,
  input_hash TEXT NOT NULL,
  model_version TEXT NOT NULL,
  rubric_version TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  is_guest BOOLEAN NOT NULL DEFAULT false,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

ALTER TABLE public.tailor_result_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tailor_result_cache FROM anon;
REVOKE ALL ON public.tailor_result_cache FROM authenticated;

CREATE INDEX IF NOT EXISTS idx_tailor_cache_expires ON public.tailor_result_cache(expires_at) WHERE expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_tailor_cache_user_id ON public.tailor_result_cache(user_id) WHERE user_id IS NOT NULL;

-- 4. ART-034 / ART-029 / ART-017 / ART-062: Shared distributed rate-limit & global daily inference budget
CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  bucket_key TEXT PRIMARY KEY,
  window_start TIMESTAMPTZ NOT NULL,
  hit_count INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.rate_limit_buckets FROM anon;
REVOKE ALL ON public.rate_limit_buckets FROM authenticated;

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_bucket_key TEXT,
  p_window_seconds INT,
  p_max_hits INT
)
RETURNS TABLE(allowed BOOLEAN, current_count INT, retry_after_seconds INT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_row public.rate_limit_buckets%ROWTYPE;
  v_elapsed INT;
BEGIN
  INSERT INTO public.rate_limit_buckets (bucket_key, window_start, hit_count, updated_at)
  VALUES (p_bucket_key, v_now, 0, v_now)
  ON CONFLICT (bucket_key) DO NOTHING;

  SELECT * INTO v_row
  FROM public.rate_limit_buckets
  WHERE bucket_key = p_bucket_key
  FOR UPDATE;

  v_elapsed := EXTRACT(EPOCH FROM (v_now - v_row.window_start))::INT;
  IF v_elapsed >= p_window_seconds THEN
    UPDATE public.rate_limit_buckets
    SET window_start = v_now, hit_count = 1, updated_at = v_now
    WHERE bucket_key = p_bucket_key;
    RETURN QUERY SELECT true, 1, 0;
  ELSIF v_row.hit_count >= p_max_hits THEN
    RETURN QUERY SELECT false, v_row.hit_count, GREATEST(1, p_window_seconds - v_elapsed);
  ELSE
    UPDATE public.rate_limit_buckets
    SET hit_count = v_row.hit_count + 1, updated_at = v_now
    WHERE bucket_key = p_bucket_key;
    RETURN QUERY SELECT true, v_row.hit_count + 1, 0;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.daily_inference_budget (
  budget_date DATE PRIMARY KEY,
  request_count INT NOT NULL DEFAULT 0,
  estimated_tokens BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.daily_inference_budget ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.daily_inference_budget FROM anon;
REVOKE ALL ON public.daily_inference_budget FROM authenticated;

CREATE OR REPLACE FUNCTION public.check_and_increment_daily_budget(
  p_max_requests INT,
  p_max_tokens BIGINT,
  p_estimated_tokens INT
)
RETURNS TABLE(allowed BOOLEAN, request_count INT, estimated_tokens BIGINT)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_today DATE := CURRENT_DATE;
  v_row public.daily_inference_budget%ROWTYPE;
BEGIN
  INSERT INTO public.daily_inference_budget (budget_date, request_count, estimated_tokens, updated_at)
  VALUES (v_today, 0, 0, NOW())
  ON CONFLICT (budget_date) DO NOTHING;

  SELECT * INTO v_row
  FROM public.daily_inference_budget
  WHERE budget_date = v_today
  FOR UPDATE;

  IF v_row.request_count >= p_max_requests OR (v_row.estimated_tokens + p_estimated_tokens) > p_max_tokens THEN
    RETURN QUERY SELECT false, v_row.request_count, v_row.estimated_tokens;
  ELSE
    UPDATE public.daily_inference_budget
    SET request_count = v_row.request_count + 1,
        estimated_tokens = v_row.estimated_tokens + GREATEST(0, p_estimated_tokens),
        updated_at = NOW()
    WHERE budget_date = v_today;
    RETURN QUERY SELECT true, v_row.request_count + 1, v_row.estimated_tokens + GREATEST(0, p_estimated_tokens);
  END IF;
END;
$$;

-- 5. ART-017: Futureproof usage tracking (guest 1 distinct generation, verified account +1)
CREATE TABLE IF NOT EXISTS public.futureproof_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_key TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  resume_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.futureproof_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.futureproof_usage FROM anon;
REVOKE ALL ON public.futureproof_usage FROM authenticated;
CREATE INDEX IF NOT EXISTS idx_fp_usage_actor ON public.futureproof_usage(actor_key);
CREATE INDEX IF NOT EXISTS idx_fp_usage_user ON public.futureproof_usage(user_id) WHERE user_id IS NOT NULL;

-- 6. ART-072 / ART-073 / ART-074 / ART-075: Expanded pass tiers, bulk pass codes, affiliates, audit log
ALTER TABLE public.access_grants
  DROP CONSTRAINT IF EXISTS access_grants_tier_purchased_check;

ALTER TABLE public.access_grants
  ADD CONSTRAINT access_grants_tier_purchased_check
  CHECK (tier_purchased IN ('2D', '7D', '14D', '30D', '90D', 'BUNDLE', 'COVER_LETTER'));

ALTER TABLE public.access_grants
  ADD COLUMN IF NOT EXISTS includes_cover_letter BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS includes_linkedin_review BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS includes_interview_pack BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.bulk_pass_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  buyer_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  buyer_email TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT '30D',
  quantity INT NOT NULL,
  discount_percent INT NOT NULL,
  stripe_session_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bulk_pass_batches ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Buyers can view own batches" ON public.bulk_pass_batches;
CREATE POLICY "Buyers can view own batches" ON public.bulk_pass_batches
  FOR SELECT USING ((select auth.uid()) = buyer_user_id);

CREATE TABLE IF NOT EXISTS public.bulk_pass_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id UUID NOT NULL REFERENCES public.bulk_pass_batches(id) ON DELETE CASCADE,
  code TEXT UNIQUE NOT NULL,
  tier TEXT NOT NULL DEFAULT '30D',
  expires_at TIMESTAMPTZ NOT NULL,
  redeemed_by_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  redeemed_at TIMESTAMPTZ,
  revoked BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.bulk_pass_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bulk_pass_codes FROM anon;
REVOKE ALL ON public.bulk_pass_codes FROM authenticated;

CREATE TABLE IF NOT EXISTS public.affiliate_attributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  stripe_session_id TEXT UNIQUE NOT NULL,
  affiliate_code TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (source_type IN ('link', 'coupon')),
  commission_cents INT NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'reversed', 'blocked_self_referral')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.affiliate_attributions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.affiliate_attributions FROM anon;
REVOKE ALL ON public.affiliate_attributions FROM authenticated;

CREATE TABLE IF NOT EXISTS public.account_deletions_audit (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  deleted_user_id UUID NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reason TEXT
);

ALTER TABLE public.account_deletions_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.account_deletions_audit FROM anon;
REVOKE ALL ON public.account_deletions_audit FROM authenticated;
