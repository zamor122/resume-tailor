-- ============================================================================
-- Round 2 Manifestation Fixes Migration (Dec 18, 2026)
-- Zero-cost ($0) Postgres durability & privacy retention cleanup (ART-025, ART-030, ART-034, ART-007)
-- ============================================================================

-- Ensure rate_limit_buckets and tailor_result_cache cleanup runs inside scheduled/on-demand purge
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

  DELETE FROM public.rate_limit_buckets
  WHERE updated_at <= NOW() - INTERVAL '24 hours';

  DELETE FROM public.tailor_result_cache
  WHERE expires_at IS NOT NULL AND expires_at <= NOW();

  RETURN deleted_count;
END;
$$;
