import { supabase } from './supabase';

export type Profile = {
  full_name: string | null;
  handicap: number | null;
  home_club: string | null;
  home_country: string | null;
  referral_code: string | null;
  // Nullable in the DB (defaults added after the columns existed, so older
  // rows can still be NULL) — treat null as false wherever these render.
  is_public: boolean | null;
  show_ratings_public: boolean | null;
  allow_messages_from_strangers: boolean | null;
  show_in_search: boolean | null;
  show_course_count: boolean | null;
  hide_from_feeds: boolean;
  push_enabled: boolean;
};

const PROFILE_FIELDS =
  'full_name, handicap, home_club, home_country, referral_code, is_public, show_ratings_public, allow_messages_from_strangers, show_in_search, show_course_count, hide_from_feeds, push_enabled';

// Own profile only. Reads the owner-only `my_profile` view: private columns
// (referral_code, push_enabled, privacy toggles) are not selectable on
// `profiles` for other users' rows.
export async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase
    .from('my_profile')
    .select(PROFILE_FIELDS)
    .eq('id', userId)
    .single();

  if (error) throw error;
  return data;
}

export async function updateProfile(
  userId: string,
  updates: {
    full_name: string | null;
    handicap: number | null;
    home_club: string | null;
    home_country: string | null;
    // Onboarding only — omit entirely rather than passing false; consent
    // should only ever be recorded at the moment it's actively given (GDPR),
    // matching web's OnboardingClient.tsx.
    marketing_opt_in?: true;
    marketing_opt_in_at?: string;
  }
): Promise<void> {
  const { error } = await supabase.from('profiles').update(updates).eq('id', userId);
  if (error) throw error;
}

// Web API routes that need the service role; the app has no cookie session,
// so they take the Supabase access token as a Bearer header instead.
async function postToWebApi(path: string): Promise<Response> {
  const apiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!apiBaseUrl) throw new Error('Missing EXPO_PUBLIC_API_BASE_URL');

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('Not signed in');

  return fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
}

/** Sends the one-time welcome DM (same as web onboarding). Idempotent. */
export async function sendWelcomeMessage(): Promise<void> {
  const res = await postToWebApi('/api/welcome');
  if (!res.ok) throw new Error('Could not send welcome message');
}

/**
 * Permanently deletes the signed-in user's account and all of their data
 * via web's /api/delete-account (auth.admin.deleteUser needs the service
 * role, so it can't run from the app). Clears the local session afterwards;
 * a server-side sign-out would fail since the user no longer exists.
 */
export async function deleteAccount(): Promise<void> {
  const res = await postToWebApi('/api/delete-account');
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? 'Could not delete your account. Please try again.');
  }

  await supabase.auth.signOut({ scope: 'local' });
}

export async function updateProfileField(
  userId: string,
  field: keyof Pick<
    Profile,
    | 'is_public'
    | 'show_ratings_public'
    | 'allow_messages_from_strangers'
    | 'show_in_search'
    | 'show_course_count'
    | 'hide_from_feeds'
    | 'push_enabled'
  >,
  value: boolean
): Promise<void> {
  const { error } = await supabase.from('profiles').update({ [field]: value }).eq('id', userId);
  if (error) throw error;
}

// ── About you (public.profile_details) ───────────────────────────────────
// Private, one row per user, created on first save (docs/OPEN_TEE_TIMES_SPEC.md
// §2). Same fields and behaviour as web's ProfileEditClient "About you".

export type ProfileDetails = {
  birth_year: number | null;
  gender: 'male' | 'female' | 'other' | 'undisclosed' | null;
  show_age_gender: boolean;
  tee_time_push: boolean;
};

/** Defaults match the DB column defaults for a user with no row yet. */
export const DEFAULT_PROFILE_DETAILS: ProfileDetails = {
  birth_year: null,
  gender: null,
  show_age_gender: false,
  tee_time_push: true,
};

export async function fetchProfileDetails(userId: string): Promise<ProfileDetails> {
  const { data, error } = await supabase
    .from('profile_details')
    .select('birth_year, gender, show_age_gender, tee_time_push')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw error;
  return data ?? DEFAULT_PROFILE_DETAILS;
}

/** Upsert only the changed columns; the rest keep their value or DB default. */
export async function saveProfileDetails(userId: string, patch: Partial<ProfileDetails>): Promise<void> {
  const { error } = await supabase
    .from('profile_details')
    .upsert({ user_id: userId, ...patch }, { onConflict: 'user_id' });
  if (error) throw error;
}

// ── Age gate (16+) ───────────────────────────────────────────────────────
// Birth year is required (onboarding / the age screen) and locked once set.
// The DB enforces both: a profile_details trigger raises 'under_16' and
// 'birth_year_locked'. Age is year-only, same rule as public.i_am_adult().

export const MIN_AGE = 16;

export class UnderAgeError extends Error {
  constructor() {
    super('under_16');
    this.name = 'UnderAgeError';
  }
}

/**
 * Parses a typed 4-digit year. Accepts any year up to this year (including
 * recent ones) on purpose: a neutral age question that doesn't hint at the
 * cutoff. Returns null when it isn't a plausible birth year.
 */
export function parseBirthYear(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const year = Number(trimmed);
  const current = new Date().getFullYear();
  return year >= current - 120 && year <= current ? year : null;
}

export function isUnderMinAge(birthYear: number): boolean {
  return new Date().getFullYear() - birthYear < MIN_AGE;
}

export async function fetchBirthYear(userId: string): Promise<number | null> {
  const { data, error } = await supabase
    .from('profile_details')
    .select('birth_year')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return (data?.birth_year as number | null | undefined) ?? null;
}

/** Saves the birth year; throws UnderAgeError (nothing saved) when under 16. */
export async function saveBirthYear(userId: string, birthYear: number): Promise<void> {
  if (isUnderMinAge(birthYear)) throw new UnderAgeError();
  const { error } = await supabase
    .from('profile_details')
    .upsert({ user_id: userId, birth_year: birthYear }, { onConflict: 'user_id' });
  if (error) {
    if (error.message.includes('under_16')) throw new UnderAgeError();
    throw error;
  }
}

/**
 * Same query shape as apps/web/src/lib/counts.ts's fetchRoundsForCourseCounts
 * — `parent_round_id IS NULL` is required to avoid double-counting
 * combo-round fan-out children. Duplicated here (not imported) because
 * apps/web isn't a shared package; if mobile's stats ever need more than
 * this one count, move counts.ts into packages/shared instead of
 * re-syncing this by hand.
 */
export async function fetchPlayedCoursesCount(userId: string): Promise<number> {
  const { data, error } = await supabase
    .from('rounds')
    .select('course_id')
    .eq('user_id', userId)
    .is('parent_round_id', null);

  if (error) throw error;
  const uniqueCourseIds = new Set((data ?? []).map((row) => row.course_id));
  return uniqueCourseIds.size;
}
