/**
 * Open tee times — mobile data access + formatting.
 * Spec: docs/OPEN_TEE_TIMES_SPEC.md (§2 data model, §4b/§4c). Mirrors
 * apps/web/src/lib/tee-times.ts and the web components' queries. All
 * visibility rules live in the DB (RLS + open_tee_times()); nothing here
 * is a safety filter.
 */
import { supabase } from './supabase';

/**
 * "Everyone" (public) posts are built but hidden for launch: tee times start
 * friends-only. Keep in step with TEE_TIMES_PUBLIC_ENABLED in
 * apps/web/src/lib/tee-times.ts.
 */
export const TEE_TIMES_PUBLIC_ENABLED = false;

export const TEE_TIME_MAX_MESSAGE = 280;
export const TEE_TIME_MAX_DAYS_AHEAD = 60;
export const RATE_LIMIT_COPY = "You've posted 5 tee times in the last 24 hours. Try again later.";

/** One row from public.open_tee_times(). */
export type TeeTimeRow = {
  id: string;
  host_id: string;
  host_name: string | null;
  host_avatar_url: string | null;
  host_handicap: number | null;
  host_age_bracket: string | null;
  host_gender: string | null;
  is_own: boolean;
  is_friend: boolean;
  course_id: string;
  course_name: string;
  club: string | null;
  country: string | null;
  flag: string | null;
  tee_date: string; // 'YYYY-MM-DD', local wall-clock date at the course
  tee_time: string; // 'HH:MM:SS', local wall-clock time at the course
  open_spots: number;
  visibility: 'friends' | 'public';
  notify_friends: boolean;
  message: string | null;
  status: 'open' | 'closed';
  distance_km: number | null;
};

export type Scope = 'all' | 'friends';
export type Sort = 'near' | 'soon';

// ── Formatting (same output as web) ─────────────────────────────────────

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Parse 'YYYY-MM-DD' as a calendar date (UTC midnight) so formatting never
 *  shifts a day because of the device's time zone. */
function parseDate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

/** Parts for the passport-style date stamp: { day: 'Sun', date: '6', month: 'Dec' } */
export function teeDateStamp(d: string): { day: string; date: string; month: string } {
  const dt = parseDate(d);
  return {
    day: DAY_NAMES[dt.getUTCDay()],
    date: String(dt.getUTCDate()),
    month: MONTH_NAMES[dt.getUTCMonth()],
  };
}

/** 'Sun 6 Dec' */
export function formatTeeDate(d: string): string {
  const s = teeDateStamp(d);
  return `${s.day} ${s.date} ${s.month}`;
}

/** '12:40:00' → '12:40' */
export function formatTeeTime(t: string): string {
  return t.slice(0, 5);
}

export function spotsLabel(n: number): string {
  return n === 1 ? '1 spot open' : `${n} spots open`;
}

export function firstName(fullName: string | null | undefined): string {
  const n = (fullName ?? '').trim();
  return n ? n.split(/\s+/)[0] : 'Golfer';
}

const GENDER_LABELS: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other' };

