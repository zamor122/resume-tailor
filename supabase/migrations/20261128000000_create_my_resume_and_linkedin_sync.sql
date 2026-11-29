-- My Resume Service: Main Resumes, Immutable Versions, and LinkedIn Sync Profiles
-- Strict owner-only RLS; all server API routes authorize via requireAuth(req) + user_id scoping.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS public.master_resumes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT false,
  active_version_id UUID NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_master_resumes_one_default_per_user
  ON public.master_resumes (user_id)
  WHERE is_default = true;

CREATE INDEX IF NOT EXISTS idx_master_resumes_user_updated
  ON public.master_resumes (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.master_resume_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  master_resume_id UUID NOT NULL REFERENCES public.master_resumes(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  version_number INT NOT NULL CHECK (version_number >= 1),
  label TEXT NULL,
  content TEXT NOT NULL,
  source_type TEXT NOT NULL CHECK (
    source_type IN ('upload', 'manual_edit', 'tailor', 'futureproof', 'linkedin_sync')
  ),
  attached_resume_id UUID NULL REFERENCES public.resumes(id) ON DELETE SET NULL,
  attached_job_title TEXT NULL,
  attached_company TEXT NULL,
  attached_match_score INT NULL CHECK (
    attached_match_score IS NULL OR (attached_match_score >= 0 AND attached_match_score <= 100)
  ),
  resume_strength_score INT NULL CHECK (
    resume_strength_score IS NULL OR (resume_strength_score >= 0 AND resume_strength_score <= 100)
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_master_resumes_active_version'
  ) THEN
    ALTER TABLE public.master_resumes
      ADD CONSTRAINT fk_master_resumes_active_version
      FOREIGN KEY (active_version_id) REFERENCES public.master_resume_versions(id)
      ON DELETE SET NULL;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_master_resume_versions_unique_num
  ON public.master_resume_versions (master_resume_id, version_number);

CREATE INDEX IF NOT EXISTS idx_master_resume_versions_master_created
  ON public.master_resume_versions (master_resume_id, version_number DESC);

CREATE INDEX IF NOT EXISTS idx_master_resume_versions_user
  ON public.master_resume_versions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.linkedin_sync_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  import_source TEXT NOT NULL DEFAULT 'paste' CHECK (import_source IN ('pdf', 'paste')),
  headline TEXT NULL,
  about TEXT NULL,
  experience_text TEXT NULL,
  raw_text TEXT NULL,
  last_scored_version_id UUID NULL REFERENCES public.master_resume_versions(id) ON DELETE SET NULL,
  last_synced_version_id UUID NULL REFERENCES public.master_resume_versions(id) ON DELETE SET NULL,
  alignment_score INT NULL CHECK (alignment_score IS NULL OR (alignment_score >= 0 AND alignment_score <= 100)),
  resume_score_snapshot INT NULL CHECK (resume_score_snapshot IS NULL OR (resume_score_snapshot >= 0 AND resume_score_snapshot <= 100)),
  score_breakdown JSONB NULL,
  drift_items JSONB NULL,
  synced_draft JSONB NULL,
  scored_at TIMESTAMPTZ NULL,
  synced_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Enable RLS on all three tables
ALTER TABLE public.master_resumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.master_resume_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.linkedin_sync_profiles ENABLE ROW LEVEL SECURITY;

-- Owner-only policies for master_resumes
DROP POLICY IF EXISTS "Users manage own master resumes" ON public.master_resumes;
CREATE POLICY "Users manage own master resumes" ON public.master_resumes
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Owner-only policies for master_resume_versions
DROP POLICY IF EXISTS "Users manage own master resume versions" ON public.master_resume_versions;
CREATE POLICY "Users manage own master resume versions" ON public.master_resume_versions
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

-- Owner-only policies for linkedin_sync_profiles
DROP POLICY IF EXISTS "Users manage own linkedin sync profile" ON public.linkedin_sync_profiles;
CREATE POLICY "Users manage own linkedin sync profile" ON public.linkedin_sync_profiles
  FOR ALL
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);
