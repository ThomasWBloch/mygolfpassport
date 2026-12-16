'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import ReportDialog from '@/components/ReportDialog'
import BlockConfirmDialog from '@/components/BlockConfirmDialog'
import TeeTimesMapView from '@/components/TeeTimesMapView'
import TeeTimeComments from '@/components/TeeTimeComments'
import type { TeeTimeMapPin } from '@/components/TeeTimesMap'
import { isGenericCourseName } from '@/lib/course-display'
import {
  type TeeTimeRow,
  TEE_TIMES_PUBLIC_ENABLED,
  demographicsLabel, firstName, formatTeeDate, formatTeeTime, spotsLabel, teeDateStamp,
} from '@/lib/tee-times'

/**
 * TeeTimesClient — list of open tee times on /social?tab=teetimes
 * (docs/OPEN_TEE_TIMES_SPEC.md §3b). The map panel (step 10) sits above
 * the others' cards — the page is 768px wide, too narrow for a side panel —
 * with pins numbered like the cards.
 *
 * Location, following the NearbyCoursesPanel pattern:
 *   • granted → read the browser location automatically
 *   • prompt  → "Use my location" button (no prompt on page load)
 *   • denied  → the course of the user's most recent round (server-provided)
 *   • none of the above → sort by soonest
 * Until the user grants location in the prompt case, the fallback is used
 * if there is one.
 *
 * All visibility rules (friends / everyone / 18+ / blocks / reports) are in
 * RLS — this component only filters for UX via the RPC's p_scope.
 */

type Scope = 'all' | 'friends'
type Sort = 'near' | 'soon'
type Coords = { lat: number; lng: number; source: 'device' | 'fallback'; label?: string }
type LocState = 'checking' | 'prompt' | 'locating' | 'granted' | 'denied'

const eyebrow: React.CSSProperties = {
  fontFamily: 'var(--font-mgp-stamp)',
  fontWeight: 600,
  fontSize: 11,
  letterSpacing: 2,
  textTransform: 'uppercase',
  color: 'var(--color-mgp-ink-3)',
}

const chipBase: React.CSSProperties = {
  minHeight: 40,
  padding: '0 14px',
  fontSize: 14,
  fontWeight: 600,
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
}

const outlineButton: React.CSSProperties = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  minHeight: 44, padding: '0 14px',
  background: 'transparent',
  border: '1.5px solid var(--color-mgp-cover)',
  borderRadius: 4,
  color: 'var(--color-mgp-cover)',
  fontSize: 14, fontWeight: 600,
  cursor: 'pointer',
  textDecoration: 'none',
  fontFamily: 'inherit',
  whiteSpace: 'nowrap',
}

const solidButton: React.CSSProperties = {
  ...outlineButton,
  background: 'var(--color-mgp-cover)',
  color: 'var(--color-mgp-ink-inv)',
}

const spotsChip: React.CSSProperties = {
  background: 'var(--color-mgp-cream-cool)',
  fontSize: 13, fontWeight: 600,
  padding: '5px 9px',
  borderRadius: 4,
  color: 'var(--color-mgp-ink)',
  whiteSpace: 'nowrap',
}