/** '40s · Male' — only what public_demographics() returned (shown by choice). */
export function demographicsLabel(ageBracket: string | null, gender: string | null): string | null {
  const parts = [ageBracket, gender ? GENDER_LABELS[gender] ?? null : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Today as 'YYYY-MM-DD' in the device's local time zone. */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** 'YYYY-MM-DD' + n days. */
export function addDays(d: string, n: number): string {
  const dt = parseDate(d);
  dt.setUTCDate(dt.getUTCDate() + n);
  return dt.toISOString().slice(0, 10);
}

/** Birth year → 18+? Same rule as public.i_am_adult(). */
export function isAdultBirthYear(birthYear: number | null | undefined): boolean {
  return birthYear != null && new Date().getFullYear() - birthYear >= 18;
}

// ── Overview ────────────────────────────────────────────────────────────

export async function fetchOpenTeeTimes(params: {
  lat: number | null;
  lng: number | null;
  scope: Scope;
  sort: Sort;
  limit?: number;
}): Promise<TeeTimeRow[]> {
  const { data, error } = await supabase.rpc('open_tee_times', {
    p_lat: params.lat,
    p_lng: params.lng,
    p_scope: params.scope,
    p_sort: params.sort,
    p_limit: params.limit ?? 100,
  });
  if (error) throw error;
  return (data ?? []) as TeeTimeRow[];
}

/** Club page section (§4d). */
export async function fetchClubTeeTimes(club: string, country: string): Promise<TeeTimeRow[]> {
  const { data, error } = await supabase.rpc('open_tee_times', {
    p_club: club,
    p_country: country,
    p_scope: TEE_TIMES_PUBLIC_ENABLED ? 'all' : 'friends',
    p_sort: 'soon',
    p_limit: 5,
  });
  if (error) throw error;
  return (data ?? []) as TeeTimeRow[];
}

type LastRoundCourse = { club: string | null; name: string; latitude: number | null; longitude: number | null };

/** Fallback reference point when location is denied: the course of the
 *  user's last logged round (same as web's overview). */
export async function fetchLastRoundLocation(userId: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const { data, error } = await supabase
    .from('rounds')
    .select('created_at, courses(club, name, latitude, longitude)')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(1)
    .returns<{ courses: LastRoundCourse | LastRoundCourse[] | null }[]>();
  if (error) throw error;
  const c = Array.isArray(data?.[0]?.courses) ? data?.[0]?.courses[0] : data?.[0]?.courses;
  if (!c || c.latitude == null || c.longitude == null) return null;
  return { lat: c.latitude, lng: c.longitude, label: c.club ?? c.name };
}

// ── Own posts ───────────────────────────────────────────────────────────

export async function setTeeTimeStatus(id: string, status: 'open' | 'closed'): Promise<void> {
  const { error } = await supabase.from('tee_times').update({ status }).eq('id', id);
  if (error) throw error;
}

export async function deleteTeeTime(id: string): Promise<void> {
  const { error } = await supabase.from('tee_times').delete().eq('id', id);
  if (error) throw error;
}

export type TeeTimeCourse = {
  id: string;
  name: string;
  club: string | null;
  country: string | null;
  flag: string | null;
};

export type EditableTeeTime = {
  id: string;
  course: TeeTimeCourse;
  teeDate: string;
  teeTime: string; // 'HH:MM'
  openSpots: number;
  visibility: 'friends' | 'public';
  message: string;
  /** Selected friends; empty = all friends. */
  audience: string[];
};

/** The host's own post for the edit screen; null if missing or not theirs. */
export async function fetchEditableTeeTime(id: string, userId: string): Promise<EditableTeeTime | null> {
  const [{ data: row, error }, { data: audience, error: audErr }] = await Promise.all([
    supabase
      .from('tee_times')
      .select('id, host_id, tee_date, tee_time, open_spots, visibility, message, courses(id, name, club, country, flag)')
      .eq('id', id)
      .maybeSingle(),
    supabase.from('tee_time_audience').select('user_id').eq('tee_time_id', id),
  ]);
  if (error) throw error;
  if (audErr) throw audErr;
  if (!row || row.host_id !== userId) return null;

  const course = (Array.isArray(row.courses) ? row.courses[0] : row.courses) as TeeTimeCourse | null;
  if (!course) return null;

  return {
    id: row.id as string,
    course,
    teeDate: row.tee_date as string,
    teeTime: (row.tee_time as string).slice(0, 5),
    openSpots: row.open_spots as number,
    visibility: row.visibility as 'friends' | 'public',
    message: (row.message as string | null) ?? '',
    audience: (audience ?? []).map((a) => a.user_id as string),
  };
}

/** Friends for the "Choose friends" checklist, sorted by name. */
export async function fetchFriendsForAudience(userId: string): Promise<{ id: string; name: string }[]> {
  const { data: rows, error } = await supabase
    .from('friendships')
    .select('user_id, friend_id')
    .or(`user_id.eq.${userId},friend_id.eq.${userId}`)
    .eq('status', 'accepted');
  if (error) throw error;

  const ids = [...new Set((rows ?? []).map((f) => (f.user_id === userId ? f.friend_id : f.user_id) as string))];
  if (ids.length === 0) return [];

  const { data: profiles, error: pErr } = await supabase.from('profiles').select('id, full_name').in('id', ids);
  if (pErr) throw pErr;
  return (profiles ?? [])
    .map((p) => ({ id: p.id as string, name: ((p.full_name as string | null) ?? '').trim() || 'Golfer' }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** What the post screen needs to know about the poster. */
export async function fetchPosterContext(userId: string): Promise<{ isAdult: boolean; guidelinesAccepted: boolean }> {
  const { data, error } = await supabase
    .from('profile_details')
    .select('birth_year, guidelines_accepted_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return {
    isAdult: isAdultBirthYear(data?.birth_year as number | null | undefined),
    guidelinesAccepted: !!data?.guidelines_accepted_at,
  };
}

export async function acceptGuidelines(userId: string): Promise<void> {
  const { error } = await supabase
    .from('profile_details')
    .upsert({ user_id: userId, guidelines_accepted_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) throw error;
}

export type TeeTimeInput = {
  courseId: string;
  teeDate: string;
  teeTime: string;
  openSpots: number;
  visibility: 'friends' | 'public';
  message: string | null;
  /** null = all friends. */
  audience: string[] | null;
};

/** Post + selected friends in one transaction (create_tee_time RPC), so the
 *  push fired at commit reaches only the selected friends. */
export async function createTeeTime(input: TeeTimeInput & { notifyFriends: boolean }): Promise<void> {
  const { error } = await supabase.rpc('create_tee_time', {
    p_course_id: input.courseId,
    p_tee_date: input.teeDate,
    p_tee_time: input.teeTime,
    p_open_spots: input.openSpots,
    p_visibility: input.visibility,
    p_notify_friends: input.notifyFriends,
    p_message: input.message,
    p_audience: input.audience,
  });
  if (error) throw error;
}

/** Update the row, then replace the audience. Edits never re-notify. */
export async function updateTeeTime(id: string, input: TeeTimeInput): Promise<void> {
  const { error } = await supabase
    .from('tee_times')
    .update({
      course_id: input.courseId,
      tee_date: input.teeDate,
      tee_time: input.teeTime,
      open_spots: input.openSpots,
      visibility: input.visibility,
      message: input.message,
    })
    .eq('id', id);
  if (error) throw error;

  const { error: audErr } = await supabase.rpc('set_tee_time_audience', {
    p_tee_time_id: id,
    p_audience: input.audience,
  });
  if (audErr) throw audErr;
}

export function isRateLimitError(err: unknown): boolean {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : '';
  return msg.includes('tee_time_rate_limit');
}

// ── Comments (supabase/migrations/20261216100000_tee_time_comments.sql) ──
// RLS: whoever can see the post reads and writes; author or host deletes;
// blocked / reported comments are hidden. Same queries as web's
// TeeTimeComments.

export const TEE_TIME_COMMENT_MAX = 500;

export type TeeTimeComment = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  author: { full_name: string | null; avatar_url: string | null } | null;
};

export async function fetchTeeTimeComments(teeTimeId: string): Promise<TeeTimeComment[]> {
  const { data, error } = await supabase
    .from('tee_time_comments')
    .select('id, author_id, body, created_at, author:profiles!tee_time_comments_author_id_fkey(full_name, avatar_url)')
    .eq('tee_time_id', teeTimeId)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw error;
  return (data ?? []) as unknown as TeeTimeComment[];
}

export async function postTeeTimeComment(teeTimeId: string, authorId: string, body: string): Promise<void> {
  const { error } = await supabase
    .from('tee_time_comments')
    .insert({ tee_time_id: teeTimeId, author_id: authorId, body });
  if (error) throw error;
}

export async function deleteTeeTimeComment(id: string): Promise<void> {
  const { error } = await supabase.from('tee_time_comments').delete().eq('id', id);
  if (error) throw error;
}

export function isCommentRateLimitError(err: unknown): boolean {
  const msg = err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : '';
  return msg.includes('tee_time_comment_rate_limit');
}

export function shortAgo(iso: string): string {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (min < 1) return 'now';
  if (min < 60) return `${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} h`;
  return `${Math.floor(hr / 24)} d`;
}

// ── Reports + blocks (§3e/§4f) ──────────────────────────────────────────

export type ReportTarget = 'tee_time' | 'user' | 'message' | 'tee_time_comment';
export type ReportReason = 'spam' | 'offensive' | 'harassment' | 'unsafe' | 'other';

export async function reportContent(params: {
  reporterId: string;
  targetType: ReportTarget;
  targetId: string;
  reportedUserId: string | null;
  reason: ReportReason;
  details: string | null;
}): Promise<void> {
  const { error } = await supabase.from('content_reports').insert({
    reporter_id: params.reporterId,
    target_type: params.targetType,
    target_id: params.targetId,
    reported_user_id: params.reportedUserId,
    reason: params.reason,
    details: params.details,
  });
  // 23505 = already reported this target — same outcome for the user.
  if (error && error.code !== '23505') throw error;
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from('user_blocks').insert({ blocker_id: blockerId, blocked_id: blockedId });
  // 23505 = already blocked — same outcome.
  if (error && error.code !== '23505') throw error;
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  const { error } = await supabase.from('user_blocks').delete().eq('blocker_id', blockerId).eq('blocked_id', blockedId);
  if (error) throw error;
}

/** { blockedByMe, blockedEither } between the viewer and another user. */
export async function fetchBlockState(viewerId: string, otherId: string): Promise<{ blockedByMe: boolean; blockedEither: boolean }> {
  const [{ data: own, error }, { data: either, error: rpcErr }] = await Promise.all([
    supabase.from('user_blocks').select('blocked_id').eq('blocker_id', viewerId).eq('blocked_id', otherId).maybeSingle(),
    supabase.rpc('blocked_with', { p_other: otherId }),
  ]);
  if (error) throw error;
  if (rpcErr) throw rpcErr;
  const blockedByMe = !!own;
  return { blockedByMe, blockedEither: blockedByMe || either === true };
}
