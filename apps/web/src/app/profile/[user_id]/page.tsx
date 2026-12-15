import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import ProfileButton from '@/components/ProfileButton'
import SendMessageButton from '@/components/SendMessageButton'
import UserSafetyMenu from '@/components/UserSafetyMenu'
import ProfileFriendButton from '@/components/ProfileFriendButton'
import BackButton from '@/components/BackButton'
import { computeInitials } from '@/lib/initials'
import PassportCard from '@/components/PassportCard'
import ProfileAccordions from '@/components/ProfileAccordions'
import type { CourseEntry, CountryEntry } from '@/components/ProfileAccordions'

export default async function PublicProfilePage({ params }: { params: Promise<{ user_id: string }> }) {
  const { user_id: targetId } = await params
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

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const adminSupabase = serviceKey
    ? createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        serviceKey,
        { auth: { autoRefreshToken: false, persistSession: false } }
      )
    : supabase

  const { data: { user } } = await supabase.auth.getUser()

  const [profileResult, viewerProfileResult, roundsResult, userBadgesResult, friendshipResult] = await Promise.all([
    adminSupabase
      .from('profiles')
      .select('full_name, handicap, home_club, home_country, show_course_count, avatar_url')
      .eq('id', targetId)
      .single(),

    user
      ? supabase.from('profiles').select('full_name').eq('id', user.id).single()
      : Promise.resolve({ data: null }),

    // Synthetic loop-rounds from combo fan-out are excluded; they're
    // bookkeeping rows, not standalone visits, and shouldn't appear in
    // the public profile's course list. See profile/page.tsx for the
    // same filter on the user's own profile.
    adminSupabase
      .from('rounds')
      .select('course_id, rating, played_at, played_at_precision, created_at, courses(name, club, country, flag)')
      .eq('user_id', targetId)
      .is('parent_round_id', null)
      .order('created_at', { ascending: false }),

    adminSupabase
      .from('user_badges')
      .select('earned_at, badges(emoji, name, description, tier)')
      .eq('user_id', targetId)
      .order('earned_at', { ascending: false }),

    // Friendship between viewer and profile owner (if signed in and not self)
    user && user.id !== targetId
      ? adminSupabase
          .from('friendships')
          .select('id, user_id, friend_id, status')
          .or(
            `and(user_id.eq.${user.id},friend_id.eq.${targetId}),` +
            `and(user_id.eq.${targetId},friend_id.eq.${user.id})`
          )
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  if (!profileResult.data) notFound()

  // Block state between viewer and profile owner (spec §3e). Own block rows
  // are readable under RLS; blocked_with() covers both directions.
  const isOther = !!user && user.id !== targetId
  const [ownBlockResult, blockedEitherResult] = isOther
    ? await Promise.all([
        supabase
          .from('user_blocks')
          .select('blocked_id')
          .eq('blocker_id', user!.id)
          .eq('blocked_id', targetId)
          .maybeSingle(),
        supabase.rpc('blocked_with', { p_other: targetId }),
      ])
    : [{ data: null }, { data: false }]
  const blockedByMe = !!ownBlockResult.data
  const blockedEither = blockedByMe || blockedEitherResult.data === true

  const profile = profileResult.data
  const rounds = roundsResult.data ?? []
  const courseIds = [...new Set(rounds.map(r => r.course_id as string))]
  const roundCount = courseIds.length

  const countrySet = new Set(
    rounds
      .map(r => (r.courses as unknown as { country: string } | null)?.country)
      .filter(Boolean)
  )
  const countryCount = countrySet.size

  const fullName = profile.full_name ?? 'Golfer'
  const homeCountry = (profile.home_country as string) ?? null

  // Club flag — derive from rounds data to avoid extra query
  let clubFlag: string | null = null
  if (profile.home_club) {
    const match = rounds.find(r => (r.courses as unknown as { club?: string } | null)?.club === (profile.home_club as string))
    clubFlag = match ? ((match.courses as unknown as { flag?: string } | null)?.flag ?? null) : null
  }

  // Build earned badges from DB
  const tierWeight: Record<string, number> = { legendary: 0, rare: 1, uncommon: 2, common: 3 }
  const earnedBadges = (userBadgesResult.data ?? [])
    .map(ub => {
      const b = ub.badges as unknown as { emoji: string; name: string; description: string; tier: string } | null
      if (!b) return null
      return { emoji: b.emoji, name: b.name, description: b.description, tier: b.tier, earnedAt: ub.earned_at as string }
    })
    .filter((b): b is { emoji: string; name: string; description: string; tier: string; earnedAt: string } => b !== null)
    .sort((a, b) => (tierWeight[a.tier] ?? 9) - (tierWeight[b.tier] ?? 9))

  // Build course entries for accordion (deduplicated, most recent first)
  // A course's rating is the newest *rated* round's, not the newest round's.
  const latestRating = new Map<string, number>()
  for (const r of rounds) {
    if (r.rating != null && !latestRating.has(r.course_id as string)) latestRating.set(r.course_id as string, r.rating as number)
  }
  const seenCourseIds = new Set<string>()
  const courseEntries: CourseEntry[] = []
  for (const r of rounds) {
    const cid = r.course_id as string
    if (seenCourseIds.has(cid)) continue
    seenCourseIds.add(cid)
    const c = r.courses as unknown as { name: string; club: string | null; country: string | null; flag: string | null } | null
    if (!c) continue
    courseEntries.push({
      courseId: cid,
      courseName: c.name,
      clubName: c.club,
      country: c.country,
      flag: c.flag,
      rating: latestRating.get(cid) ?? null,
      playedAt: (r.played_at ?? r.created_at) as string | null,
      playedAtPrecision: (r.played_at_precision as 'day' | 'month' | 'year' | null) ?? 'day',
    })
  }

  // Build country entries for accordion
  const countryMap = new Map<string, { flag: string | null; count: number }>()
  for (const c of courseEntries) {
    if (!c.country) continue
    const entry = countryMap.get(c.country)
    if (entry) entry.count++
    else countryMap.set(c.country, { flag: c.flag, count: 1 })
  }
  const countryEntries: CountryEntry[] = [...countryMap.entries()]
    .map(([country, { flag, count }]) => ({ country, flag, courseCount: count }))
    .sort((a, b) => b.courseCount - a.courseCount)

  const initials = computeInitials(
    (viewerProfileResult as { data: { full_name?: string } | null }).data?.full_name ?? user?.user_metadata?.full_name,
    user?.email
  )

  // Derive friendship status for the viewer vs. profile owner
  const fs = (friendshipResult as { data: { id: string; user_id: string; friend_id: string; status: string } | null }).data
  let friendStatus: 'friend' | 'pending_sent' | 'pending_received' | 'none' = 'none'
  let friendshipId: string | null = null
  if (fs && user) {
    friendshipId = fs.id
    if (fs.status === 'accepted') friendStatus = 'friend'
    else if (fs.status === 'pending') {
      friendStatus = fs.user_id === user.id ? 'pending_sent' : 'pending_received'
    }
  }

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--color-mgp-cream)',
      fontFamily: 'var(--font-mgp-body)',
    }}>

      {/* Top bar — Adventure chrome */}
      <div className="mgp-topbar" style={{
        background: 'var(--color-mgp-cover)',
        padding: '14px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            aria-hidden
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-mgp-gold)',
              lineHeight: 0,
            }}
          >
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
          <span style={{
            fontFamily: 'var(--font-mgp-display)',
            fontSize: 19, fontWeight: 500,
            color: 'var(--color-mgp-ink-inv)',
            letterSpacing: 0.5,
          }}>My Golf Passport</span>
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <BackButton fallback="/" label="← Back" />
          {user && <ProfileButton initials={initials} />}
        </div>
      </div>

      <div style={{ maxWidth: 768, margin: '0 auto', padding: '16px 14px 48px', display: 'flex', flexDirection: 'column', gap: 14 }}>

        {/* Passport card */}
        <PassportCard
          fullName={fullName}
          initials={computeInitials(fullName, undefined)}
          homeClub={(profile.home_club as string) ?? null}
          clubFlag={clubFlag}
          homeCountry={homeCountry}
          handicap={(profile.handicap as number) ?? null}
          roundCount={roundCount}
          countryCount={countryCount}
          badgeCount={earnedBadges.length}
          badgeEmojis={earnedBadges.slice(0, 5).map(b => ({ emoji: b.emoji, name: b.name, tier: b.tier }))}
          totalBadges={earnedBadges.length}
          cardAction={
            user && user.id !== targetId ? (
              <ProfileFriendButton
                targetUserId={targetId}
                initialStatus={friendStatus}
                initialFriendshipId={friendshipId}
              />
            ) : undefined
          }
        />

        {/* Send message + Report / Block (spec §3e). No message button
            while either side has blocked the other — the DB would refuse. */}
        {isOther && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            {blockedEither ? (
              <span style={{ fontSize: 14, color: 'var(--color-mgp-ink-3)' }}>
                You can&apos;t message this person.
              </span>
            ) : (
              <SendMessageButton targetUserId={targetId} />
            )}
            <UserSafetyMenu
              viewerId={user!.id}
              targetId={targetId}
              name={fullName}
              blockedByMe={blockedByMe}
              reportLabel="Report user"
              blockLabel="Block user"
              allowUnblock
            />
          </div>
        )}

        {/* Courses / Countries / Badges accordions */}
        <ProfileAccordions
          courses={courseEntries}
          countries={countryEntries}
          badges={earnedBadges}
        />
      </div>
    </div>
  )
}
