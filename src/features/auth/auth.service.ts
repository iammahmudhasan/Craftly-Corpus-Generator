import type { User } from '@supabase/supabase-js';
import { supabase } from '../../lib/supabase';
import {
  AVATAR_BUCKET_NAME,
  buildAvatarStoragePath,
  extractAvatarStoragePath,
  normalizeDisplayName,
  prepareAvatarUploadBlob,
} from '../../lib/profileHelpers';
import { primeAvatarCacheFromBlob, warmAvatarCache } from '../../lib/avatarCache';
import type { UserProfile } from '../../types/database';
import {
  AUTH_METADATA_SYNC_TIMEOUT_MS,
  PROFILE_FETCH_TIMEOUT_MS,
} from './auth.constants';
import {
  createFallbackProfile,
  isUndefinedColumnError,
  mapProfileRowToUserProfile,
  normalizeRole,
  withTimeout,
} from './auth.model';
import { writeCachedProfile } from './authProfileCache.service';
import type { ProfileRowRecord, UpdateProfileParams } from './auth.types';

/** Fetch the authoritative profile row from `public.profiles` with retries and column fallback. */
export async function fetchUserProfileFromDb(
  currentUser: User,
  hasExistingProfile: boolean
): Promise<UserProfile | null> {
  let data: unknown = null;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      let res = await withTimeout(
        supabase
          .from('profiles')
          .select(
            'id, full_name, avatar_url, role, department, position_title, is_ceo, reports_to, phone'
          )
          .eq('id', currentUser.id)
          .single(),
        PROFILE_FETCH_TIMEOUT_MS,
        'Profile sync timed out'
      );
      if (res.error && isUndefinedColumnError(res.error)) {
        res = await withTimeout(
          supabase
            .from('profiles')
            .select('id, full_name, avatar_url, role')
            .eq('id', currentUser.id)
            .single(),
          PROFILE_FETCH_TIMEOUT_MS,
          'Profile sync timed out'
        );
      }
      if (!res.error && res.data) {
        data = res.data;
        lastError = null;
        break;
      }
      lastError = res.error;
    } catch (attemptErr) {
      lastError = attemptErr;
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
  }

  if (lastError) {
    console.error('Profile fetch error:', lastError);
    return hasExistingProfile ? null : createFallbackProfile(currentUser);
  }

  if (!data) {
    return hasExistingProfile ? null : createFallbackProfile(currentUser);
  }

  const mapped = mapProfileRowToUserProfile(data as ProfileRowRecord, currentUser);
  if (mapped.profile.avatar_url) {
    void warmAvatarCache(mapped.profile.avatar_url);
  }

  writeCachedProfile(
    currentUser.id,
    mapped.profile.full_name,
    mapped.profile.role,
    mapped.profile.avatar_url ?? null,
    {
      department: mapped.department,
      position_title: mapped.positionTitle,
      is_ceo: mapped.isCeo,
      reports_to: mapped.reportsTo,
      phone: mapped.phone,
    }
  );

  return mapped.profile;
}

/** Insert the default contributor row on initial signup when missing. */
export async function upsertContributorProfileRow(
  userId: string,
  fullName: string
): Promise<void> {
  try {
    await supabase
      .from('profiles')
      .upsert(
        {
          id: userId,
          full_name: fullName,
          role: 'contributor',
        },
        { onConflict: 'id', ignoreDuplicates: true }
      );
  } catch (profileErr) {
    console.error('Profile sync error:', profileErr);
  }
}

