'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import CourseBrowser from '@/components/CourseBrowser'
import type { CourseRow, CountryOption } from '@/components/CourseBrowser'
import { isGenericCourseName } from '@/lib/course-display'
import {
  TEE_TIME_MAX_DAYS_AHEAD, TEE_TIME_MAX_MESSAGE, TEE_TIMES_PUBLIC_ENABLED,
  addDays, formatTeeDate, localToday,
} from '@/lib/tee-times'

/**
 * TeeTimeForm — post or edit a tee time (docs/OPEN_TEE_TIMES_SPEC.md §3c).
 * Create goes through create_tee_time() (post + selected friends in one
 * transaction, so the push reaches only them); edit updates the row and then
 * set_tee_time_audience(). RLS enforces profile, guidelines, 18+ for
 * "Everyone", the date window, ownership and friends-only audiences; a
 * trigger enforces the 5-per-24h rate limit.
 */

export type TeeTimeFormCourse = {
  id: string
  name: string
  club: string | null
  country: string | null
  flag: string | null
}

export type TeeTimeFormInitial = {
  id: string
  course: TeeTimeFormCourse
  teeDate: string
  teeTime: string // 'HH:MM'
  openSpots: number
  visibility: 'friends' | 'public'
  message: string
  /** Selected friends; empty = all friends. */
  audience: string[]
}

export type TeeTimeFormFriend = { id: string; name: string }

const RATE_LIMIT_COPY = "You've posted 5 tee times in the last 24 hours. Try again later."
const OVERVIEW_HREF = '/social?tab=teetimes'

const eyebrow: React.CSSProperties = {
  fontFamily: 'var(--font-mgp-stamp)',
  fontWeight: 600,
  fontSize: 10,
  letterSpacing: 1.5,
  textTransform: 'uppercase',
  color: 'var(--color-mgp-ink-3)',
}

const textButton: React.CSSProperties = {
  background: 'none', border: 'none', padding: 0,
  minHeight: 32,
  fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
  color: 'var(--color-mgp-cover)',
  textDecoration: 'underline',
  cursor: 'pointer',
}

const field: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  minHeight: 46,
  padding: '0 12px',
  background: 'var(--color-mgp-paper)',
  border: '1px solid var(--color-mgp-border-strong)',
  borderRadius: 6,
  color: 'var(--color-mgp-ink)',
  fontSize: 15,
  fontWeight: 600,
  fontFamily: 'inherit',
}

