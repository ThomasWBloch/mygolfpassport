import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import ProfileButton from '@/components/ProfileButton'
import BackButton from '@/components/BackButton'
import { computeInitials } from '@/lib/initials'
import GolfersListAccordion from '@/components/GolfersListAccordion'
import type { GolferEntry } from '@/components/GolfersListAccordion'
import CourseHero from '@/components/CourseHero'
import CourseStickyLogCta from '@/components/CourseStickyLogCta'
import RatingBadge from '@/components/RatingBadge'
import ReportIncorrectInfoLink from '@/components/ReportIncorrectInfoLink'
import UserAvatar from '@/components/UserAvatar'
import { fetchRoundsForCourseCounts } from '@/lib/counts'
import { formatPlayedDate, type PlayedPrecision } from '@/lib/played-date'

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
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

  // ── All independent queries in one batch ──────────────────────────────────
  const [
    courseResult, ratingsResult, userRoundResult, profileResult,
    top100Result,
    courseRoundsResult, friendshipsResult,
  ] = await Promise.all([
    supabase
      .from('courses')
      .select('id, name, club, country, state, flag, is_major, holes, par, website, phone, address, founded_year')
      .eq('id', id)
      .single(),

    supabase
      .from('rounds')
      .select('rating')
      .eq('course_id', id)
      .not('rating', 'is', null),

    // Pull every round the user has on this course (including synthetic
    // loop-rounds from combo fan-out). We separate the two kinds in JS
    // below because each drives a different signal on the page:
    //   * "Stamped in your passport" + first/last played date → any round
    //     (a loop walked only via a combo still counts as a visit there)
    //   * Your rating / your note / "Round #N" count → primary rounds only
    //     (synthetic carry NULL rating/note and were never directly logged)
    supabase
      .from('rounds')
      .select('rating, note, played_at, played_at_precision, created_at, parent_round_id')
      .eq('user_id', user!.id)
      .eq('course_id', id)
      .order('created_at', { ascending: false }),

    supabase.from('profiles').select('full_name').eq('id', user!.id).single(),

    supabase
      .from('top100_rankings')
      .select('rank, list_name, year')
      .eq('course_id', id)
      .order('year', { ascending: false })
      .limit(1),

    supabase
      .from('rounds')
      .select('user_id, rating, note, played_at, played_at_precision')
      .eq('course_id', id)
      // Synthetic loop-rounds from combo fan-out aren't standalone visits
      // to this course — they exist only to mark the loop as played. Hide
      // them from the "Friends/Others who've played" social sections so
      // the same user doesn't appear twice (once for the combo, once for
      // each constituent loop) with an empty review row.
      .is('parent_round_id', null)
      .order('played_at', { ascending: false }),

    adminSupabase
      .from('friendships')
      .select('user_id, friend_id')
      .or(`user_id.eq.${user!.id},friend_id.eq.${user!.id}`)
      .eq('status', 'accepted'),
  ])

  if (!courseResult.data) notFound()
  const course = courseResult.data

  // ── Home-club-based "Members" source ─────────────────────────────────────
  // Replaces the old course_affiliations join. Anyone with home_club matching
  // this club and show_in_search opted-in is surfaced — privacy-respecting and
  // doesn't depend on the user having played here.
  const clubMembersResult = course.club
    ? await adminSupabase
        .from('profiles')
        .select('id, full_name, handicap')
        .ilike('home_club', course.club)
        .eq('show_in_search', true)
    : { data: [] as { id: string; full_name: string | null; handicap: number | null }[] }

  // ── Fetch profiles + rounds for all social sections in one admin call ────
  // Deduped to one row per user_id (latest visit kept, since the query above
  // is ordered played_at desc) — otherwise a user who logged this course
  // multiple times showed up as multiple distinct people in
  // "Friends/Others who've played" (focus-group finding, 2026-06).
  const allRoundRows   = courseRoundsResult.data ?? []
  const seenRoundUsers = new Set<string>()
  const roundRows      = allRoundRows.filter(r => {
    const uid = r.user_id as string
    if (seenRoundUsers.has(uid)) return false
    seenRoundUsers.add(uid)
    return true
  })
  const roundUserIds   = roundRows.map(r => r.user_id as string)
  const clubMemberRows = clubMembersResult.data ?? []
  const clubMemberIds  = clubMemberRows.map(p => p.id as string)
  const allUserIds     = [...new Set([...roundUserIds, ...clubMemberIds])]

  const [profileRowsResult, userAllRoundsResult] = await Promise.all([
    allUserIds.length > 0
      ? adminSupabase.from('profiles').select('id, full_name, handicap, avatar_url').in('id', allUserIds)
      : Promise.resolve({ data: [] }),
    allUserIds.length > 0
      ? fetchRoundsForCourseCounts(adminSupabase, allUserIds)
      : Promise.resolve({ data: [] }),
  ])

  const profileRows = profileRowsResult.data
  const profileMap = new Map(
    (profileRows ?? []).map(p => [
      p.id,
      {
        fullName: (p.full_name as string | null) ?? 'Anonym',
        handicap: p.handicap as number | null,
        avatarUrl: (p.avatar_url as string | null) ?? null,
      },
    ])
  )

  // Per-user stats
  const userAllRounds = userAllRoundsResult.data ?? []
  const allPlayedCourseIds = [...new Set(userAllRounds.map(r => r.course_id as string))]
  const { data: top100Social } = allPlayedCourseIds.length > 0
    ? await adminSupabase.from('top100_rankings').select('course_id').in('course_id', allPlayedCourseIds)
    : { data: [] }
  const top100SocialSet = new Set((top100Social ?? []).map(r => r.course_id as string))

  function computeUserStats(uid: string) {
    const rounds = userAllRounds.filter(r => r.user_id === uid)
    const cIds = [...new Set(rounds.map(r => r.course_id as string))]
    const courseCount = cIds.length
    const countryCount = new Set(rounds.map(r => (r.courses as unknown as { country: string } | null)?.country).filter(Boolean)).size
    const hasPlayedMajor = rounds.some(r => (r.courses as unknown as { is_major: boolean } | null)?.is_major)
    const hasTop100 = cIds.some(cid => top100SocialSet.has(cid))
    let badgeCount = 0
    if (courseCount >= 1)   badgeCount++
    if (countryCount >= 2)  badgeCount++
    if (courseCount >= 10)  badgeCount++
    if (countryCount >= 5)  badgeCount++
    if (courseCount >= 50)  badgeCount++
    if (courseCount >= 100) badgeCount++
    if (hasPlayedMajor)     badgeCount++
    if (hasTop100)          badgeCount++
    return { courseCount, countryCount, badgeCount }
  }

  // ── Derived values ────────────────────────────────────────────────────────
  const rawRatings  = (ratingsResult.data ?? []).map(r => r.rating as number)
  const avgRatingFloat = rawRatings.length > 0
    ? rawRatings.reduce((a, b) => a + b, 0) / rawRatings.length
    : null
  const avgRatingRounded = avgRatingFloat != null ? Math.round(avgRatingFloat) : null

  // anyRounds: every round the viewer has on this course (incl. synthetic
  // loop-rounds from combo fan-out). Drives the "Stamped" boolean +
  // first/last-played dates so a loop walked only via combo still shows
  // a green check + the combo's date on the loop's own page.
  // primaryRounds: only directly-logged rounds. Drives rating, note, and
  // round count — synthetic rounds were never explicitly logged by the
  // user, so they don't show up as rated visits.
  const userAnyRounds     = userRoundResult.data ?? []
  const userPrimaryRounds = userAnyRounds.filter(r => r.parent_round_id == null)
  const hasAnyRound       = userAnyRounds.length > 0
  const userRound         = userPrimaryRounds[0] ?? null
  // Newest *rated* round — a later round logged without a rating mustn't hide it.
  const userRating        = (userPrimaryRounds.find(r => r.rating != null)?.rating as number | undefined) ?? null
  const roundCount        = userPrimaryRounds.length
  const latestAnyRound    = userAnyRounds[0] ?? null
  const earliestAnyRound  = userAnyRounds[userAnyRounds.length - 1] ?? null
  const latestPlayedAt    = latestAnyRound
    ? (latestAnyRound.played_at ?? latestAnyRound.created_at) as string | null
    : null
  const latestPlayedAtPrecision: PlayedPrecision | null = latestAnyRound
    ? ((latestAnyRound.played_at_precision as PlayedPrecision | null) ?? 'day')
    : null
  const earliestPlayedAt  = earliestAnyRound
    ? (earliestAnyRound.played_at ?? earliestAnyRound.created_at) as string | null
    : null
  const earliestPlayedAtPrecision: PlayedPrecision | null = earliestAnyRound
    ? ((earliestAnyRound.played_at_precision as PlayedPrecision | null) ?? 'day')
    : null
  const top100       = (top100Result.data ?? [])[0] ?? null

  const initials = computeInitials(
    profileResult.data?.full_name ?? user?.user_metadata?.full_name,
    user?.email
  )

  const friendIds = new Set(
    (friendshipsResult.data ?? []).map(f =>
      f.user_id === user!.id ? f.friend_id : f.user_id
    )
  )

  // "Members of {club}" — home_club-based, excluding current user
  const clubMembers: GolferEntry[] = clubMemberIds
    .filter(uid => uid !== user!.id)
    .map(uid => {
      const p = profileMap.get(uid) ?? { fullName: 'Anonym', handicap: null }
      return { userId: uid, ...p, ...computeUserStats(uid) }
    })

  // "Friends who've played" — note intentionally dropped; the Reviews block
  // below renders rating + note content so it doesn't appear twice.
  const friendRounds: GolferEntry[] = roundRows
    .filter(r => friendIds.has(r.user_id as string))
    .map(r => {
      const uid = r.user_id as string
      return {
        userId:   uid,
        fullName: profileMap.get(uid)?.fullName ?? 'Friend',
        handicap: profileMap.get(uid)?.handicap ?? null,
        ...computeUserStats(uid),
      }
    })

  // "Others who've played" — everyone except current user AND friends.
  // Friends already get their own section above; without this exclusion they
  // showed up in both places. Notes are intentionally NOT carried into this
  // entry — the dedicated Reviews block below handles rating + note content
  // so the same comment doesn't appear twice on the page.
  const reviews: GolferEntry[] = roundRows
    .filter(r => (r.user_id as string) !== user!.id && !friendIds.has(r.user_id as string))
    .map(r => {
      const uid = r.user_id as string
      return {
        userId:   uid,
        fullName: profileMap.get(uid)?.fullName ?? 'Anonym',
        handicap: profileMap.get(uid)?.handicap ?? null,
        ...computeUserStats(uid),
      }
    })

  // ── Reviews block data ──────────────────────────────────────────────────
  // Everyone who left a rating OR a note, sorted newest-first. Viewer's own
  // round is excluded — it's already surfaced in the headline rating block
  // above, no need to repeat under Reviews. Rendered below as FeedCard-style
  // cards (avatar + name + rating + played date + italic note).
  type CourseReview = {
    userId: string
    fullName: string
    avatarUrl: string | null
    rating: number | null
    note: string | null
    playedAt: string | null
    playedAtPrecision: PlayedPrecision | null
  }
  const courseReviews: CourseReview[] = roundRows
    .filter(r => {
      if ((r.user_id as string) === user!.id) return false
      return r.rating != null || (r.note as string | null) != null
    })
    .map(r => {
      const uid = r.user_id as string
      const p = profileMap.get(uid)
      return {
        userId: uid,
        fullName: p?.fullName ?? 'Anonym',
        avatarUrl: p?.avatarUrl ?? null,
        rating: r.rating as number | null,
        note: r.note as string | null,
        playedAt: r.played_at as string | null,
        playedAtPrecision: r.played_at_precision as PlayedPrecision | null,
      }
    })
    .sort((a, b) => {
      const ad = a.playedAt ? +new Date(a.playedAt) : 0
      const bd = b.playedAt ? +new Date(b.playedAt) : 0
      return bd - ad
    })

  const font = { fontFamily: 'var(--font-mgp-body)' }

  function formatDate(iso: string | null, precision: PlayedPrecision | null): string {
    return formatPlayedDate(iso, precision, 'long') ?? ''
  }

  // Compact, all-caps form used inside Special Elite stamp lines, e.g.
  // "12 MAY 2026" — pairs visually with the eyebrow + count copy.
  function formatDateShort(iso: string | null, precision: PlayedPrecision | null): string {
    return formatPlayedDate(iso, precision, 'stampShort') ?? ''
  }

  function stripProtocol(url: string): string {
    return url.replace(/^https?:\/\//, '').replace(/\/$/, '')
  }

  const mapsUrl = course.address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(course.address)}`
    : null

  const hasClubInfo = !!(course.address || course.website || course.phone || course.founded_year)

  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-mgp-cream)', ...font }}>

      {/* Top bar — Adventure tokens */}
      <div className="mgp-topbar" style={{
        background: 'var(--color-mgp-cover)',
        padding: '14px 16px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{
            width: 24, height: 24, borderRadius: '50%',
            border: '1.5px solid var(--color-mgp-gold)',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            color: 'var(--color-mgp-gold)',
            fontFamily: 'var(--font-mgp-display)', fontSize: 15,
          }}>M</span>
          <span style={{
            fontFamily: 'var(--font-mgp-display)',
            fontSize: 18, fontWeight: 500,
            color: 'var(--color-mgp-ink-inv)', letterSpacing: 0.5,
          }}>My Golf Passport</span>
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <BackButton fallback="/courses" label="← Back" />
          <ProfileButton initials={initials} />
        </div>
      </div>

      {/* 1. Hero — illustrative passport-style header */}
      <CourseHero
        courseId={id}
        courseName={course.name}
        club={course.club ?? null}
        country={course.country ?? null}
        state={(course as { state?: string | null }).state ?? null}
        flag={course.flag ?? null}
        holes={course.holes ?? null}
        par={course.par ?? null}
        foundedYear={course.founded_year ?? null}
        isMajor={!!course.is_major}
        top100Rank={top100?.rank ?? null}
        top100ListName={top100?.list_name ?? null}
        playedAt={latestPlayedAt}
      />

      <div style={{ maxWidth: 768, margin: '0 auto', padding: '16px 14px 48px', display: 'flex', flexDirection: 'column', gap: 14 }}>

        {/* 2. Rating */}
        <div style={{
          background: 'var(--color-mgp-paper)',
          borderRadius: 8,
          border: '0.5px solid var(--color-mgp-border)',
          padding: '16px 18px',
        }}>
          {rawRatings.length > 0 ? (
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
              <span style={{
                fontFamily: 'var(--font-mgp-display)',
                fontSize: 40, fontWeight: 500,
                color: 'var(--color-mgp-gold-dark)',
                lineHeight: 1,
              }}>
                {avgRatingFloat!.toFixed(1)}
              </span>
              <span style={{
                fontSize: 28,
                color: 'var(--color-mgp-gold)',
                lineHeight: 1,
              }}>★</span>
              <span style={{
                fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                color: 'var(--color-mgp-ink-3)',
                marginLeft: 6,
              }}>
                {rawRatings.length} {rawRatings.length === 1 ? 'REVIEW' : 'REVIEWS'}
              </span>
            </div>
          ) : (
            <div style={{
              fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
              color: 'var(--color-mgp-ink-3)',
            }}>NO REVIEWS YET</div>
          )}

          {userRound && (
            <>
              <div style={{ marginTop: 12, display: 'flex', alignItems: 'baseline', gap: 8 }}>
                {userRating != null && userRating > 0 ? (
                  <>
                    <span style={{
                      fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                      color: 'var(--color-mgp-ink-2)', textTransform: 'uppercase',
                    }}>Your rating</span>
                    <RatingBadge value={userRating} />
                  </>
                ) : (
                  <span style={{
                    fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                    color: 'var(--color-mgp-ink-3)',
                  }}>NO RATING YET</span>
                )}
              </div>
              {userRound.note && (
                <div style={{
                  marginTop: 8,
                  fontFamily: 'var(--font-mgp-display)',
                  fontSize: 15, fontStyle: 'italic',
                  color: 'var(--color-mgp-ink-2)', lineHeight: 1.5,
                }}>
                  &ldquo;{userRound.note}&rdquo;
                </div>
              )}
            </>
          )}

          {rawRatings.length > 0 && (
            <div style={{
              marginTop: 12,
              borderTop: '0.5px solid var(--color-mgp-border-faint)',
              paddingTop: 10,
            }}>
              <a
                href="#reviews"
                style={{
                  fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                  color: 'var(--color-mgp-cover)', textDecoration: 'none',
                }}
              >
                SEE ALL REVIEWS ›
              </a>
            </div>
          )}
        </div>

        {/* 3. Visit block — always carries a primary LOG CTA. id="visit-block"
             is used by CourseStickyLogCta below to hide the floating sticky
             when this in-page CTA is on screen.
             "Stamped" status fires on ANY round (incl. synthetic from combo
             fan-out) so loops walked only via a combo log still surface as
             visited on the loop's own page. The displayed date uses the
             latest round of any kind for the same reason. */}
        {hasAnyRound ? (
          <div
            id="visit-block"
            style={{
              background: 'var(--color-mgp-paper)',
              border: '0.5px solid var(--color-mgp-border)',
              borderLeft: '3px solid var(--color-mgp-success)',
              borderRadius: 4,
              padding: '14px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
              <span style={{ fontSize: 16, flexShrink: 0, color: 'var(--color-mgp-success)', lineHeight: 1.4 }}>✓</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{
                  fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                  color: 'var(--color-mgp-ink)', textTransform: 'uppercase',
                }}>Stamped in your passport</div>
                {latestPlayedAt && (
                  <div style={{
                    fontSize: 13, color: 'var(--color-mgp-ink-2)', marginTop: 2,
                  }}>
                    {formatDate(latestPlayedAt, latestPlayedAtPrecision)}
                  </div>
                )}
                {roundCount > 1 && (
                  <div style={{
                    fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
                    color: 'var(--color-mgp-ink-3)',
                    textTransform: 'uppercase',
                    marginTop: 6,
                  }}>
                    {roundCount} rounds
                    {earliestPlayedAt && <> · Since {formatDateShort(earliestPlayedAt, earliestPlayedAtPrecision)}</>}
                  </div>
                )}
              </div>
            </div>
            <Link
              href={`/log?course=${id}`}
              style={{
                display: 'block', textAlign: 'center', textDecoration: 'none',
                background: 'var(--color-mgp-gold)',
                color: 'var(--color-mgp-cover)',
                border: '0.5px solid var(--color-mgp-gold-dark)',
                borderRadius: 4,
                padding: '12px 16px',
                fontFamily: 'var(--font-mgp-stamp)',
                fontSize: 11, fontWeight: 700, letterSpacing: 1.5,
                textTransform: 'uppercase',
                marginTop: 12,
              }}
            >
              + Log new round
            </Link>
          </div>
        ) : (
          <div
            id="visit-block"
            style={{
              background: 'var(--color-mgp-paper)',
              border: '0.5px solid var(--color-mgp-border)',
              borderRadius: 4,
              padding: '14px 16px',
              display: 'flex', flexDirection: 'column', gap: 12,
            }}
          >
            <div style={{
              fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, letterSpacing: 1.5,
              color: 'var(--color-mgp-ink-3)', textTransform: 'uppercase',
            }}>○ Not yet stamped</div>
            <Link
              href={`/log?course=${id}`}
              style={{
                display: 'block', textAlign: 'center', textDecoration: 'none',
                background: 'var(--color-mgp-gold)',
                color: 'var(--color-mgp-cover)',
                border: '0.5px solid var(--color-mgp-gold-dark)',
                borderRadius: 4,
                padding: '12px 16px',
                fontFamily: 'var(--font-mgp-stamp)',
                fontSize: 11, fontWeight: 700, letterSpacing: 1.5,
                textTransform: 'uppercase',
              }}
            >
              + Log round
            </Link>
          </div>
        )}

        {/* 4. Reviews — everyone who rated or commented. FeedCard-shaped
             cards: avatar + name + rating + played-date + italic note. The
             headline-card SEE ALL REVIEWS link anchors here. Hidden when
             nobody has reviewed yet. */}
        {courseReviews.length > 0 && (
          <section id="reviews">
            <div style={{
              fontFamily: 'var(--font-mgp-stamp)',
              fontWeight: 600,
              fontSize: 11,
              letterSpacing: 2,
              textTransform: 'uppercase',
              color: 'var(--color-mgp-ink-3)',
              marginBottom: 10,
            }}>
              Reviews · {courseReviews.length}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {courseReviews.map((r, i) => {
                const playedYear = r.playedAt ? new Date(r.playedAt).getFullYear() : null
                const playedLabel = formatPlayedDate(r.playedAt, r.playedAtPrecision, 'stampShort')
                return (
                  <article
                    key={`${r.userId}-${i}`}
                    style={{
                      background: 'var(--color-mgp-paper)',
                      border: '0.5px solid var(--color-mgp-border)',
                      borderRadius: 8,
                      padding: 14,
                      display: 'flex',
                      gap: 12,
                      alignItems: 'flex-start',
                    }}
                  >
                    <Link href={`/profile/${r.userId}`} style={{ flexShrink: 0, textDecoration: 'none' }}>
                      <UserAvatar name={r.fullName} avatarUrl={r.avatarUrl} size={36} />
                    </Link>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                        <Link
                          href={`/profile/${r.userId}`}
                          style={{
                            fontFamily: 'var(--font-mgp-display)',
                            fontSize: 17, fontWeight: 500,
                            color: 'var(--color-mgp-ink)',
                            textDecoration: 'none',
                            letterSpacing: -0.2,
                            minWidth: 0,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {r.fullName}
                        </Link>
                        {r.rating != null && (
                          <span style={{ flexShrink: 0 }}>
                            <RatingBadge value={r.rating} />
                          </span>
                        )}
                      </div>
                      {r.note && (
                        <div style={{
                          marginTop: 6,
                          fontFamily: 'var(--font-mgp-display)',
                          fontSize: 15, fontStyle: 'italic',
                          color: 'var(--color-mgp-ink-2)',
                          lineHeight: 1.4,
                        }}>
                          &ldquo;{r.note}&rdquo;
                        </div>
                      )}
                      {playedLabel && (
                        <div style={{
                          marginTop: 8,
                          fontFamily: 'var(--font-mgp-stamp)',
                          fontWeight: 600,
                          fontSize: 10,
                          letterSpacing: 1.5,
                          textTransform: 'uppercase',
                          color: 'var(--color-mgp-ink-3)',
                        }}>
                          Played {playedLabel}
                          {playedYear && playedYear !== new Date().getFullYear() ? '' : ''}
                        </div>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        {/* 5. Club members — home_club-based */}
        <GolfersListAccordion
          title={course.club ? `Members of ${course.club}` : 'Club members'}
          golfers={clubMembers}
          accentColor="var(--color-mgp-gold)"
          accentText="var(--color-mgp-cover-ink)"
          borderColor="var(--color-mgp-border)"
        />

        {/* 6. Friends who've played */}
        <GolfersListAccordion
          title="Friends who've played this course"
          golfers={friendRounds}
        />

        {/* 7. Others who've played — paginates with See all after 5.
             id="reviews" was previously here but moved up to the new
             Reviews block so the headline-card SEE ALL REVIEWS link scrolls
             to ratings + notes content, not to a name-list. */}
        <GolfersListAccordion
          title="Others who've played this course"
          golfers={reviews}
          pageSize={5}
        />

        {/* 8. Klubinfo — collapsed by default. The report-link sits below
             the card so it's visible even when there's no club info on
             record (and the data we'd want corrected might be the
             missing data itself). */}
        {hasClubInfo && (
          <div style={{
            background: 'var(--color-mgp-paper)',
            borderRadius: 8,
            border: '0.5px solid var(--color-mgp-border)',
            overflow: 'hidden',
          }}>
            <div style={{ padding: '14px 16px' }}>
              <span style={{
                fontFamily: 'var(--font-mgp-display)',
                fontSize: 16, fontWeight: 500,
                color: 'var(--color-mgp-ink)',
                letterSpacing: -0.2,
              }}>Club info</span>
            </div>
            <div style={{ borderTop: '0.5px solid var(--color-mgp-border-faint)' }}>
              {course.address && (
                <ClubInfoRow
                  label="Address"
                  value={course.address}
                  link={mapsUrl ? { href: mapsUrl, label: 'View on Google Maps', external: true } : null}
                />
              )}
              {course.website && (
                <ClubInfoRow
                  label="Website"
                  link={{ href: course.website, label: stripProtocol(course.website), external: true }}
                />
              )}
              {course.phone && (
                <ClubInfoRow
                  label="Phone"
                  link={{ href: `tel:${course.phone}`, label: course.phone, external: false }}
                />
              )}
              {course.founded_year && (
                <ClubInfoRow label="Founded" value={String(course.founded_year)} />
              )}
              {(course.holes || course.par) && (
                <ClubInfoRow
                  label="Holes / Par"
                  value={[course.holes && `${course.holes} holes`, course.par && `Par ${course.par}`].filter(Boolean).join(' · ')}
                  isLast
                />
              )}
            </div>
          </div>
        )}

        <ReportIncorrectInfoLink courseId={id} signedIn={!!user} />

      </div>

      {/* Floating Log CTA — only visible when the in-page #visit-block is
          off-screen, so the user always has a one-tap path to /log no matter
          how far down the course page they've scrolled. */}
      <CourseStickyLogCta courseId={id} played={hasAnyRound} />
    </div>
  )
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function ClubInfoRow({
  label,
  value,
  link,
  isLast,
}: {
  label: string
  value?: string
  link?: { href: string; label: string; external: boolean } | null
  isLast?: boolean
}) {
  const linkProps = link?.external
    ? { target: '_blank', rel: 'noopener noreferrer' as const }
    : {}
  return (
    <div style={{
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      padding: '13px 16px',
      borderBottom: isLast ? 'none' : '0.5px solid var(--color-mgp-border-faint)',
      gap: 12,
    }}>
      <div style={{
        fontFamily: 'var(--font-mgp-stamp)',
        fontWeight: 600,
        fontSize: 11,
        letterSpacing: 1.5,
        color: 'var(--color-mgp-ink-3)',
        textTransform: 'uppercase',
        flexShrink: 0,
        paddingTop: 1,
      }}>
        {label}
      </div>
      <div style={{ textAlign: 'right', flex: 1 }}>
        {value && (
          <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-mgp-ink)' }}>
            {value}
          </div>
        )}
        {link && (
          <a
            href={link.href}
            {...linkProps}
            style={{
              fontFamily: value ? 'var(--font-mgp-stamp)' : 'var(--font-mgp-body)',
              fontSize: value ? 10 : 13,
              fontWeight: value ? 400 : 500,
              letterSpacing: value ? 1.5 : 0,
              color: 'var(--color-mgp-cover)',
              textDecoration: 'none',
              display: 'inline-block',
              marginTop: value ? 3 : 0,
            }}
          >
            {link.label}
            {link.external && (
              <span
                aria-hidden
                style={{
                  marginLeft: 5,
                  fontSize: '0.85em',
                  color: 'var(--color-mgp-ink-3)',
                  letterSpacing: 0,
                }}
              >
                ↗
              </span>
            )}
          </a>
        )}
      </div>
    </div>
  )
}
