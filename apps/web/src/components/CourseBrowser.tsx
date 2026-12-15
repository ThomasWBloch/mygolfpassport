'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import Link from 'next/link'
import { createBrowserClient } from '@supabase/ssr'
import { normalizeSearch } from '@/lib/search'
import { buildClubHref } from '@/lib/links'
import { slugifyClub } from '@/lib/slugs'
import { isGenericCourseName, usStateSuffix } from '@/lib/course-display'

export interface CourseRow {
  id: string
  name: string
  club: string | null
  holes: number | null
  country: string | null
  state: string | null
  flag: string | null
}

export interface CountryOption {
  country: string
  flag: string | null
}

interface Props {
  countries: CountryOption[]
  playedIds: string[]
  hiddenIds?: string[]
  mode?: 'browse' | 'log'
  onSelectCourse?: (course: CourseRow) => void
  // When set, clubs whose country matches are sorted to the top of results.
  // Other clubs keep their alphabetical order. Ignored if a country filter
  // is active (everything is already one country).
  userHomeCountry?: string | null
  // Total displayable course count, used in the empty-state copy. Server-
  // rendered live so it doesn't go stale.
  courseCount?: number
  // Atlas drill-in scope. If set, restricts both the dropdown options and
  // every Supabase query to this subset of countries.
  // - Multi-country (continent state): dropdown shows only these; the
  //   default `All countries` option queries `.in('country', restricted)`.
  // - Single country (country state): dropdown is replaced with a static
  //   `In {country}` chip and the search is permanently scoped to it.
  restrictedCountries?: string[]
  // When true, the "Find a course" illustration card is suppressed in
  // the empty state — only the dropdown + search input render. Used on
  // the Atlas country Map view so the Leaflet below the search row
  // isn't pushed off the fold by the (~240px) illustration. The search
  // itself still works.
  hideEmptyState?: boolean
  // Log mode only: label of the per-course select chip (default "Log"), and
  // whether "Courses near you" may include courses the user has played
  // (default false — /log is about new stamps; tee-time posting isn't).
  selectLabel?: string
  nearbyIncludePlayed?: boolean
  // Log mode only: the user's home-club courses, listed first ("Your home
  // club") above "Courses near you". Used by Post a tee time.
  homeCourses?: CourseRow[]
  // Log mode only: drop the "Find a course" illustration card from the
  // empty state, so the home club and nearby lists are what shows first.
  hideIllustration?: boolean
}

// Subdivision flag emojis (England, Scotland, Wales) render as black squares
// on Windows because the OS doesn't support them. Use text codes as fallback.
const SUBDIVISION_FLAG_FALLBACK: Record<string, string> = {
  England: 'ENG',
  Scotland: 'SCO',
  Wales: 'WAL',
}

function displayFlag(flag: string | null, country: string | null): string {
  if (country && country in SUBDIVISION_FLAG_FALLBACK) {
    return SUBDIVISION_FLAG_FALLBACK[country]
  }
  return flag ?? '🌍'
}