/** Upload optional avatar, persist profile changes, clean up stale objects, and sync metadata. */
export async function persistProfileChanges(params: {
  user: User;
  currentProfile: UserProfile | null;
  update: UpdateProfileParams;
}): Promise<{ profile?: UserProfile; error: Error | null }> {
  const { user, currentProfile, update } = params;
  const { fullName, avatarFile, removeAvatar = false } = update;

  const nameCheck = normalizeDisplayName(fullName);
  if (nameCheck.error) {
    return { error: new Error(nameCheck.error) };
  }

  const previousAvatarUrl = currentProfile?.avatar_url ?? null;
  const previousAvatarPath = extractAvatarStoragePath(previousAvatarUrl);
  let nextAvatarUrl: string | null = removeAvatar ? null : previousAvatarUrl;
  let uploadedNewPath: string | null = null;

  try {
    if (avatarFile) {
      const prepared = await prepareAvatarUploadBlob(avatarFile);
      const storagePath = buildAvatarStoragePath(user.id, prepared.mimeType);
      const { error: uploadErr } = await supabase.storage
        .from(AVATAR_BUCKET_NAME)
        .upload(storagePath, prepared.blob, {
          contentType: prepared.mimeType,
          cacheControl: '31536000',
          upsert: false,
        });
      if (uploadErr) {
        throw new Error(uploadErr.message || 'Failed to upload profile picture.');
      }
      uploadedNewPath = storagePath;
      const { data: pub } = supabase.storage
        .from(AVATAR_BUCKET_NAME)
        .getPublicUrl(storagePath);
      nextAvatarUrl = pub.publicUrl;
      await primeAvatarCacheFromBlob(nextAvatarUrl, prepared.blob);
    }

    const nowIso = new Date().toISOString();
    // Only mutate avatar_url in DB when explicitly uploaded or removed so
    // name-only edits can never accidentally clear an existing avatar.
    const updatePayload: {
      full_name: string;
      updated_at: string;
      avatar_url?: string | null;
    } = {
      full_name: nameCheck.value,
      updated_at: nowIso,
    };
    if (avatarFile || removeAvatar) {
      updatePayload.avatar_url = nextAvatarUrl;
    }

    const { data: updatedRow, error: updateErr } = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', user.id)
      .select('id, full_name, avatar_url, role')
      .single();

    if (updateErr || !updatedRow) {
      if (uploadedNewPath) {
        await supabase.storage
          .from(AVATAR_BUCKET_NAME)
          .remove([uploadedNewPath])
          .catch(() => {});
      }
      throw new Error(updateErr?.message || 'Failed to save profile changes.');
    }

    const typedRow = updatedRow as ProfileRowRecord;
    const normalizedRole = normalizeRole(typedRow.role ?? currentProfile?.role);
    const savedName = typedRow.full_name || nameCheck.value;
    const savedAvatar = typedRow.avatar_url ?? null;

    const preservedDepartment = currentProfile?.department ?? 'operations';
    const preservedPosition = currentProfile?.position_title ?? null;
    const preservedIsCeo = Boolean(currentProfile?.is_ceo);
    const preservedReportsTo = currentProfile?.reports_to ?? null;
    const preservedPhone = currentProfile?.phone ?? null;

    writeCachedProfile(user.id, savedName, normalizedRole, savedAvatar, {
      department: preservedDepartment,
      position_title: preservedPosition,
      is_ceo: preservedIsCeo,
      reports_to: preservedReportsTo,
      phone: preservedPhone,
    });

    const nextProfile: UserProfile = {
      id: user.id,
      email: user.email || null,
      full_name: savedName,
      avatar_url: savedAvatar,
      role: normalizedRole,
      department: preservedDepartment,
      position_title: preservedPosition,
      is_ceo: preservedIsCeo,
      reports_to: preservedReportsTo,
      phone: preservedPhone,
      created_at: user.created_at,
      updated_at: nowIso,
    };

    const ownedPrefix = `${user.id.toLowerCase()}/`;
    if (
      previousAvatarPath &&
      previousAvatarPath !== uploadedNewPath &&
      previousAvatarPath.toLowerCase().startsWith(ownedPrefix) &&
      (uploadedNewPath !== null || removeAvatar)
    ) {
      void supabase.storage
        .from(AVATAR_BUCKET_NAME)
        .remove([previousAvatarPath])
        .catch(() => {});
    }

    await withTimeout(
      supabase.auth.updateUser({
        data: {
          full_name: savedName,
          avatar_url: savedAvatar,
        },
      }),
      AUTH_METADATA_SYNC_TIMEOUT_MS,
      'Auth metadata sync timed out'
    ).catch(() => {});

    return { profile: nextProfile, error: null };
  } catch (err) {
    return {
      error: err instanceof Error ? err : new Error('Failed to update profile.'),
    };
  }
}

/** Recheck session state on non-explicit SIGNED_OUT events outside GoTrue's lock. */
export async function checkRecoveredAuthSession(): Promise<{
  user: User;
  session: NonNullable<
    Awaited<ReturnType<typeof supabase.auth.getSession>>['data']['session']
  >;
} | null> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data?.session?.user) {
      return { user: data.session.user, session: data.session };
    }
  } catch {
    // Fall through to cleared state
  }
  return null;
}