export default function TeeTimeForm({
  userId,
  isAdult,
  guidelinesAccepted,
  initial,
  friends,
  prefilledCourse,
  countries,
  hiddenIds,
  userHomeCountry,
  courseCount,
  homeCourses,
}: {
  userId: string
  isAdult: boolean
  guidelinesAccepted: boolean
  initial: TeeTimeFormInitial | null
  friends: TeeTimeFormFriend[]
  prefilledCourse: TeeTimeFormCourse | null
  countries: CountryOption[]
  hiddenIds: string[]
  userHomeCountry: string | null
  courseCount: number
  /** Courses of the user's home club, offered first in the course picker. */
  homeCourses: CourseRow[]
}) {
  const router = useRouter()
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))
  const isEdit = initial != null

  const today = useMemo(() => localToday(), [])
  const maxDate = useMemo(() => addDays(today, TEE_TIME_MAX_DAYS_AHEAD), [today])

  const [course, setCourse] = useState<TeeTimeFormCourse | null>(initial?.course ?? prefilledCourse)
  const [picking, setPicking] = useState(course == null)
  const [teeDate, setTeeDate] = useState(initial?.teeDate ?? '')
  const [teeTime, setTeeTime] = useState(initial?.teeTime ?? '')
  const [spots, setSpots] = useState(initial?.openSpots ?? 2)
  const [visibility, setVisibility] = useState<'friends' | 'public'>(
    initial?.visibility ?? (TEE_TIMES_PUBLIC_ENABLED && isAdult ? 'public' : 'friends')
  )
  const [notify, setNotify] = useState(true)
  const [message, setMessage] = useState(initial?.message ?? '')
  const [agreed, setAgreed] = useState(false)
  // Chosen friends. Starts as everyone, or the saved selection when editing.
  const [selected, setSelected] = useState<Set<string>>(() => {
    const saved = (initial?.audience ?? []).filter(id => friends.some(f => f.id === id))
    return new Set(saved.length > 0 ? saved : friends.map(f => f.id))
  })

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const needsGuidelines = !isEdit && !guidelinesAccepted
  const dateValid = !!teeDate && teeDate >= today && teeDate <= maxDate
  const showFriendPicker = visibility === 'friends' && friends.length > 0
  // All checked = all friends (no audience saved, so later friends see it too).
  const narrowed = showFriendPicker && selected.size < friends.length
  const canSubmit = !!course && dateValid && !!teeTime && (!needsGuidelines || agreed) && !saving
    && (visibility === 'friends' || isAdult)
    && (!showFriendPicker || selected.size > 0)

  function toggleFriend(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function pickCourse(c: CourseRow) {
    setCourse({ id: c.id, name: c.name, club: c.club, country: c.country, flag: c.flag })
    setPicking(false)
  }

  async function submit() {
    if (!canSubmit || !course) return
    setSaving(true)
    setError('')

    if (needsGuidelines) {
      const { error: gErr } = await supabase
        .from('profile_details')
        .upsert({ user_id: userId, guidelines_accepted_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (gErr) {
        setSaving(false)
        setError('Could not save your agreement to the Community Guidelines. Please try again.')
        return
      }
    }

    const audience = narrowed ? [...selected] : null

    let err: { message?: string } | null = null
    if (isEdit) {
      const { error: updErr } = await supabase.from('tee_times').update({
        course_id: course.id,
        tee_date: teeDate,
        tee_time: teeTime,
        open_spots: spots,
        visibility,
        message: message.trim() || null,
      }).eq('id', initial!.id)
      err = updErr
      if (!err) {
        const { error: audErr } = await supabase.rpc('set_tee_time_audience', {
          p_tee_time_id: initial!.id,
          p_audience: audience,
        })
        err = audErr
      }
    } else {
      const { error: insErr } = await supabase.rpc('create_tee_time', {
        p_course_id: course.id,
        p_tee_date: teeDate,
        p_tee_time: teeTime,
        p_open_spots: spots,
        p_visibility: visibility,
        p_notify_friends: notify,
        p_message: message.trim() || null,
        p_audience: audience,
      })
      err = insErr
    }

    if (err) {
      setSaving(false)
      setError(
        (err.message ?? '').includes('tee_time_rate_limit')
          ? RATE_LIMIT_COPY
          : isEdit
            ? 'Could not save your changes. Please try again.'
            : 'Could not post your tee time. Please try again.'
      )
      return
    }

    router.push(OVERVIEW_HREF)
    router.refresh()
  }

  // ── Summary line under the button ─────────────────────────────────────────
  const summary = [
    visibility === 'public'
      ? 'Visible to everyone on MGP'
      : narrowed
        ? `Visible to ${selected.size} selected ${selected.size === 1 ? 'friend' : 'friends'}`
        : 'Visible to your friends only',
    !isEdit && notify ? (narrowed ? 'they get a push' : 'friends get a push') : null,
    dateValid ? `removed after ${formatTeeDate(teeDate)}` : null,
  ].filter(Boolean).join(' · ')

  const courseTitle = course ? (course.club ?? course.name) : ''
  const courseSub = course
    ? [course.club && course.club !== course.name && !isGenericCourseName(course.name) ? course.name : null, course.country]
        .filter(Boolean).join(' · ')
    : ''

  return (
    <div style={{
      background: 'var(--color-mgp-cream)',
      border: '1px solid var(--color-mgp-border)',
      borderRadius: 12,
      boxShadow: '0 16px 48px rgba(31,58,46,0.12)',
      overflow: 'hidden',
      fontFamily: 'var(--font-mgp-body)',
    }}>
      {/* Header */}
      <div style={{
        background: 'var(--color-mgp-cover)',
        color: 'var(--color-mgp-ink-inv)',
        padding: '18px 22px',
        borderBottom: '3px double var(--color-mgp-gold)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12,
      }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span style={{ ...eyebrow, color: 'var(--color-mgp-gold)' }}>{isEdit ? 'Edit post' : 'New post'}</span>
          <h1 style={{ margin: 0, fontFamily: 'var(--font-mgp-display)', fontSize: 28, fontWeight: 500, lineHeight: 1.1 }}>
            {isEdit ? 'Edit tee time' : 'Post a tee time'}
          </h1>
        </div>
        <Link href={OVERVIEW_HREF} aria-label="Close" style={{
          width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: 'var(--color-mgp-ink-inv)', textDecoration: 'none',
        }}>
          <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </Link>
      </div>

      <div style={{ padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 18 }}>

        {/* Course */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={eyebrow}>Course</span>
          {picking ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <CourseBrowser
                countries={countries}
                playedIds={[]}
                hiddenIds={hiddenIds}
                mode="log"
                onSelectCourse={pickCourse}
                userHomeCountry={userHomeCountry}
                courseCount={courseCount}
                selectLabel="Select"
                nearbyIncludePlayed
                homeCourses={homeCourses}
                hideIllustration
              />
              {course && (
                <button type="button" onClick={() => setPicking(false)} style={{
                  alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
                  fontSize: 13, fontWeight: 600, color: 'var(--color-mgp-cover)',
                  textDecoration: 'underline', cursor: 'pointer',
                }}>
                  Keep {courseTitle}
                </button>
              )}
            </div>
          ) : course && (
            <button type="button" onClick={() => setPicking(true)} style={{
              ...field,
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
              minHeight: 54, padding: '8px 14px', textAlign: 'left', cursor: 'pointer',
            }}>
              <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 18, fontWeight: 500 }}>
                  {course.flag && <span style={{ marginRight: 5 }}>{course.flag}</span>}
                  {courseTitle}
                </span>
                {courseSub && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--color-mgp-ink-3)' }}>{courseSub}</span>}
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, textDecoration: 'underline', flexShrink: 0 }}>Change</span>
            </button>
          )}
        </div>

        {/* Date · time · spots */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={eyebrow}>Date</span>
            <input type="date" value={teeDate} min={today} max={maxDate} onChange={e => setTeeDate(e.target.value)} style={field} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={eyebrow}>Tee time</span>
            <input type="time" value={teeTime} onChange={e => setTeeTime(e.target.value)} style={field} />
          </label>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span style={eyebrow} id="spots-label">Open spots</span>
            <div role="group" aria-labelledby="spots-label" style={{ ...field, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <button type="button" aria-label="Fewer spots" disabled={spots <= 1} onClick={() => setSpots(s => Math.max(1, s - 1))} style={stepperButton(spots <= 1)}>−</button>
              <span aria-live="polite" style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 22, fontWeight: 600 }}>{spots}</span>
              <button type="button" aria-label="More spots" disabled={spots >= 3} onClick={() => setSpots(s => Math.min(3, s + 1))} style={stepperButton(spots >= 3)}>+</button>
            </div>
          </div>
        </div>
        {teeDate && !dateValid && (
          <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)', marginTop: -10 }}>
            Pick a date between today and {formatTeeDate(maxDate)}.
          </div>
        )}

        {/* Who can see it — hidden while public posts are off (friends only) */}
        {TEE_TIMES_PUBLIC_ENABLED && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={eyebrow} id="vis-label">Who can see it</span>
          <div role="group" aria-labelledby="vis-label" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            {([
              ['friends', 'Friends', 'Only your golf buddies'],
              ['public', 'Everyone', 'All golfers on MGP, friends included'],
            ] as const).map(([v, label, sub]) => {
              const active = visibility === v
              const disabled = v === 'public' && !isAdult
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={active}
                  disabled={disabled}
                  onClick={() => setVisibility(v)}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4,
                    minHeight: 66, padding: '12px 14px', textAlign: 'left',
                    borderRadius: 6,
                    background: active ? 'var(--color-mgp-cover)' : 'var(--color-mgp-paper)',
                    color: active ? 'var(--color-mgp-ink-inv)' : 'var(--color-mgp-ink)',
                    border: `1.5px solid ${active ? 'var(--color-mgp-cover)' : 'var(--color-mgp-border-strong)'}`,
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    opacity: disabled ? 0.5 : 1,
                    fontFamily: 'inherit',
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: 700 }}>{label}</span>
                  <span style={{ fontSize: 13 }}>{sub}</span>
                </button>
              )
            })}
          </div>
          {!isAdult && (
            <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)', lineHeight: 1.4 }}>
              You need a birth year showing 18+ to post for everyone.{' '}
              <Link href="/profile/edit" style={{ color: 'var(--color-mgp-cover)', fontWeight: 600 }}>Add it in your profile</Link>
            </span>
          )}
        </div>
        )}

        {/* Choose friends — narrows who sees the post and who gets the push */}
        {showFriendPicker && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={eyebrow} id="friends-label">Choose friends</span>
              <span style={{ display: 'flex', gap: 14 }}>
                <button type="button" onClick={() => setSelected(new Set(friends.map(f => f.id)))} style={textButton}>
                  Select all
                </button>
                <button type="button" onClick={() => setSelected(new Set())} style={textButton}>
                  Clear
                </button>
              </span>
            </div>
            <div role="group" aria-labelledby="friends-label" style={{
              ...field,
              padding: '4px 0',
              maxHeight: 240,
              overflowY: 'auto',
              fontWeight: 500,
            }}>
              {friends.map(f => (
                <label key={f.id} style={{
                  display: 'flex', alignItems: 'center', gap: 10,
                  minHeight: 44, padding: '0 12px',
                  cursor: 'pointer',
                }}>
                  <input
                    type="checkbox"
                    checked={selected.has(f.id)}
                    onChange={() => toggleFriend(f.id)}
                    style={{ width: 18, height: 18, accentColor: 'var(--color-mgp-cover)', flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 15 }}>{f.name}</span>
                </label>
              ))}
            </div>
            <span style={{ fontSize: 13, color: selected.size === 0 ? 'var(--color-mgp-danger)' : 'var(--color-mgp-ink-3)' }}>
              {selected.size === 0
                ? 'Choose at least one friend.'
                : `${selected.size} of ${friends.length} selected`}
            </span>
          </div>
        )}

        {/* Notify — create only; edits never re-notify */}
        {!isEdit && (
          <button
            type="button"
            role="switch"
            aria-checked={notify}
            onClick={() => setNotify(n => !n)}
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
              minHeight: 54, padding: '8px 14px',
              background: 'var(--color-mgp-paper)',
              border: '1px solid var(--color-mgp-border)',
              borderRadius: 6,
              color: 'var(--color-mgp-ink)', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
            }}
          >
            <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 600 }}>Notify my friends</span>
              <span style={{ fontSize: 12, color: 'var(--color-mgp-ink-3)' }}>Sends them a push notification on their phone</span>
            </span>
            <span aria-hidden style={{
              flex: '0 0 auto', width: 46, height: 26, borderRadius: 13, position: 'relative',
              background: notify ? 'var(--color-mgp-cover)' : 'var(--color-mgp-border)',
              transition: 'background 0.2s',
            }}>
              <span style={{
                position: 'absolute', top: 3, left: notify ? 23 : 3,
                width: 20, height: 20, borderRadius: '50%',
                background: notify ? 'var(--color-mgp-gold)' : 'var(--color-mgp-paper)',
                transition: 'left 0.2s',
              }} />
            </span>
          </button>
        )}

        {/* Message */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tt-message" style={eyebrow}>Message</label>
          <textarea
            id="tt-message"
            rows={3}
            maxLength={TEE_TIME_MAX_MESSAGE}
            value={message}
            onChange={e => setMessage(e.target.value)}
            style={{ ...field, minHeight: 90, padding: '12px 14px', fontWeight: 400, fontSize: 14, lineHeight: 1.45, resize: 'vertical' }}
          />
          <span style={{ alignSelf: 'flex-end', fontSize: 12, color: 'var(--color-mgp-ink-3)' }}>
            {message.length}/{TEE_TIME_MAX_MESSAGE}
          </span>
        </div>

        {/* Community guidelines — first post only */}
        {needsGuidelines && (
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14, color: 'var(--color-mgp-ink)', lineHeight: 1.4, cursor: 'pointer' }}>
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18 }} />
            <span>
              I agree to the{' '}
              <a href="/legal/community-guidelines" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-mgp-cover)', fontWeight: 600 }}>
                Community Guidelines
              </a>
            </span>
          </label>
        )}
      </div>

      {/* Footer */}
      <div style={{
        padding: '16px 22px 20px',
        background: 'var(--color-mgp-paper)',
        borderTop: '1px solid var(--color-mgp-border)',
        display: 'flex', flexDirection: 'column', gap: 10,
      }}>
        {error && <div style={{ fontSize: 14, color: 'var(--color-mgp-danger)' }}>{error}</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          <Link href={OVERVIEW_HREF} style={{
            display: 'flex', alignItems: 'center', minHeight: 46, padding: '0 16px',
            fontSize: 14, fontWeight: 600, color: 'var(--color-mgp-cover)',
          }}>
            Cancel
          </Link>
          <button
            type="button"
            onClick={submit}
            disabled={!canSubmit}
            style={{
              display: 'flex', alignItems: 'center', minHeight: 46, padding: '0 20px',
              background: 'var(--color-mgp-cover)', color: 'var(--color-mgp-ink-inv)',
              border: 'none', borderBottom: '3px solid var(--color-mgp-gold)', borderRadius: 4,
              fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.55,
            }}
          >
            {saving ? (isEdit ? 'Saving…' : 'Posting…') : (isEdit ? 'Save changes' : 'Post tee time')}
          </button>
        </div>
        <span style={{ fontSize: 12, color: 'var(--color-mgp-ink-3)', textAlign: 'right' }}>{summary}</span>
      </div>
    </div>
  )
}

function stepperButton(disabled: boolean): React.CSSProperties {
  return {
    width: 44, height: 44,
    background: 'transparent', border: 'none',
    color: 'var(--color-mgp-cover)', fontSize: 20,
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.35 : 1,
  }
}
