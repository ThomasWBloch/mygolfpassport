/**
 * Open tee times — shared types + formatting for the web.
 * Spec: docs/OPEN_TEE_TIMES_SPEC.md. All visibility rules live in the DB
 * (RLS + open_tee_times()); nothing here is a safety filter.
 */

/** One row from public.open_tee_times(). */
export type TeeTimeRow = {
  id: string
  host_id: string
  host_name: string | null
  host_avatar_url: string | null
  host_handicap: number | null
  host_age_bracket: string | null
  host_gender: string | null
  is_own: boolean
  is_friend: boolean
  course_id: string
  course_name: string
  club: string | null
  country: string | null
  flag: string | null
  tee_date: string // 'YYYY-MM-DD', local wall-clock date at the course
  tee_time: string // 'HH:MM:SS', local wall-clock time at the course
  open_spots: number
  visibility: 'friends' | 'public'
  notify_friends: boolean
  message: string | null
  status: 'open' | 'closed'
  distance_km: number | null
}

/**
 * "Everyone" (public) posts are built but hidden for launch: tee times start
 * friends-only. Flip to true to show the Everyone option in the post form,
 * the Friends/Everyone filter, and public posts on the club page. The DB
 * rules for public posts (18+, RLS) are already live either way.
 */
export const TEE_TIMES_PUBLIC_ENABLED = false

export const TEE_TIME_MAX_MESSAGE = 280
export const TEE_TIME_MAX_DAYS_AHEAD = 60

/** Parse 'YYYY-MM-DD' as a calendar date (UTC midnight) so formatting never
 *  shifts a day because of the viewer's time zone. */
function parseDate(d: string): Date {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day))
}

/** 'Sun 6 Dec' */
export function formatTeeDate(d: string): string {
  return parseDate(d).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
  })
}

/** Parts for the passport-style date stamp: { day: 'Sun', date: '6', month: 'Dec' } */
export function teeDateStamp(d: string): { day: string; date: string; month: string } {
  const dt = parseDate(d)
  return {
    day: dt.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
    date: String(dt.getUTCDate()),
    month: dt.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }),
  }
}

/** '12:40:00' → '12:40' */
export function formatTeeTime(t: string): string {
  return t.slice(0, 5)
}

export function spotsLabel(n: number): string {
  return n === 1 ? '1 spot open' : `${n} spots open`
}

export function firstName(fullName: string | null | undefined): string {
  const n = (fullName ?? '').trim()
  return n ? n.split(/\s+/)[0] : 'Golfer'
}

const GENDER_LABELS: Record<string, string> = { male: 'Male', female: 'Female', other: 'Other' }

/** '40s · Male' — only what public_demographics() returned (shown by choice). */
export function demographicsLabel(ageBracket: string | null, gender: string | null): string | null {
  const parts = [ageBracket, gender ? GENDER_LABELS[gender] ?? null : null].filter(Boolean)
  return parts.length ? parts.join(' · ') : null
}

/** Today as 'YYYY-MM-DD' in the viewer's local time zone. */
export function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 'YYYY-MM-DD' + n days. */
export function addDays(d: string, n: number): string {
  const dt = parseDate(d)
  dt.setUTCDate(dt.getUTCDate() + n)
  return dt.toISOString().slice(0, 10)
}

/** Birth year → 18+? Same rule as public.i_am_adult(). */
export function isAdultBirthYear(birthYear: number | null | undefined): boolean {
  return birthYear != null && new Date().getFullYear() - birthYear >= 18
}