export default function TeeTimesClient({
  userId,
  isAdult,
  hasBirthYear,
  fallback,
}: {
  userId: string
  isAdult: boolean
  hasBirthYear: boolean
  fallback: { lat: number; lng: number; label: string } | null
}) {
  const router = useRouter()
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))

  // Friends-only while public posts are switched off (TEE_TIMES_PUBLIC_ENABLED).
  const [scope, setScope] = useState<Scope>(TEE_TIMES_PUBLIC_ENABLED ? 'all' : 'friends')
  const [sort, setSort] = useState<Sort>('near')
  const [locState, setLocState] = useState<LocState>('checking')
  const [coords, setCoords] = useState<Coords | null>(null)

  const [items, setItems] = useState<TeeTimeRow[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [reporting, setReporting] = useState<TeeTimeRow | null>(null)
  const [blocking, setBlocking] = useState<TeeTimeRow | null>(null)

  const fallbackCoords: Coords | null = fallback
    ? { lat: fallback.lat, lng: fallback.lng, source: 'fallback', label: fallback.label }
    : null

  // ── Location ───────────────────────────────────────────────────────────────
  const readDeviceLocation = useCallback(() => {
    setLocState('locating')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude, source: 'device' })
        setLocState('granted')
      },
      (err) => {
        setCoords(fallbackCoords)
        setLocState(err.code === err.PERMISSION_DENIED ? 'denied' : 'prompt')
      },
      { timeout: 10_000, maximumAge: 60_000 },
    )
    // fallbackCoords is derived from a server prop and never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    let cancelled = false
    async function init() {
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        setCoords(fallbackCoords)
        setLocState('denied')
        return
      }
      const perms = (navigator as Navigator & { permissions?: Permissions }).permissions
      if (perms && typeof perms.query === 'function') {
        try {
          const status = await perms.query({ name: 'geolocation' as PermissionName })
          if (cancelled) return
          if (status.state === 'granted') { readDeviceLocation(); return }
          if (status.state === 'denied') { setCoords(fallbackCoords); setLocState('denied'); return }
        } catch {
          // Permissions API can't query geolocation (older Safari) — button flow.
        }
      }
      if (cancelled) return
      setCoords(fallbackCoords)
      setLocState('prompt')
    }
    init()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // No coordinates at all → distance sorting is impossible, sort by soonest.
  const effectiveSort: Sort = coords ? sort : 'soon'

  // ── Data ───────────────────────────────────────────────────────────────────
  const requestId = useRef(0)
  useEffect(() => {
    if (locState === 'checking' || locState === 'locating') return
    const id = ++requestId.current
    async function load() {
      setLoading(true)
      setLoadError('')
      const { data, error } = await supabase.rpc('open_tee_times', {
        p_lat: coords?.lat ?? null,
        p_lng: coords?.lng ?? null,
        p_scope: scope,
        p_sort: effectiveSort,
        p_limit: 100,
      })
      if (id !== requestId.current) return
      setLoading(false)
      if (error) {
        setLoadError('Could not load tee times. Please try again.')
        setItems([])
        return
      }
      setItems((data ?? []) as TeeTimeRow[])
    }
    load()
  }, [supabase, scope, effectiveSort, coords, locState, reloadKey])

  const reload = () => setReloadKey(k => k + 1)

  // ── Own-post actions ───────────────────────────────────────────────────────
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')

  async function setStatus(t: TeeTimeRow, status: 'open' | 'closed') {
    setBusyId(t.id)
    setActionError('')
    const { error } = await supabase.from('tee_times').update({ status }).eq('id', t.id)
    setBusyId(null)
    if (error) { setActionError('Could not update your post. Please try again.'); return }
    reload()
  }

  async function deletePost(t: TeeTimeRow) {
    setBusyId(t.id)
    setActionError('')
    const { error } = await supabase.from('tee_times').delete().eq('id', t.id)
    setBusyId(null)
    setConfirmDeleteId(null)
    if (error) { setActionError('Could not delete your post. Please try again.'); return }
    reload()
  }

  // ── Message host ───────────────────────────────────────────────────────────
  const [messagingId, setMessagingId] = useState<string | null>(null)
  const [messageError, setMessageError] = useState<{ id: string; text: string } | null>(null)

  async function messageHost(t: TeeTimeRow) {
    setMessagingId(t.id)
    setMessageError(null)
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otherUserId: t.host_id }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.conversationId) {
        router.push(`/messages/${data.conversationId}`)
        return
      }
      setMessageError({ id: t.id, text: 'Could not open a conversation.' })
    } catch {
      setMessageError({ id: t.id, text: 'Could not open a conversation.' })
    }
    setMessagingId(null)
  }

  // ── Render ─────────────────────────────────────────────────────────────────
  const own = items.filter(t => t.is_own)
  const others = useMemo(() => items.filter(t => !t.is_own), [items])

  // ── Map (step 10) ──────────────────────────────────────────────────────────
  // open_tee_times() doesn't return coordinates, so read them from the
  // public courses table for the courses on the list.
  const [courseCoords, setCourseCoords] = useState<Map<string, { lat: number; lng: number }>>(new Map())
  const otherCourseKey = [...new Set(others.map(t => t.course_id))].sort().join(',')
  useEffect(() => {
    const ids = otherCourseKey ? otherCourseKey.split(',') : []
    // Nothing to look up. Old entries can stay: pins are built only from
    // the courses currently on the list.
    if (ids.length === 0) return
    let cancelled = false
    supabase
      .from('courses')
      .select('id, latitude, longitude')
      .in('id', ids)
      .then(({ data }) => {
        if (cancelled) return
        const m = new Map<string, { lat: number; lng: number }>()
        for (const c of data ?? []) {
          if (c.latitude != null && c.longitude != null) m.set(c.id as string, { lat: c.latitude as number, lng: c.longitude as number })
        }
        setCourseCoords(m)
      })
    return () => { cancelled = true }
  }, [supabase, otherCourseKey])

  // One pin per course, numbered like the cards below it.
  const mapPins: TeeTimeMapPin[] = useMemo(() => {
    const byCourse = new Map<string, TeeTimeMapPin>()
    others.forEach((t, i) => {
      const c = courseCoords.get(t.course_id)
      if (!c) return
      const post = {
        id: t.id,
        number: i + 1,
        when: `${formatTeeDate(t.tee_date)} · ${formatTeeTime(t.tee_time)}`,
        host: t.host_name?.trim() || 'Golfer',
      }
      const pin = byCourse.get(t.course_id)
      if (pin) pin.posts.push(post)
      else byCourse.set(t.course_id, { courseId: t.course_id, title: t.club ?? t.course_name, latitude: c.lat, longitude: c.lng, posts: [post] })
    })
    return [...byCourse.values()]
  }, [others, courseCoords])
  const showAdultNotice = TEE_TIMES_PUBLIC_ENABLED && scope === 'all' && !isAdult && !hasBirthYear

  const locationLine = (() => {
    if (locState === 'checking') return null
    if (locState === 'locating') return <span>Finding your location…</span>
    if (coords?.source === 'device') return <span>Sorted from <strong style={{ color: 'var(--color-mgp-ink)' }}>your location</strong></span>
    if (coords?.source === 'fallback') return <span>Near <strong style={{ color: 'var(--color-mgp-ink)' }}>{coords.label}</strong> · your last round</span>
    return null
  })()

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

      {/* Header */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 14 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 520 }}>
          <h1 style={{
            margin: 0,
            fontFamily: 'var(--font-mgp-display)',
            fontSize: 30, fontWeight: 500, lineHeight: 1.1,
            color: 'var(--color-mgp-ink)',
          }}>
            Open tee times
          </h1>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: 'var(--color-mgp-ink-3)' }}>
            Golfers who&apos;ve booked a time and are looking for company. Book with the club as usual – agree the details by message.
          </p>
        </div>
        <Link href="/tee-times/new" style={{
          ...solidButton,
          minHeight: 48, padding: '0 18px',
          fontSize: 15, fontWeight: 700,
          borderBottom: '3px solid var(--color-mgp-gold)',
        }}>
          + Post a tee time
        </Link>
      </div>

      {/* Filters */}
      <div style={{
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        padding: '12px 0',
        borderTop: '1px solid var(--color-mgp-border)',
        borderBottom: '1px solid var(--color-mgp-border)',
      }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          {TEE_TIMES_PUBLIC_ENABLED && (
          <div role="group" aria-label="Show tee times from" style={{ display: 'flex', border: '1px solid var(--color-mgp-border-strong)', borderRadius: 4, overflow: 'hidden' }}>
            {([['friends', 'Friends'], ['all', 'Everyone']] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                aria-pressed={scope === v}
                onClick={() => setScope(v)}
                style={{
                  ...chipBase,
                  background: scope === v ? 'var(--color-mgp-cover)' : 'transparent',
                  color: scope === v ? 'var(--color-mgp-ink-inv)' : 'var(--color-mgp-cover)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          )}
          {locationLine && (
            <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>{locationLine}</span>
          )}
          {(locState === 'prompt') && (
            <button type="button" onClick={readDeviceLocation} style={{ ...outlineButton, minHeight: 36, fontSize: 13 }}>
              Use my location
            </button>
          )}
        </div>
        <div role="group" aria-label="Sort by" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>Sort</span>
          {([['near', 'Nearest'], ['soon', 'Soonest']] as const).map(([v, label]) => {
            const active = effectiveSort === v
            const disabled = v === 'near' && !coords
            return (
              <button
                key={v}
                type="button"
                aria-pressed={active}
                disabled={disabled}
                onClick={() => setSort(v)}
                style={{
                  ...chipBase,
                  fontSize: 13,
                  padding: '0 12px',
                  borderRadius: 4,
                  background: active ? 'var(--color-mgp-cream-cool)' : 'transparent',
                  border: `1px solid ${active ? 'var(--color-mgp-gold)' : 'transparent'}`,
                  color: active ? 'var(--color-mgp-ink)' : 'var(--color-mgp-ink-3)',
                  opacity: disabled ? 0.45 : 1,
                  cursor: disabled ? 'not-allowed' : 'pointer',
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      {showAdultNotice && (
        <div style={{
          background: 'var(--color-mgp-cream-warm)',
          border: '1px solid var(--color-mgp-border)',
          borderRadius: 8,
          padding: '12px 14px',
          fontSize: 14, color: 'var(--color-mgp-ink-2)', lineHeight: 1.5,
        }}>
          <Link href="/profile/edit" style={{ color: 'var(--color-mgp-cover)', fontWeight: 600 }}>
            Add your birth year in your profile
          </Link>{' '}
          to see tee times from everyone
        </div>
      )}

      {actionError && (
        <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)' }}>{actionError}</div>
      )}

      {loading && items.length === 0 && (
        <div style={{ fontSize: 14, color: 'var(--color-mgp-ink-3)' }}>Loading tee times…</div>
      )}

      {loadError && (
        <div style={{ fontSize: 14, color: 'var(--color-mgp-danger)' }}>{loadError}</div>
      )}

      {/* Own posts */}
      {own.map(t => {
        const closed = t.status === 'closed'
        const busy = busyId === t.id
        return (
          <article key={t.id} style={{
            background: 'var(--color-mgp-paper)',
            border: '1.5px solid var(--color-mgp-gold)',
            borderRadius: 8,
            padding: '16px 18px',
            display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px 20px',
            opacity: closed ? 0.75 : 1,
          }}>
            <div style={{ flex: '1 1 300px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={eyebrow}>
                Your post · {t.visibility === 'public' ? 'Everyone' : 'Friends'}
                {t.notify_friends ? ' · friends notified' : ''}
                {closed ? ' · closed' : ''}
              </span>
              <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 21, fontWeight: 500, color: 'var(--color-mgp-ink)' }}>
                {t.club ?? t.course_name} · {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
              </span>
              {t.message && (
                <span style={{ fontSize: 14, fontStyle: 'italic', color: 'var(--color-mgp-ink-2)', overflowWrap: 'anywhere' }}>
                  &ldquo;{t.message}&rdquo;
                </span>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
              <span style={spotsChip}>{spotsLabel(t.open_spots)}</span>
              {confirmDeleteId === t.id ? (
                <>
                  <span style={{ fontSize: 14, color: 'var(--color-mgp-ink-2)' }}>Delete this post?</span>
                  <button type="button" disabled={busy} onClick={() => deletePost(t)} style={{ ...solidButton, background: 'var(--color-mgp-danger)', borderColor: 'var(--color-mgp-danger)' }}>
                    {busy ? 'Deleting…' : 'Delete'}
                  </button>
                  <button type="button" onClick={() => setConfirmDeleteId(null)} style={outlineButton}>Cancel</button>
                </>
              ) : (
                <>
                  <Link href={`/tee-times/${t.id}/edit`} style={outlineButton}>Edit</Link>
                  <button type="button" disabled={busy} onClick={() => setStatus(t, closed ? 'open' : 'closed')} style={solidButton}>
                    {closed ? 'Reopen' : 'Close post'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirmDeleteId(t.id)} style={{ ...outlineButton, borderColor: 'var(--color-mgp-border-strong)', color: 'var(--color-mgp-danger)' }}>
                    Delete
                  </button>
                </>
              )}
            </div>
            <div style={{ flex: '1 1 100%', minWidth: 0 }}>
              <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
            </div>
          </article>
        )
      })}

      {/* Desktop (CSS, ≥1024px): map left and sticky, list right. Below
          that the split is a plain column, same order as before. */}
      <div className={!loadError && mapPins.length > 0 ? 'mgp-tt-split' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {!loadError && mapPins.length > 0 && (
        <div className="mgp-tt-map">
          <TeeTimesMapView pins={mapPins} />
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, minWidth: 0 }}>
      {!loading && !loadError && others.length > 0 && (
        <span style={eyebrow}>
          {others.length} open tee {others.length === 1 ? 'time' : 'times'} · {effectiveSort === 'near' ? 'nearest first' : 'soonest first'}
        </span>
      )}

      {!loading && !loadError && others.length === 0 && (
        <div style={{
          background: 'var(--color-mgp-paper)',
          border: '1px solid var(--color-mgp-border)',
          borderRadius: 8,
          padding: '28px 16px',
          textAlign: 'center',
          fontSize: 15, color: 'var(--color-mgp-ink-2)', lineHeight: 1.5,
        }}>
          No open tee times near you yet. Post yours — friends get a notification.
        </div>
      )}

      {/* Others' posts */}
      {others.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 14 }}>
          {others.map((t, i) => {
            const stamp = teeDateStamp(t.tee_date)
            const name = t.host_name?.trim() || 'Golfer'
            const first = firstName(t.host_name)
            const showCourse = !!t.club && t.club !== t.course_name && !isGenericCourseName(t.course_name)
            const demo = demographicsLabel(t.host_age_bracket, t.host_gender)
            const initials = name.split(/\s+/).map(p => p[0]).slice(0, 2).join('').toUpperCase()
            return (
              <article key={t.id} id={`tee-time-${t.id}`} style={{
                position: 'relative',
                background: 'var(--color-mgp-paper)',
                border: '1px solid var(--color-mgp-border)',
                borderRadius: 8,
                boxShadow: '0 2px 6px rgba(31,58,46,0.08)',
                padding: 16,
                display: 'flex', flexDirection: 'column', gap: 10,
                scrollMarginTop: 80,
              }}>
                {/* Number matching the map pin */}
                {courseCoords.has(t.course_id) && (
                  <span aria-label={`Map pin ${i + 1}`} style={{
                    position: 'absolute', top: -8, left: -8,
                    minWidth: 22, height: 22, borderRadius: 11, padding: '0 6px', boxSizing: 'border-box',
                    background: 'var(--color-mgp-cover)', color: 'var(--color-mgp-ink-inv)',
                    border: '2px solid var(--color-mgp-gold)',
                    fontSize: 11, fontWeight: 700,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {i + 1}
                  </span>
                )}
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  {/* Passport-style date stamp */}
                  <div aria-hidden style={{
                    flex: '0 0 54px', height: 64, margin: '4px 2px 0',
                    border: '2px solid var(--color-mgp-cover)',
                    outline: '1px solid var(--color-mgp-cover)', outlineOffset: 2,
                    color: 'var(--color-mgp-cover)',
                    display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                    transform: 'rotate(-4deg)',
                  }}>
                    <span style={{ ...eyebrow, fontSize: 9, letterSpacing: 1.5, color: 'inherit' }}>{stamp.day}</span>
                    <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 26, fontWeight: 600, lineHeight: 1 }}>{stamp.date}</span>
                    <span style={{ ...eyebrow, fontSize: 9, letterSpacing: 1.5, color: 'inherit' }}>{stamp.month}</span>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3, paddingRight: 32 }}>
                    <h2 style={{
                      margin: 0,
                      fontFamily: 'var(--font-mgp-display)',
                      fontSize: 20, fontWeight: 500, lineHeight: 1.15,
                      color: 'var(--color-mgp-ink)',
                    }}>
                      {t.flag && <span style={{ marginRight: 5 }}>{t.flag}</span>}
                      {t.club ?? t.course_name}
                    </h2>
                    {showCourse && (
                      <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>{t.course_name}</span>
                    )}
                    <span style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-mgp-ink)' }}>
                      {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
                    </span>
                    {t.distance_km != null && (
                      <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>
                        {t.distance_km < 1 ? '< 1 km away' : `${Math.round(t.distance_km)} km away`}
                      </span>
                    )}
                  </div>
                </div>

                {/* Overflow menu */}
                <div style={{ position: 'absolute', top: 8, right: 8 }}>
                  <button
                    type="button"
                    aria-label="More options"
                    aria-haspopup="menu"
                    aria-expanded={menuFor === t.id}
                    onClick={() => setMenuFor(menuFor === t.id ? null : t.id)}
                    style={{
                      width: 36, height: 36, borderRadius: 18,
                      background: 'transparent', border: 'none', cursor: 'pointer',
                      color: 'var(--color-mgp-ink-3)', fontSize: 20, lineHeight: 1,
                    }}
                  >
                    ⋯
                  </button>
                  {menuFor === t.id && (
                    <div role="menu" style={{
                      position: 'absolute', top: 38, right: 0, zIndex: 50,
                      minWidth: 170,
                      background: 'var(--color-mgp-paper)',
                      border: '1px solid var(--color-mgp-border)',
                      borderRadius: 8,
                      boxShadow: '0 4px 16px rgba(31,58,46,0.12)',
                      overflow: 'hidden',
                    }}>
                      <button role="menuitem" type="button" onClick={() => { setMenuFor(null); setReporting(t) }} style={menuItem}>
                        Report post
                      </button>
                      <button role="menuitem" type="button" onClick={() => { setMenuFor(null); setBlocking(t) }} style={{ ...menuItem, color: 'var(--color-mgp-danger)', borderTop: '1px solid var(--color-mgp-border-faint)' }}>
                        Block {first}
                      </button>
                    </div>
                  )}
                </div>

                {/* Host */}
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  {t.host_avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.host_avatar_url} alt="" width={28} height={28} style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover' }} />
                  ) : (
                    <span aria-hidden style={{
                      width: 28, height: 28, borderRadius: '50%',
                      background: 'var(--color-mgp-cover)', color: 'var(--color-mgp-gold)',
                      fontSize: 11, fontWeight: 700,
                      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                    }}>
                      {initials}
                    </span>
                  )}
                  <Link href={`/profile/${t.host_id}`} style={{ fontSize: 14, fontWeight: 600, color: 'var(--color-mgp-ink)', textDecoration: 'none' }}>
                    {name}
                  </Link>
                  {t.host_handicap != null && (
                    <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>HCP {t.host_handicap}</span>
                  )}
                  {demo && (
                    <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>· {demo}</span>
                  )}
                  {t.is_friend && (
                    <span style={{
                      ...eyebrow, fontSize: 9, letterSpacing: 1.5,
                      color: 'var(--color-mgp-cover)',
                      border: '1px solid var(--color-mgp-cover)',
                      padding: '1px 5px',
                    }}>
                      Friend
                    </span>
                  )}
                </div>

                {t.message && (
                  <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, fontStyle: 'italic', color: 'var(--color-mgp-ink-2)', overflowWrap: 'anywhere' }}>
                    &ldquo;{t.message}&rdquo;
                  </p>
                )}

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
                  <span style={spotsChip}>{spotsLabel(t.open_spots)}</span>
                  <button
                    type="button"
                    onClick={() => messageHost(t)}
                    disabled={messagingId === t.id}
                    style={{ ...outlineButton, opacity: messagingId === t.id ? 0.6 : 1 }}
                  >
                    <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12z" />
                    </svg>
                    {messagingId === t.id ? 'Opening…' : `Message ${first}`}
                  </button>
                </div>
                {messageError?.id === t.id && (
                  <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)' }}>{messageError.text}</div>
                )}
                <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
              </article>
            )
          })}
        </div>
      )}

      <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>
        Posts disappear automatically after the tee time.
      </p>
      </div>
      </div>

      {reporting && (
        <ReportDialog
          reporterId={userId}
          targetType="tee_time"
          targetId={reporting.id}
          reportedUserId={reporting.host_id}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); reload() }}
        />
      )}

      {blocking && (
        <BlockConfirmDialog
          blockerId={userId}
          blockedId={blocking.host_id}
          name={firstName(blocking.host_name)}
          onClose={() => setBlocking(null)}
          onDone={() => { setBlocking(null); reload() }}
        />
      )}
    </div>
  )
}

const menuItem: React.CSSProperties = {
  display: 'block', width: '100%', textAlign: 'left',
  minHeight: 44, padding: '0 14px',
  background: 'none', border: 'none',
  fontSize: 14, color: 'var(--color-mgp-ink)',
  cursor: 'pointer', fontFamily: 'inherit',
}
