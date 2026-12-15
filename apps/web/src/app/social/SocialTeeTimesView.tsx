import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import TeeTimesClient from '@/components/TeeTimesClient'
import { isAdultBirthYear } from '@/lib/tee-times'

/**
 * SocialTeeTimesView — the "Tee times" subtab on /social
 * (docs/OPEN_TEE_TIMES_SPEC.md §3b, list only — no map in v1).
 *
 * Server side only works out what the client needs to start: whether the
 * viewer can see "Everyone" posts, and the location fallback (the course of
 * their most recently played round) for when browser geolocation isn't
 * available. The list itself is fetched client-side via open_tee_times()
 * because it depends on the browser's location.
 */
export default async function SocialTeeTimesView() {
  const cookieStore = await cookies()

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return cookieStore.getAll() },
        setAll() {},
      },
    }
  )

  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/welcome')

  const [detailsResult, roundsResult] = await Promise.all([
    supabase
      .from('profile_details')
      .select('birth_year')
      .eq('user_id', user.id)
      .maybeSingle(),
    // Most recent rounds with their course coordinates — the first one
    // with coordinates is the location fallback.
    supabase
      .from('rounds')
      .select('played_at, created_at, courses(name, club, latitude, longitude)')
      .eq('user_id', user.id)
      .order('played_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .limit(10),
  ])

  const birthYear = (detailsResult.data?.birth_year as number | null | undefined) ?? null

  type RoundRow = {
    courses: { name: string; club: string | null; latitude: number | null; longitude: number | null } | null
  }
  const lastCourse = ((roundsResult.data ?? []) as unknown as RoundRow[])
    .map(r => r.courses)
    .find(c => c && c.latitude != null && c.longitude != null)

  const fallback = lastCourse
    ? { lat: lastCourse.latitude as number, lng: lastCourse.longitude as number, label: lastCourse.club ?? lastCourse.name }
    : null

  return (
    <div className="mgp-social-col mgp-social-wide" style={{ maxWidth: 768, margin: '0 auto', padding: '20px 16px 48px' }}>
      <TeeTimesClient
        userId={user.id}
        isAdult={isAdultBirthYear(birthYear)}
        hasBirthYear={birthYear != null}
        fallback={fallback}
      />
    </div>
  )
}