export default function CourseBrowser({ countries, playedIds, hiddenIds = [], mode = 'browse', onSelectCourse, userHomeCountry = null, courseCount = 0, restrictedCountries, hideEmptyState = false, selectLabel = 'Log', nearbyIncludePlayed = false, homeCourses = [], hideIllustration = false }: Props) {
  const isLog = mode === 'log'
  const supabase = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  )

  // Atlas-scope helpers — derive once so the dropdown, the initial filter
  // state, and the Supabase query all stay in lockstep.
  const restrictionList = useMemo(
    () => (restrictedCountries && restrictedCountries.length > 0 ? restrictedCountries : null),
    [restrictedCountries]
  )
  const isSingleCountryLocked = restrictionList?.length === 1
  const lockedCountry = isSingleCountryLocked ? restrictionList![0] : null
  const visibleCountries = useMemo(() => {
    if (!restrictionList) return countries
    const allow = new Set(restrictionList)
    return countries.filter((c) => allow.has(c.country))
  }, [countries, restrictionList])

  const [selectedCountry, setSelectedCountry] = useState<string>(lockedCountry ?? '')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<CourseRow[]>([])
  // All grouped clubs from the latest search, before display-limit slicing.
  // Group key encodes (slug(club_normalized), country) so cross-country
  // namesakes (e.g. "Muirfield Golf Club" in SCO and AU) are kept apart.
  // NOTE: same-country namesakes (Eagle Ridge GC across 6 US states) still
  // bundle into ONE card here — that limitation is intentional until the
  // clubs-table migration lands. A previous attempt at appending state
  // suffixes was reverted because the first-row state isn't deterministic
  // across queries and ended up labelling the bundle with whatever state
  // arrived first from Supabase. See project_clubs_table_deferred memory.
  const [allGroupedResults, setAllGroupedResults] = useState<[string, CourseRow[]][]>([])
  // How many clubs to render right now. Bumps in CLUBS_PAGE_SIZE chunks via
  // the Load-more button; resets to CLUBS_PAGE_SIZE on every new search.
  const CLUBS_PAGE_SIZE = 50
  const [displayLimit, setDisplayLimit] = useState(CLUBS_PAGE_SIZE)
  const [searching, setSearching] = useState(false)
  const [hasSearched, setHasSearched] = useState(false)

  // Geolocation-based "Courses near you" — only attempted in log mode when
  // the empty-state is shown. `null` means the lookup is still pending (or
  // not yet attempted); `[]` means we tried but got nothing back (denied,
  // no nearby unplayed courses, or no geolocation API). The "Looking around
  // you…" copy is derived from `isLog && nearbyCourses === null`.
  type NearbyCourse = { id: string; name: string; club: string | null; country: string | null; flag: string | null; distanceKm: number }
  const [nearbyCourses, setNearbyCourses] = useState<NearbyCourse[] | null>(null)
  // Set true only when the /api/courses/nearby fetch itself fails (network or
  // non-2xx). Geolocation-permission-denied is a legitimate "no message" case
  // and must not flip this on — we just silently fall back to the static
  // empty-state in that branch below.
  const [nearbyError, setNearbyError] = useState(false)

  const groupedResults = useMemo(
    () => allGroupedResults.slice(0, displayLimit),
    [allGroupedResults, displayLimit]
  )

  const playedSet = useMemo(() => new Set(playedIds), [playedIds])
  const hiddenSet = useMemo(() => new Set(hiddenIds), [hiddenIds])

  const doSearch = useCallback(async (q: string, country: string) => {
    if (q.trim().length < 1) {
      setResults([])
      setAllGroupedResults([])
      setDisplayLimit(CLUBS_PAGE_SIZE)
      setHasSearched(false)
      return
    }

    setSearching(true)
    setHasSearched(true)
    // Reset paging on every new query/country so the user always starts at
    // page 1 — without this, narrowing a search would keep stale "Load more"
    // state and might overflow the new (smaller) result set.
    setDisplayLimit(CLUBS_PAGE_SIZE)

    const normalized = normalizeSearch(q)

    // 2000 raw rows lets us group up to ~hundreds of clubs without re-fetching.
    // Each Load-more click reveals 50 more from this same pool client-side.
    let qb = supabase
      .from('courses')
      .select('id, name, club, holes, country, state, flag')
      .or(`name_normalized.ilike.%${normalized}%,club_normalized.ilike.%${normalized}%`)
      .order('club')
      .order('name')
      .limit(2000)

    if (country) {
      qb = qb.eq('country', country)
    } else if (restrictionList) {
      // Atlas continent-scope: no single country picked, but search must
      // still stay inside the drilled-in continent's country set.
      qb = qb.in('country', restrictionList)
    }

    const { data } = await qb

    const rows: CourseRow[] = (data ?? [])
      .filter(c => !hiddenSet.has(c.id as string))
      .map(c => ({
        id: c.id as string,
        name: c.name as string,
        club: c.club as string | null,
        holes: c.holes as number | null,
        country: c.country as string | null,
        state: c.state as string | null,
        flag: c.flag as string | null,
      }))

    // Group by (club_normalized, country) so the same club name in different
    // countries shows up as separate rows. Use the original club label for
    // sorting/display.
    const clubMap = new Map<string, CourseRow[]>()
    for (const row of rows) {
      const label = row.club ?? row.name
      const key = `${slugifyClub(label)}|${row.country ?? ''}`
      if (!clubMap.has(key)) clubMap.set(key, [])
      clubMap.get(key)!.push(row)
    }
    // Country filter already narrows to one country, so home-country priority is a no-op then.
    const prioritizeHome = !!userHomeCountry && !country

    // Relevance score of a club label against the search query — lower is
    // better. The SQL filter above already guarantees `normalized` appears
    // somewhere in name_normalized/club_normalized, but it gives every match
    // equal weight, so a club that merely *contains* the query sorted
    // alphabetically next to one that actually *is* the query (focus-group
    // finding: searching "Waterville" buried the real club in noise).
    const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const wordBoundaryRe = new RegExp(`\\b${escapeRegExp(normalized)}\\b`)
    const relevanceScore = (label: string): number => {
      const normLabel = normalizeSearch(label)
      if (normLabel === normalized) return 0
      if (normLabel.startsWith(normalized)) return 1
      if (wordBoundaryRe.test(normLabel)) return 2
      return 3
    }

    // Keep the FULL sorted list — slicing now happens at render time via
    // displayLimit, so Load-more is a free client-side bump.
    const sortedClubs = [...clubMap.entries()]
      .sort((a, b) => {
        const aLabel = a[1][0].club ?? a[1][0].name
        const bLabel = b[1][0].club ?? b[1][0].name

        const aScore = relevanceScore(aLabel)
        const bScore = relevanceScore(bLabel)
        if (aScore !== bScore) return aScore - bScore

        if (prioritizeHome) {
          const aHome = a[1][0].country === userHomeCountry ? 0 : 1
          const bHome = b[1][0].country === userHomeCountry ? 0 : 1
          if (aHome !== bHome) return aHome - bHome
        }
        return aLabel.localeCompare(bLabel)
      })

    // Sort courses within each club: combos / 18-hole courses first, then
    // shorter loops. Within each holes-tier, alphabetical. This puts the
    // full 18-hole experience at the top of a club like Furesø (3 combos)
    // and lists the standalone 9-hole loops (Farum, Hestkøb, Parkvej, Par 3)
    // underneath as alternative shorter rounds.
    for (const [, courses] of sortedClubs) {
      courses.sort((a, b) => {
        const ah = a.holes ?? 0
        const bh = b.holes ?? 0
        if (ah !== bh) return bh - ah
        return a.name.localeCompare(b.name)
      })
    }

    setResults(rows)
    setAllGroupedResults(sortedClubs)
    setSearching(false)
  }, [supabase, hiddenSet, userHomeCountry, restrictionList])

  // Debounced search on query or country change
  useEffect(() => {
    const t = setTimeout(() => doSearch(query, selectedCountry), 250)
    return () => clearTimeout(t)
  }, [query, selectedCountry, doSearch])

  // Request geolocation once on mount when in log mode — used to auto-show
  // "Courses near you" in the empty state. Never blocks the rest of the UI;
  // if the user denies or the device has no GPS, we silently fall back to
  // the static empty-state copy.
  useEffect(() => {
    if (!isLog) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      // No geolocation API — flip out of pending on the next tick so we
      // don't trigger the cascading-render lint by setting state inside
      // the effect body itself.
      const id = setTimeout(() => setNearbyCourses([]), 0)
      return () => clearTimeout(id)
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords
        fetch(`/api/courses/nearby?lat=${latitude}&lng=${longitude}${nearbyIncludePlayed ? '&include_played=1' : ''}`)
          .then(r => {
            if (!r.ok) {
              setNearbyError(true)
              return { courses: [] }
            }
            return r.json()
          })
          .then(data => setNearbyCourses(data.courses ?? []))
          .catch(() => {
            setNearbyError(true)
            setNearbyCourses([])
          })
      },
      () => {
        // Denied or unavailable — flip to [] so the "Looking around you…"
        // copy clears and the empty-state illustration stands alone. NOT a
        // fetch failure, so we leave nearbyError untouched.
        setNearbyCourses([])
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 600_000 }
    )
  }, [isLog, nearbyIncludePlayed])

  const statusLine: React.CSSProperties = {
    marginTop: 12,
    fontFamily: 'var(--font-mgp-stamp)',
    fontWeight: 600,
    fontSize: 11, letterSpacing: 1.5,
    textTransform: 'uppercase',
  }
  const nearbyStatus = (
    <>
      {isLog && nearbyCourses === null && !nearbyError && (
        <div style={{ ...statusLine, color: 'var(--color-mgp-ink-3)' }}>
          Looking around you…
        </div>
      )}
      {isLog && nearbyError && (
        <div style={{ ...statusLine, color: 'var(--color-mgp-stamp-red)' }}>
          ⚠ Couldn&rsquo;t load nearby courses
        </div>
      )}
    </>
  )

  // Home-club courses first; nearby leaves them out so none shows twice.
  const homeList = isLog ? homeCourses : []
  const homeIds = new Set(homeList.map(c => c.id))
  const nearbyList = (nearbyCourses ?? []).filter(c => !homeIds.has(c.id))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>

      {/* Country dropdown + search row. In Atlas country-state the
          dropdown collapses into a static "In {country}" chip — the scope
          is fixed and the user shouldn't be able to widen it from here. */}
      <div style={{ display: 'flex', gap: 8 }}>
        {isSingleCountryLocked ? (
          <div
            style={{
              flexShrink: 0,
              width: 160,
              padding: '10px 12px',
              borderRadius: 8,
              border: '0.5px solid var(--color-mgp-border)',
              background: 'var(--color-mgp-cream-warm)',
              fontSize: 14,
              color: 'var(--color-mgp-ink-2)',
              fontFamily: 'var(--font-mgp-body)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            aria-label={`Scope: ${lockedCountry}`}
          >
            <span style={{
              fontFamily: 'var(--font-mgp-stamp)',
              fontWeight: 600,
              fontSize: 11, letterSpacing: 1.5,
              textTransform: 'uppercase',
              color: 'var(--color-mgp-ink-3)',
            }}>In</span>
            <span style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontWeight: 500,
              color: 'var(--color-mgp-ink)',
            }}>
              {(() => {
                const opt = countries.find((c) => c.country === lockedCountry)
                return `${displayFlag(opt?.flag ?? null, lockedCountry)} ${lockedCountry}`
              })()}
            </span>
          </div>
        ) : (
          <select
            value={selectedCountry}
            onChange={e => setSelectedCountry(e.target.value)}
            style={{
              flexShrink: 0, width: 160,
              padding: '10px 12px', borderRadius: 8,
              border: '0.5px solid var(--color-mgp-border)',
              background: 'var(--color-mgp-paper)',
              fontSize: 15, color: 'var(--color-mgp-ink)',
              fontFamily: 'var(--font-mgp-body)',
              outline: 'none', cursor: 'pointer',
              appearance: 'none',
              backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'12\' height=\'12\' viewBox=\'0 0 12 12\'%3E%3Cpath fill=\'%238a7d5f\' d=\'M6 8L1 3h10z\'/%3E%3C/svg%3E")',
              backgroundRepeat: 'no-repeat',
              backgroundPosition: 'right 12px center',
              paddingRight: 32,
            }}
          >
            <option value="">{restrictionList ? 'All in scope' : 'All countries'}</option>
            {visibleCountries.map(c => (
              <option key={c.country} value={c.country}>
                {displayFlag(c.flag, c.country)} {c.country}
              </option>
            ))}
          </select>
        )}

        <div style={{ position: 'relative', flex: 1 }}>
          <span style={{
            position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)',
            fontSize: 15, pointerEvents: 'none', color: 'var(--color-mgp-ink-3)',
          }}>🔍</span>
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search course or club…"
            style={{
              width: '100%', boxSizing: 'border-box',
              padding: '10px 36px 10px 36px',
              border: '0.5px solid var(--color-mgp-border)', borderRadius: 8,
              fontSize: 15, color: 'var(--color-mgp-ink)',
              background: 'var(--color-mgp-paper)',
              fontFamily: 'var(--font-mgp-body)', outline: 'none',
            }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              style={{
                position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
                background: 'none', border: 'none', cursor: 'pointer',
                fontSize: 16, color: 'var(--color-mgp-ink-3)', padding: 4,
              }}
            >✕</button>
          )}
        </div>
      </div>

      {/* Empty state — no search yet. Suppressed on the Atlas country
          Map view (hideEmptyState) so the Leaflet below doesn't get
          pushed below the fold by the ~240px illustration card. */}
      {!hasSearched && !searching && !hideEmptyState && (
        <>
          {hideIllustration && nearbyStatus}
          {!hideIllustration && (
          <div style={{
            background: 'var(--color-mgp-paper)',
            borderRadius: 8,
            border: '0.5px solid var(--color-mgp-border)',
            padding: '32px 20px 28px', textAlign: 'center',
          }}>
            <AtlasIllustration />
            <div style={{
              fontFamily: 'var(--font-mgp-display)',
              fontSize: 20, fontWeight: 500,
              color: 'var(--color-mgp-ink)',
              marginTop: 14, marginBottom: 6,
            }}>
              Find a course
            </div>
            <div style={{
              fontSize: 14, color: 'var(--color-mgp-ink-2)', lineHeight: 1.5,
            }}>
              Type at least 1 character to search across{' '}
              {courseCount > 0
                ? <>{courseCount.toLocaleString('en-US')} golf courses in {countries.length} countries</>
                : <>{countries.length} countries</>}
            </div>
            {nearbyStatus}
          </div>
          )}

          {homeList.length > 0 && (
            <PickList
              title="Your home club"
              items={homeList.map(c => ({ course: c }))}
              onSelect={c => onSelectCourse?.(c)}
            />
          )}

          {/* Geolocation-based discovery — only visible in log mode after the
              browser returns coords AND we got at least one unplayed match. */}
          {isLog && nearbyList.length > 0 && (
            <PickList
              title="Courses near you"
              items={nearbyList.map(c => ({
                course: { id: c.id, name: c.name, club: c.club, holes: null, country: c.country, state: null, flag: c.flag },
                right: `${c.distanceKm} km`,
              }))}
              onSelect={c => onSelectCourse?.(c)}
            />
          )}
        </>
      )}

      {/* Searching indicator */}
      {searching && (
        <div style={{
          padding: 20, textAlign: 'center',
          color: 'var(--color-mgp-ink-2)', fontSize: 15,
        }}>
          Searching…
        </div>
      )}

      {/* Result count — shows "X of Y" while there are more clubs to load,
          collapses to "X" once everything is rendered. */}
      {hasSearched && !searching && (
        <div style={{
          fontFamily: 'var(--font-mgp-stamp)',
          fontWeight: 600,
          fontSize: 11,
          letterSpacing: 2,
          textTransform: 'uppercase',
          color: 'var(--color-mgp-ink-3)',
          paddingLeft: 2,
        }}>
          {groupedResults.length < allGroupedResults.length
            ? `${groupedResults.length} of ${allGroupedResults.length}`
            : `${groupedResults.length}`}
          {' '}
          {allGroupedResults.length === 1 ? 'club' : 'clubs'}
          {selectedCountry && ` · ${selectedCountry}`}
          {query && ` · "${query.trim()}"`}
        </div>
      )}

      {/* No results */}
      {hasSearched && !searching && groupedResults.length === 0 && (
        <div style={{
          background: 'var(--color-mgp-paper)',
          borderRadius: 8,
          border: '0.5px solid var(--color-mgp-border)',
          padding: '32px 16px', textAlign: 'center',
          color: 'var(--color-mgp-ink-2)', fontSize: 14,
        }}>
          No courses found
        </div>
      )}

      {/* Grouped course list */}
      {groupedResults.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {groupedResults.map(([groupKey, courses]) => {
            const first = courses[0]
            const clubLabel = (first.club ?? first.name) + usStateSuffix(first.country, first.state)
            const href = buildClubHref(first.country, clubLabel)
            const headerInner = (
              <>
                <div style={{
                  fontFamily: 'var(--font-mgp-display)',
                  fontSize: 16, fontWeight: 500,
                  color: 'var(--color-mgp-ink)',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {clubLabel}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  <span style={{ fontSize: 14 }}>{displayFlag(first.flag, first.country)}</span>
                  <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>›</span>
                </div>
              </>
            )
            const headerStyle = {
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '12px 16px', textDecoration: 'none',
              background: 'var(--color-mgp-cream-warm)',
              borderBottom: '0.5px solid var(--color-mgp-border-faint)',
            } as const
            return (
              <div key={groupKey} style={{
                background: 'var(--color-mgp-paper)',
                borderRadius: 8,
                border: '0.5px solid var(--color-mgp-border)',
                overflow: 'hidden',
              }}>
                {/* Club header */}
                {href ? (
                  <Link href={href} style={headerStyle}>{headerInner}</Link>
                ) : (
                  <div style={headerStyle}>{headerInner}</div>
                )}

                {/* Courses under this club */}
                {courses.map((course, i) => {
                  const played = playedSet.has(course.id)
                  const rowStyle = {
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '10px 16px 10px 28px', gap: 12, textDecoration: 'none' as const,
                    borderBottom: i < courses.length - 1 ? '0.5px solid var(--color-mgp-border-faint)' : 'none',
                    background: 'none', border: 'none', width: '100%' as const, cursor: 'pointer' as const,
                    fontFamily: 'var(--font-mgp-body)' as const,
                    textAlign: 'left' as const,
                  }
                  // When the course name is a generic placeholder ("18-hole course"),
                  // hide it — the club header above already names the place and the
                  // holes-pill carries the only useful info ("18H"). Avoids rendering
                  // a list of identical-looking "18-hole course" rows for big clubs.
                  const courseLabel = isGenericCourseName(course.name) ? null : course.name
                  const inner = (
                    <>
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}>
                        {courseLabel ? (
                          <span style={{
                            fontSize: 14, color: 'var(--color-mgp-ink)',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          }}>
                            {courseLabel}
                          </span>
                        ) : (
                          <span style={{
                            fontFamily: 'var(--font-mgp-stamp)',
                            fontWeight: 600,
                            fontSize: 11, letterSpacing: 1.5,
                            color: 'var(--color-mgp-ink-3)',
                            textTransform: 'uppercase',
                          }}>
                            Main course
                          </span>
                        )}
                        {course.holes && (
                          <span style={{
                            fontFamily: 'var(--font-mgp-stamp)',
                            fontWeight: 600,
                            fontSize: 11, letterSpacing: 1,
                            color: 'var(--color-mgp-ink-3)', flexShrink: 0,
                          }}>{course.holes}H</span>
                        )}
                      </div>
                      <div style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                        {/* Played indicator — same dashed-red stamp in both modes.
                            In log mode it sits next to the [Log] button so the user
                            can see they've stamped this course before but still log
                            another round. */}
                        {played && (
                          <span style={{
                            fontFamily: 'var(--font-mgp-stamp)',
                            fontSize: 11, fontWeight: 700, letterSpacing: 1.5,
                            textTransform: 'uppercase',
                            color: 'var(--color-mgp-stamp-red)',
                            border: '1px dashed var(--color-mgp-stamp-red)',
                            borderRadius: 4,
                            padding: '3px 8px', whiteSpace: 'nowrap',
                          }}>✓ Played</span>
                        )}
                        {isLog ? (
                          <span style={{
                            fontFamily: 'var(--font-mgp-stamp)',
                            fontSize: 11, fontWeight: 700, letterSpacing: 1.5,
                            textTransform: 'uppercase',
                            color: 'var(--color-mgp-ink-inv)',
                            background: 'var(--color-mgp-cover)',
                            borderRadius: 4,
                            padding: '4px 10px', whiteSpace: 'nowrap',
                          }}>{selectLabel}</span>
                        ) : (
                          <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>›</span>
                        )}
                      </div>
                    </>
                  )
                  return isLog ? (
                    <button
                      key={course.id}
                      onClick={() => onSelectCourse?.(course)}
                      style={rowStyle}
                    >
                      {inner}
                    </button>
                  ) : (
                    <Link
                      key={course.id}
                      href={`/courses/${course.id}`}
                      style={rowStyle}
                    >
                      {inner}
                    </Link>
                  )
                })}
              </div>
            )
          })}
        </div>
      )}

      {/* Load-more — paper button stamped with the next batch size. Hidden
          when everything is already rendered or while a search is in flight. */}
      {hasSearched && !searching && allGroupedResults.length > displayLimit && (
        <button
          onClick={() => setDisplayLimit(n => n + CLUBS_PAGE_SIZE)}
          style={{
            background: 'var(--color-mgp-paper)',
            border: '0.5px dashed var(--color-mgp-border)',
            borderRadius: 8,
            padding: '12px 16px',
            cursor: 'pointer',
            fontFamily: 'var(--font-mgp-stamp)',
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: 1.5,
            textTransform: 'uppercase',
            color: 'var(--color-mgp-cover)',
            marginTop: 4,
          }}
        >
          Load more
          <span style={{
            color: 'var(--color-mgp-ink-3)',
            fontWeight: 500,
            marginLeft: 8,
          }}>
            +{Math.min(CLUBS_PAGE_SIZE, allGroupedResults.length - displayLimit)}
          </span>
        </button>
      )}
    </div>
  )
}

