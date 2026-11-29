import { supabaseAdmin } from "@/app/lib/supabase/server";
import {
  computeLinkedInSyncStatus,
  sanitizeLinkedInProfileForLocked,
  type DefaultResumePayload,
  type LinkedInDriftItem,
  type LinkedInProfileView,
  type LinkedInScoreBreakdown,
  type LinkedInSyncedDraft,
  type MasterResumeVersionView,
  type MasterResumeView,
  type MyResumeWorkspaceResponse,
  type ResumeSourceType,
} from "@/app/utils/myResumeSanitizer";

interface MasterResumeRow {
  id: string;
  user_id: string;
  title: string;
  is_default: boolean;
  active_version_id: string | null;
  created_at: string;
  updated_at: string;
}

interface MasterResumeVersionRow {
  id: string;
  master_resume_id: string;
  user_id: string;
  version_number: number;
  label: string | null;
  content: string;
  source_type: ResumeSourceType;
  attached_resume_id: string | null;
  attached_job_title: string | null;
  attached_company: string | null;
  attached_match_score: number | null;
  resume_strength_score: number | null;
  created_at: string;
}

interface LinkedInSyncRow {
  id: string;
  user_id: string;
  import_source: "pdf" | "paste";
  headline: string | null;
  about: string | null;
  experience_text: string | null;
  raw_text: string | null;
  last_scored_version_id: string | null;
  last_synced_version_id: string | null;
  alignment_score: number | null;
  resume_score_snapshot: number | null;
  score_breakdown: LinkedInScoreBreakdown | null;
  drift_items: LinkedInDriftItem[] | null;
  synced_draft: LinkedInSyncedDraft | null;
  scored_at: string | null;
  synced_at: string | null;
  updated_at: string;
}

function mapVersion(row: MasterResumeVersionRow): MasterResumeVersionView {
  return {
    id: row.id,
    masterResumeId: row.master_resume_id,
    versionNumber: row.version_number,
    label: row.label,
    content: row.content,
    sourceType: row.source_type,
    attachedResumeId: row.attached_resume_id,
    attachedJobTitle: row.attached_job_title,
    attachedCompany: row.attached_company,
    attachedMatchScore: row.attached_match_score,
    resumeStrengthScore: row.resume_strength_score,
    createdAt: row.created_at,
  };
}

function mapLinkedInProfile(
  row: LinkedInSyncRow | null,
  activeVersionId: string | null,
  isUnlocked: boolean
): LinkedInProfileView | null {
  if (!row) return null;
  const hasData = Boolean(
    row.raw_text?.trim() ||
      row.headline?.trim() ||
      row.about?.trim() ||
      row.experience_text?.trim()
  );

  const view: LinkedInProfileView = {
    importSource: row.import_source || "paste",
    headline: row.headline,
    about: row.about,
    experienceText: row.experience_text,
    lastScoredVersionId: row.last_scored_version_id,
    lastSyncedVersionId: row.last_synced_version_id,
    alignmentScore: row.alignment_score,
    resumeScoreSnapshot: row.resume_score_snapshot,
    scoreBreakdown: row.score_breakdown,
    driftItems: Array.isArray(row.drift_items) ? row.drift_items : [],
    syncedDraft: row.synced_draft,
    scoredAt: row.scored_at,
    syncedAt: row.synced_at,
    syncStatus: computeLinkedInSyncStatus({
      hasLinkedInData: hasData,
      activeVersionId,
      lastScoredVersionId: row.last_scored_version_id,
      lastSyncedVersionId: row.last_synced_version_id,
    }),
  };

  return sanitizeLinkedInProfileForLocked(view, isUnlocked);
}

