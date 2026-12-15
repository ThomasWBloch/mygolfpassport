import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import ProfileButton from '@/components/ProfileButton'
import BackButton from '@/components/BackButton'
import TeeTimeForm from '@/components/TeeTimeForm'
import type { TeeTimeFormCourse, TeeTimeFormFriend, TeeTimeFormInitial } from '@/components/TeeTimeForm'
import type { CountryOption, CourseRow } from '@/components/CourseBrowser'
import { computeInitials } from '@/lib/initials'
import { getComboComponentIds } from '@/lib/combo-components'
import { COUNTRY_NAMES, COUNTRY_FLAGS } from '@/lib/countries'
import { isAdultBirthYear } from '@/lib/tee-times'
import { isUuid } from '@/lib/uuid'

/**
 * Shared server shell for /tee-times/new and /tee-times/[id]/edit
 * (docs/OPEN_TEE_TIMES_SPEC.md §3c). Login is enforced by proxy.ts — these
 * routes are deliberately NOT in isPublicPage.
 */
export default async function TeeTimeFormPage({
  editId,
  courseId,
}: {
  editId?: string
  courseId?: string
}) {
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

  if (editId !== undefined && !isUuid(editId)) notFound()

  const [profileResult, detailsResult, hiddenIds, courseCountResult, courseResult, editResult, friendshipsResult, audienceResult] = await Promise.all([
    supabase.from('profiles').select('full_name, home_country, home_club').eq('id', user.id).single(),
    supabase.from('profile_details').select('birth_year, guidelines_accepted_at').eq('user_id', user.id).maybeSingle(),
    getComboComponentIds(supabase),
    supabase.from('courses').select('id', { count: 'exact', head: true }).not('is_displayed', 'is', false),
    courseId && isUuid(courseId)
      ? supabase.from('courses').select('id, name, club, country, flag').eq('id', courseId).maybeSingle()
      : Promise.resolve({ data: null }),
    editId
      ? supabase
          .from('tee_times')
          .select('id, host_id, tee_date, tee_time, open_spots, visibility, message, courses(id, name, club, country, flag)')
          .eq('id', editId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    // Friends for the "Choose friends" checklist.
    supabase
      .from('friendships')
      .select('user_id, friend_id')
      .or(`user_id.eq.${user.id},friend_id.eq.${user.id}`)
      .eq('status', 'accepted'),
    // Current selection when editing (RLS: only the host can read it).
    editId
      ? supabase.from('tee_time_audience').select('user_id').eq('tee_time_id', editId)
      : Promise.resolve({ data: [] as { user_id: string }[] }),
  ])

  const friendIds = [...new Set(
    (friendshipsResult.data ?? []).map(f => (f.user_id === user.id ? f.friend_id : f.user_id) as string)
  )]
  const { data: friendProfiles } = friendIds.length > 0
    ? await supabase.from('profiles').select('id, full_name').in('id', friendIds)
    : { data: [] as { id: string; full_name: string | null }[] }
  const friends: TeeTimeFormFriend[] = (friendProfiles ?? [])
    .map(p => ({ id: p.id as string, name: ((p.full_name as string | null) ?? '').trim() || 'Golfer' }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const initialAudience = ((audienceResult.data ?? []) as { user_id: string }[]).map(a => a.user_id)

  type EditRow = {
    id: string
    host_id: string
    tee_date: string
    tee_time: string
    open_spots: number
    visibility: 'friends' | 'public'
    message: string | null
    courses: TeeTimeFormCourse | null
  }
  const editRow = (editResult as { data: EditRow | null }).data
  let initial: TeeTimeFormInitial | null = null
  if (editId) {
    // Only the host may edit; anything else is a 404.
    if (!editRow || editRow.host_id !== user.id || !editRow.courses) notFound()
    initial = {
      id: editRow.id,
      course: editRow.courses,
      teeDate: editRow.tee_date,
      teeTime: editRow.tee_time.slice(0, 5),
      openSpots: editRow.open_spots,
      visibility: editRow.visibility,
      message: editRow.message ?? '',
      audience: initialAudience,
    }
  }

  // The home club's courses, offered first in the course picker. home_club is
  // free text matched on courses.club (case-insensitive, as the club and
  // course pages do), narrowed to the home country when one is set.
  const homeClub = ((profileResult.data?.home_club as string | null | undefined) ?? '').trim()
  const homeCountry = (profileResult.data?.home_country as string | null | undefined) ?? null
  let homeCourses: CourseRow[] = []
  if (homeClub) {
    let q = supabase
      .from('courses')
      .select('id, name, club, holes, country, state, flag')
      .ilike('club', homeClub.replace(/[\\%_]/g, m => `\\${m}`))
      .not('is_displayed', 'is', false)
      .order('name')
      .limit(8)
    if (homeCountry) q = q.eq('country', homeCountry)
    const { data } = await q
    const hidden = new Set(hiddenIds)
    homeCourses = ((data ?? []) as CourseRow[]).filter(c => !hidden.has(c.id))
  }

  const birthYear = (detailsResult.data?.birth_year as number | null | undefined) ?? null
  const guidelinesAccepted = !!detailsResult.data?.guidelines_accepted_at

  const countries: CountryOption[] = COUNTRY_NAMES.map(name => ({
    country: name,
    flag: COUNTRY_FLAGS[name] ?? null,
  }))

  const fullName =
    profileResult.data?.full_name ??
    user.user_metadata?.full_name ??
    user.email?.split('@')[0] ??
    ''
  const initials = computeInitials(fullName, user.email)

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-mgp-cream)', fontFamily: 'var(--font-mgp-body)' }}>
      <div className="mgp-topbar" style={{
        background: 'var(--color-mgp-cover)',
        padding: '14px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span aria-hidden style={{ display: 'inline-flex', color: 'var(--color-mgp-gold)', lineHeight: 0 }}>
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <path
                d="M3 10 L11 3 L19 10 L19 18 L13.5 18 L13.5 12.5 L8.5 12.5 L8.5 18 L3 18 Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 19, fontWeight: 500, color: 'var(--color-mgp-ink-inv)', letterSpacing: 0.5 }}>
            My Golf Passport
          </span>
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <BackButton fallback="/social?tab=teetimes" label="← Tee times" />
          <ProfileButton initials={initials} />
        </div>
      </div>

      <div style={{ maxWidth: 560, margin: '0 auto', padding: '24px 16px 64px' }}>
        <TeeTimeForm
          userId={user.id}
          isAdult={isAdultBirthYear(birthYear)}
          guidelinesAccepted={guidelinesAccepted}
          initial={initial}
          friends={friends}
          prefilledCourse={(courseResult as { data: TeeTimeFormCourse | null }).data}
          countries={countries}
          hiddenIds={hiddenIds}
          userHomeCountry={(profileResult.data?.home_country as string | undefined) ?? null}
          courseCount={(courseCountResult as { count: number | null }).count ?? 0}
          homeCourses={homeCourses}
        />
      </div>
    </div>
  )
}