// ── Pick list (log mode empty state: home club, courses near you) ──────────

function PickList({
  title,
  items,
  onSelect,
}: {
  title: string
  items: { course: CourseRow; right?: string }[]
  onSelect: (course: CourseRow) => void
}) {
  return (
    <div style={{ marginTop: 4 }}>
      <div style={{
        fontFamily: 'var(--font-mgp-stamp)',
        fontWeight: 600,
        fontSize: 11, letterSpacing: 2,
        textTransform: 'uppercase',
        color: 'var(--color-mgp-ink-3)',
        padding: '4px 2px 8px',
      }}>
        {title}
      </div>
      <div style={{
        background: 'var(--color-mgp-paper)',
        border: '0.5px solid var(--color-mgp-border)',
        borderRadius: 8,
        overflow: 'hidden',
      }}>
        {items.map(({ course: c, right }, i) => (
          <button
            key={c.id}
            onClick={() => onSelect(c)}
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              width: '100%',
              textAlign: 'left',
              padding: '11px 14px',
              background: 'transparent',
              border: 'none',
              borderBottom: i < items.length - 1
                ? '0.5px solid var(--color-mgp-border-faint)'
                : 'none',
              cursor: 'pointer',
              fontFamily: 'var(--font-mgp-body)',
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontFamily: 'var(--font-mgp-display)',
                fontSize: 15, fontWeight: 500,
                color: 'var(--color-mgp-ink)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>
                {c.flag && <span style={{ marginRight: 5 }}>{displayFlag(c.flag, c.country)}</span>}
                {c.club ?? c.name}
              </div>
              {c.club && c.club !== c.name && (
                <div style={{
                  fontFamily: 'var(--font-mgp-stamp)',
                  fontWeight: 600,
                  fontSize: 11, letterSpacing: 1.5,
                  color: 'var(--color-mgp-ink-3)',
                  textTransform: 'uppercase',
                  marginTop: 2,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {c.name}
                </div>
              )}
            </div>
            {right && (
              <div style={{
                flexShrink: 0,
                fontFamily: 'var(--font-mgp-stamp)',
                fontSize: 11, letterSpacing: 1,
                color: 'var(--color-mgp-ink-2)',
                fontWeight: 700,
              }}>
                {right}
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  )
}

// ── Empty-state illustration ────────────────────────────────────────────────
// Top-down passport-page sketch of a golf hole: rough → fairway → bunkers →
// green with flag, and a dashed-red flight line tracing the shot from tee
// to pin. A small "1" stamp sits in the corner like a hand-drawn page mark.
// Pure CSS-vars so it stays in step with the Adventure tokens.
function AtlasIllustration() {
  return (
    <svg
      role="img"
      aria-label="Top-down sketch of a golf hole, tee to green"
      width="170"
      height="110"
      viewBox="0 0 170 110"
      style={{ display: 'inline-block' }}
    >
      {/* Paper background tone */}
      <rect x="0" y="0" width="170" height="110" fill="var(--color-mgp-cream-warm)" />

      {/* Rough — outer green wash */}
      <path d="M 20 90 Q 35 50 70 38 Q 105 28 140 24 Q 152 22 152 36 Q 154 56 134 70 Q 110 86 78 92 Q 40 100 20 90 Z"
        fill="var(--color-mgp-success)" opacity="0.42" />

      {/* Fairway — inner lighter strip */}
      <path d="M 28 86 Q 42 56 72 46 Q 100 38 132 36 Q 144 35 144 44 Q 144 60 130 70 Q 106 82 78 86 Q 48 90 28 86 Z"
        fill="var(--color-mgp-success)" opacity="0.55" />

      {/* Tee box marker (bottom-left) */}
      <rect x="26" y="82" width="10" height="6"
        fill="var(--color-mgp-paper)"
        stroke="var(--color-mgp-gold-dark)"
        strokeWidth="0.6" />
      <circle cx="31" cy="85" r="1.3" fill="var(--color-mgp-stamp-red)" />

      {/* Bunkers — cream-cool sand */}
      <ellipse cx="86" cy="62" rx="8" ry="4.5"
        fill="var(--color-mgp-cream-cool)"
        stroke="var(--color-mgp-border-strong)"
        strokeWidth="0.5" />
      <ellipse cx="118" cy="50" rx="6" ry="3.5"
        fill="var(--color-mgp-cream-cool)"
        stroke="var(--color-mgp-border-strong)"
        strokeWidth="0.5" />

      {/* Putting green */}
      <ellipse cx="132" cy="38" rx="13" ry="9" fill="var(--color-mgp-success)" opacity="0.85" />
      <ellipse cx="132" cy="38" rx="11" ry="7" fill="var(--color-mgp-success)" opacity="0.4" />

      {/* Pin */}
      <line x1="132" y1="38" x2="132" y2="22"
        stroke="var(--color-mgp-cover)"
        strokeWidth="0.8"
        strokeLinecap="round" />
      <path d="M 132 22 L 142 25 L 132 28 Z" fill="var(--color-mgp-stamp-red)" />
      <circle cx="132" cy="38" r="1.2" fill="var(--color-mgp-cover)" />

      {/* Dashed flight line — tee to flag */}
      <path d="M 31 85 Q 80 30 132 38"
        fill="none"
        stroke="var(--color-mgp-stamp-red)"
        strokeWidth="0.8"
        strokeDasharray="2 1.8"
        strokeLinecap="round"
        opacity="0.7" />

      {/* Hole-number stamp — subtle "1" in the corner */}
      <g transform="translate(150,18) rotate(-8)">
        <circle r="10"
          fill="none"
          stroke="var(--color-mgp-stamp-red)"
          strokeWidth="1.2"
          strokeDasharray="1.5 1" />
        <text x="0" y="3"
          textAnchor="middle"
          fontFamily="var(--font-mgp-stamp)"
          fontSize="10"
          fill="var(--color-mgp-stamp-red)"
          fontWeight="700">1</text>
      </g>
    </svg>
  )
}
