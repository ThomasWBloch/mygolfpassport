'use client'

import { useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'

/**
 * ReportDialog — report a tee time, a user or a message
 * (docs/OPEN_TEE_TIMES_SPEC.md §3e). Writes public.content_reports; an
 * insert trigger pushes the founders. A tee time the caller reported
 * disappears for them immediately (RLS), so callers refresh in onDone.
 */

type TargetType = 'tee_time' | 'user' | 'message' | 'tee_time_comment'

const REASONS: { value: string; label: string }[] = [
  { value: 'spam', label: 'Spam' },
  { value: 'offensive', label: 'Offensive' },
  { value: 'harassment', label: 'Harassment' },
  { value: 'unsafe', label: 'Unsafe' },
  { value: 'other', label: 'Other' },
]

const TITLES: Record<TargetType, string> = {
  tee_time: 'Report post',
  user: 'Report user',
  message: 'Report message',
  tee_time_comment: 'Report comment',
}

const MAX_DETAILS = 500

export const overlayStyle: React.CSSProperties = {
  position: 'fixed', inset: 0,
  background: 'rgba(15,37,25,0.55)',
  display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
  zIndex: 9999, padding: 16,
}

export const sheetStyle: React.CSSProperties = {
  background: 'var(--color-mgp-paper)',
  borderRadius: 20, padding: 24, width: '100%', maxWidth: 440,
  display: 'flex', flexDirection: 'column', gap: 14,
  border: '1px solid var(--color-mgp-border)',
  fontFamily: 'var(--font-mgp-body)',
}

export const sheetTitleStyle: React.CSSProperties = {
  fontFamily: 'var(--font-mgp-display)',
  fontSize: 22, fontWeight: 500,
  color: 'var(--color-mgp-ink)', textAlign: 'center',
  letterSpacing: -0.3,
}

export const primaryButtonStyle: React.CSSProperties = {
  background: 'var(--color-mgp-cover)',
  color: 'var(--color-mgp-ink-inv)',
  border: 'none', borderRadius: 12, padding: 14,
  fontFamily: 'var(--font-mgp-stamp)',
  fontSize: 13, letterSpacing: 1.5,
  textTransform: 'uppercase',
  fontWeight: 700,
  cursor: 'pointer',
}

export const secondaryButtonStyle: React.CSSProperties = {
  background: 'var(--color-mgp-cream-warm)',
  color: 'var(--color-mgp-ink)',
  border: '1px solid var(--color-mgp-border)',
  borderRadius: 12, padding: 14,
  fontSize: 15, fontWeight: 600, cursor: 'pointer',
}

export default function ReportDialog({
  reporterId,
  targetType,
  targetId,
  reportedUserId,
  onClose,
  onDone,
}: {
  reporterId: string
  targetType: TargetType
  targetId: string
  reportedUserId: string | null
  onClose: () => void
  onDone: () => void
}) {
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit() {
    if (!reason) return
    setSending(true)
    setError('')
    const { error: err } = await supabase.from('content_reports').insert({
      reporter_id: reporterId,
      target_type: targetType,
      target_id: targetId,
      reported_user_id: reportedUserId,
      reason,
      details: details.trim() || null,
    })
    setSending(false)
    // 23505 = already reported this target — same outcome for the user.
    if (err && err.code !== '23505') {
      setError('Could not send the report. Please try again.')
      return
    }
    setSent(true)
  }

  if (sent) {
    return (
      <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="report-done-title">
        <div style={sheetStyle}>
          <div id="report-done-title" style={sheetTitleStyle}>Report sent</div>
          <div style={{ fontSize: 14, color: 'var(--color-mgp-ink-2)', textAlign: 'center', lineHeight: 1.6 }}>
            Thanks — we&apos;ll review this within 24 hours.
          </div>
          <button type="button" onClick={onDone} style={primaryButtonStyle}>Done</button>
        </div>
      </div>
    )
  }

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="report-title">
      <div style={sheetStyle}>
        <div id="report-title" style={sheetTitleStyle}>{TITLES[targetType]}</div>

        <fieldset style={{ border: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <legend style={{
            fontFamily: 'var(--font-mgp-stamp)', fontSize: 10, letterSpacing: 1.5,
            textTransform: 'uppercase', color: 'var(--color-mgp-ink-3)', marginBottom: 6,
          }}>
            Reason
          </legend>
          {REASONS.map(r => (
            <label key={r.value} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              minHeight: 44, padding: '0 12px',
              border: `1px solid ${reason === r.value ? 'var(--color-mgp-cover)' : 'var(--color-mgp-border)'}`,
              borderRadius: 8,
              background: reason === r.value ? 'var(--color-mgp-cream-warm)' : 'transparent',
              fontSize: 15, color: 'var(--color-mgp-ink)', cursor: 'pointer',
            }}>
              <input
                type="radio"
                name="report-reason"
                value={r.value}
                checked={reason === r.value}
                onChange={() => setReason(r.value)}
              />
              {r.label}
            </label>
          ))}
        </fieldset>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="report-details" style={{
            fontFamily: 'var(--font-mgp-stamp)', fontSize: 10, letterSpacing: 1.5,
            textTransform: 'uppercase', color: 'var(--color-mgp-ink-3)',
          }}>
            Details (optional)
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={MAX_DETAILS}
            value={details}
            onChange={e => setDetails(e.target.value)}
            style={{
              resize: 'vertical', boxSizing: 'border-box', width: '100%',
              padding: '10px 12px', borderRadius: 8,
              border: '1px solid var(--color-mgp-border)',
              background: 'var(--color-mgp-cream-warm)',
              color: 'var(--color-mgp-ink)', fontSize: 14, fontFamily: 'inherit',
            }}
          />
          <span style={{ alignSelf: 'flex-end', fontSize: 12, color: 'var(--color-mgp-ink-3)' }}>
            {details.length}/{MAX_DETAILS}
          </span>
        </div>

        {error && (
          <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)', textAlign: 'center' }}>{error}</div>
        )}

        <button
          type="button"
          onClick={submit}
          disabled={!reason || sending}
          style={{
            ...primaryButtonStyle,
            cursor: !reason || sending ? 'not-allowed' : 'pointer',
            opacity: !reason || sending ? 0.6 : 1,
          }}
        >
          {sending ? 'Sending…' : 'Send report'}
        </button>
        <button type="button" onClick={onClose} style={secondaryButtonStyle}>Cancel</button>
      </div>
    </div>
  )
}