export async function getMyResumeWorkspace(
  userId: string,
  isUnlocked: boolean
): Promise<MyResumeWorkspaceResponse> {
  const [mastersRes, versionsRes, linkedInRes] = await Promise.all([
    supabaseAdmin
      .from("master_resumes")
      .select("*")
      .eq("user_id", userId)
      .order("is_default", { ascending: false })
      .order("updated_at", { ascending: false }),
    supabaseAdmin
      .from("master_resume_versions")
      .select("*")
      .eq("user_id", userId)
      .order("version_number", { ascending: true }),
    supabaseAdmin
      .from("linkedin_sync_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (mastersRes.error) {
    throw new Error(`Failed to load master resumes: ${mastersRes.error.message}`);
  }
  if (versionsRes.error) {
    throw new Error(`Failed to load resume versions: ${versionsRes.error.message}`);
  }
  if (linkedInRes.error) {
    throw new Error(
      `Failed to load LinkedIn sync profile: ${linkedInRes.error.message}`
    );
  }

  const masterRows = (mastersRes.data || []) as MasterResumeRow[];
  const versionRows = (versionsRes.data || []) as MasterResumeVersionRow[];
  const linkedInRow = (linkedInRes.data || null) as LinkedInSyncRow | null;

  const versionsByMaster = new Map<string, MasterResumeVersionView[]>();
  for (const row of versionRows) {
    const list = versionsByMaster.get(row.master_resume_id) || [];
    list.push(mapVersion(row));
    versionsByMaster.set(row.master_resume_id, list);
  }

  const masterResumes: MasterResumeView[] = masterRows.map((m) => {
    const versions = versionsByMaster.get(m.id) || [];
    const fallbackActive =
      versions.length > 0 ? versions[versions.length - 1].id : null;
    return {
      id: m.id,
      title: m.title,
      isDefault: m.is_default,
      activeVersionId: m.active_version_id || fallbackActive,
      createdAt: m.created_at,
      updatedAt: m.updated_at,
      versions,
    };
  });

  const defaultMaster =
    masterResumes.find((m) => m.isDefault) || masterResumes[0] || null;

  return {
    masterResumes,
    defaultMasterResumeId: defaultMaster?.id || null,
    linkedinProfile: mapLinkedInProfile(
      linkedInRow,
      defaultMaster?.activeVersionId || null,
      isUnlocked
    ),
    isUnlocked,
  };
}

export async function getDefaultResumeForUser(
  userId: string,
  specificVersionId?: string | null
): Promise<DefaultResumePayload | null> {
  if (specificVersionId) {
    const { data: verRow } = await supabaseAdmin
      .from("master_resume_versions")
      .select("*")
      .eq("id", specificVersionId)
      .eq("user_id", userId)
      .maybeSingle();

    if (verRow) {
      const typedVer = verRow as MasterResumeVersionRow;
      const { data: masterRow } = await supabaseAdmin
        .from("master_resumes")
        .select("*")
        .eq("id", typedVer.master_resume_id)
        .eq("user_id", userId)
        .maybeSingle();

      if (masterRow) {
        const typedMaster = masterRow as MasterResumeRow;
        return {
          masterResumeId: typedMaster.id,
          title: typedMaster.title,
          isDefault: typedMaster.is_default,
          versionId: typedVer.id,
          versionNumber: typedVer.version_number,
          label: typedVer.label,
          content: typedVer.content,
          sourceType: typedVer.source_type,
          attachedResumeId: typedVer.attached_resume_id,
          attachedJobTitle: typedVer.attached_job_title,
          attachedCompany: typedVer.attached_company,
          attachedMatchScore: typedVer.attached_match_score,
        };
      }
    }
  }

  const { data: defaultMaster } = await supabaseAdmin
    .from("master_resumes")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!defaultMaster) return null;
  const typedMaster = defaultMaster as MasterResumeRow;

  let versionRow: MasterResumeVersionRow | null = null;
  if (typedMaster.active_version_id) {
    const { data } = await supabaseAdmin
      .from("master_resume_versions")
      .select("*")
      .eq("id", typedMaster.active_version_id)
      .eq("user_id", userId)
      .maybeSingle();
    versionRow = (data as MasterResumeVersionRow | null) || null;
  }

  if (!versionRow) {
    const { data } = await supabaseAdmin
      .from("master_resume_versions")
      .select("*")
      .eq("master_resume_id", typedMaster.id)
      .eq("user_id", userId)
      .order("version_number", { ascending: false })
      .limit(1)
      .maybeSingle();
    versionRow = (data as MasterResumeVersionRow | null) || null;
  }

  if (!versionRow) return null;

  return {
    masterResumeId: typedMaster.id,
    title: typedMaster.title,
    isDefault: typedMaster.is_default,
    versionId: versionRow.id,
    versionNumber: versionRow.version_number,
    label: versionRow.label,
    content: versionRow.content,
    sourceType: versionRow.source_type,
    attachedResumeId: versionRow.attached_resume_id,
    attachedJobTitle: versionRow.attached_job_title,
    attachedCompany: versionRow.attached_company,
    attachedMatchScore: versionRow.attached_match_score,
  };
}

async function clearUserDefaultFlag(userId: string): Promise<void> {
  const { error } = await supabaseAdmin
    .from("master_resumes")
    .update({ is_default: false, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_default", true);

  if (error) {
    throw new Error(`Failed to clear prior default resume: ${error.message}`);
  }
}

export interface CreateMasterResumeParams {
  userId: string;
  title: string;
  content: string;
  sourceType: ResumeSourceType;
  label?: string | null;
  setAsDefault?: boolean;
  attachedResumeId?: string | null;
  attachedJobTitle?: string | null;
  attachedCompany?: string | null;
  attachedMatchScore?: number | null;
}

export async function createMasterResume(
  params: CreateMasterResumeParams
): Promise<MasterResumeView> {
  const { count } = await supabaseAdmin
    .from("master_resumes")
    .select("id", { count: "exact", head: true })
    .eq("user_id", params.userId);

  const shouldBeDefault = Boolean(params.setAsDefault) || (count ?? 0) === 0;
  if (shouldBeDefault) {
    await clearUserDefaultFlag(params.userId);
  }

  const nowIso = new Date().toISOString();
  const { data: masterData, error: masterErr } = await supabaseAdmin
    .from("master_resumes")
    .insert({
      user_id: params.userId,
      title: params.title.trim(),
      is_default: shouldBeDefault,
      created_at: nowIso,
      updated_at: nowIso,
    })
    .select("*")
    .single();

  if (masterErr || !masterData) {
    throw new Error(
      `Failed to create main resume: ${masterErr?.message || "unknown error"}`
    );
  }

  const typedMaster = masterData as MasterResumeRow;

  const { data: versionData, error: verErr } = await supabaseAdmin
    .from("master_resume_versions")
    .insert({
      master_resume_id: typedMaster.id,
      user_id: params.userId,
      version_number: 1,
      label: params.label?.trim() || "Initial version",
      content: params.content.trim(),
      source_type: params.sourceType,
      attached_resume_id: params.attachedResumeId || null,
      attached_job_title: params.attachedJobTitle?.trim() || null,
      attached_company: params.attachedCompany?.trim() || null,
      attached_match_score:
        typeof params.attachedMatchScore === "number"
          ? Math.max(0, Math.min(100, Math.round(params.attachedMatchScore)))
          : null,
      created_at: nowIso,
    })
    .select("*")
    .single();

  if (verErr || !versionData) {
    await supabaseAdmin.from("master_resumes").delete().eq("id", typedMaster.id);
    throw new Error(
      `Failed to create initial version: ${verErr?.message || "unknown error"}`
    );
  }

  const typedVersion = versionData as MasterResumeVersionRow;

  await supabaseAdmin
    .from("master_resumes")
    .update({ active_version_id: typedVersion.id, updated_at: nowIso })
    .eq("id", typedMaster.id)
    .eq("user_id", params.userId);

  return {
    id: typedMaster.id,
    title: typedMaster.title,
    isDefault: typedMaster.is_default,
    activeVersionId: typedVersion.id,
    createdAt: typedMaster.created_at,
    updatedAt: nowIso,
    versions: [mapVersion(typedVersion)],
  };
}

export async function updateMasterResume(params: {
  userId: string;
  masterResumeId: string;
  title?: string;
  activeVersionId?: string;
  isDefault?: boolean;
}): Promise<MasterResumeRow | null> {
  const { data: existing, error: fetchErr } = await supabaseAdmin
    .from("master_resumes")
    .select("*")
    .eq("id", params.masterResumeId)
    .eq("user_id", params.userId)
    .maybeSingle();

  if (fetchErr || !existing) return null;

  if (params.activeVersionId) {
    const { data: versionCheck } = await supabaseAdmin
      .from("master_resume_versions")
      .select("id")
      .eq("id", params.activeVersionId)
      .eq("master_resume_id", params.masterResumeId)
      .eq("user_id", params.userId)
      .maybeSingle();
    if (!versionCheck) {
      throw new Error("Target version does not belong to this resume.");
    }
  }

  if (params.isDefault === true) {
    await clearUserDefaultFlag(params.userId);
  }

  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (typeof params.title === "string" && params.title.trim().length > 0) {
    updates.title = params.title.trim();
  }
  if (params.activeVersionId) {
    updates.active_version_id = params.activeVersionId;
  }
  if (typeof params.isDefault === "boolean") {
    updates.is_default = params.isDefault;
  }

  const { data: updated, error: updErr } = await supabaseAdmin
    .from("master_resumes")
    .update(updates)
    .eq("id", params.masterResumeId)
    .eq("user_id", params.userId)
    .select("*")
    .single();

  if (updErr) {
    throw new Error(`Failed to update main resume: ${updErr.message}`);
  }

  return updated as MasterResumeRow;
}

export async function deleteMasterResume(
  userId: string,
  masterResumeId: string
): Promise<{ deleted: boolean; promotedDefaultId: string | null }> {
  const { data: existing } = await supabaseAdmin
    .from("master_resumes")
    .select("id, is_default")
    .eq("id", masterResumeId)
    .eq("user_id", userId)
    .maybeSingle();

  if (!existing) {
    return { deleted: false, promotedDefaultId: null };
  }

  const { error: delErr } = await supabaseAdmin
    .from("master_resumes")
    .delete()
    .eq("id", masterResumeId)
    .eq("user_id", userId);

  if (delErr) {
    throw new Error(`Failed to delete main resume: ${delErr.message}`);
  }

  let promotedDefaultId: string | null = null;
  if ((existing as { is_default: boolean }).is_default) {
    const { data: nextMaster } = await supabaseAdmin
      .from("master_resumes")
      .select("id")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (nextMaster?.id) {
      await supabaseAdmin
        .from("master_resumes")
        .update({ is_default: true, updated_at: new Date().toISOString() })
        .eq("id", nextMaster.id)
        .eq("user_id", userId);
      promotedDefaultId = nextMaster.id;
    }
  }

  return { deleted: true, promotedDefaultId };
}

export async function appendMasterResumeVersion(params: {
  userId: string;
  masterResumeId: string;
  content: string;
  sourceType: ResumeSourceType;
  label?: string | null;
  setAsDefault?: boolean;
  attachedResumeId?: string | null;
  attachedJobTitle?: string | null;
  attachedCompany?: string | null;
  attachedMatchScore?: number | null;
}): Promise<MasterResumeVersionView | null> {
  const { data: master } = await supabaseAdmin
    .from("master_resumes")
    .select("id")
    .eq("id", params.masterResumeId)
    .eq("user_id", params.userId)
    .maybeSingle();

  if (!master) return null;

  const { data: latestVer } = await supabaseAdmin
    .from("master_resume_versions")
    .select("version_number")
    .eq("master_resume_id", params.masterResumeId)
    .eq("user_id", params.userId)
    .order("version_number", { ascending: false })
    .limit(1)
    .maybeSingle();

  const nextVersionNumber = ((latestVer as { version_number?: number } | null)?.version_number ?? 0) + 1;
  const nowIso = new Date().toISOString();

  const { data: inserted, error: insertErr } = await supabaseAdmin
    .from("master_resume_versions")
    .insert({
      master_resume_id: params.masterResumeId,
      user_id: params.userId,
      version_number: nextVersionNumber,
      label: params.label?.trim() || `Version ${nextVersionNumber}`,
      content: params.content.trim(),
      source_type: params.sourceType,
      attached_resume_id: params.attachedResumeId || null,
      attached_job_title: params.attachedJobTitle?.trim() || null,
      attached_company: params.attachedCompany?.trim() || null,
      attached_match_score:
        typeof params.attachedMatchScore === "number"
          ? Math.max(0, Math.min(100, Math.round(params.attachedMatchScore)))
          : null,
      created_at: nowIso,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    throw new Error(
      `Failed to create version: ${insertErr?.message || "unknown error"}`
    );
  }

  const typedInserted = inserted as MasterResumeVersionRow;

  if (params.setAsDefault) {
    await clearUserDefaultFlag(params.userId);
  }

  const masterUpdates: Record<string, unknown> = {
    active_version_id: typedInserted.id,
    updated_at: nowIso,
  };
  if (params.setAsDefault) {
    masterUpdates.is_default = true;
  }

  await supabaseAdmin
    .from("master_resumes")
    .update(masterUpdates)
    .eq("id", params.masterResumeId)
    .eq("user_id", params.userId);

  return mapVersion(typedInserted);
}

export async function getVersionForUser(
  userId: string,
  versionId: string
): Promise<MasterResumeVersionView | null> {
  const { data } = await supabaseAdmin
    .from("master_resume_versions")
    .select("*")
    .eq("id", versionId)
    .eq("user_id", userId)
    .maybeSingle();

  return data ? mapVersion(data as MasterResumeVersionRow) : null;
}

export async function upsertLinkedInSyncProfile(params: {
  userId: string;
  importSource: "pdf" | "paste";
  headline?: string | null;
  about?: string | null;
  experienceText?: string | null;
  rawText: string;
  versionId: string;
  alignmentScore: number;
  resumeStrengthScore: number;
  scoreBreakdown: LinkedInScoreBreakdown;
  driftItems: LinkedInDriftItem[];
  syncedDraft: LinkedInSyncedDraft;
  isUnlocked: boolean;
}): Promise<LinkedInProfileView> {
  const nowIso = new Date().toISOString();

  // Persist standalone resume strength score back onto the version as well
  await supabaseAdmin
    .from("master_resume_versions")
    .update({ resume_strength_score: params.resumeStrengthScore })
    .eq("id", params.versionId)
    .eq("user_id", params.userId);

  const { data, error } = await supabaseAdmin
    .from("linkedin_sync_profiles")
    .upsert(
      {
        user_id: params.userId,
        import_source: params.importSource,
        headline: params.headline?.trim() || null,
        about: params.about?.trim() || null,
        experience_text: params.experienceText?.trim() || null,
        raw_text: params.rawText.trim(),
        last_scored_version_id: params.versionId,
        alignment_score: params.alignmentScore,
        resume_score_snapshot: params.resumeStrengthScore,
        score_breakdown: params.scoreBreakdown,
        drift_items: params.driftItems,
        synced_draft: params.syncedDraft,
        scored_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: "user_id" }
    )
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      `Failed to save LinkedIn sync profile: ${error?.message || "unknown error"}`
    );
  }

  return mapLinkedInProfile(
    data as LinkedInSyncRow,
    params.versionId,
    params.isUnlocked
  )!;
}

export async function markLinkedInSynced(params: {
  userId: string;
  versionId: string;
  isUnlocked: boolean;
}): Promise<LinkedInProfileView | null> {
  const version = await getVersionForUser(params.userId, params.versionId);
  if (!version) return null;

  const nowIso = new Date().toISOString();
  const { data, error } = await supabaseAdmin
    .from("linkedin_sync_profiles")
    .update({
      last_synced_version_id: params.versionId,
      synced_at: nowIso,
      updated_at: nowIso,
    })
    .eq("user_id", params.userId)
    .select("*")
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to mark LinkedIn synced: ${error.message}`);
  }
  if (!data) return null;

  return mapLinkedInProfile(
    data as LinkedInSyncRow,
    params.versionId,
    params.isUnlocked
  );
}
