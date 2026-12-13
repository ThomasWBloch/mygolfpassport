'use client'

import { useState } from 'react'
import { createBrowserClient } from '@supabase/ssr'
import {
  overlayStyle, sheetStyle, sheetTitleStyle, primaryButtonStyle, secondaryButtonStyle,
} from '@/components/ReportDialog'

/**
 * BlockConfirmDialog — block a user (docs/OPEN_TEE_TIMES_SPEC.md §3e).
 * Writes public.user_blocks; the DB enforces the effects (no tee times
 * either way, no new conversations or messages either way).
 */
export default function BlockConfirmDialog({
  blockerId,
  blockedId,
  name,
  onClose,
  onDone,
}: {
  blockerId: string
  blockedId: string
  name: string
  onClose: () => void
  onDone: () => void
}) {
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))
  const [blocking, setBlocking] = useState(false)
  const [error, setError] = useState('')

  async function block() {
    setBlocking(true)
    setError('')
    const { error: err } = await supabase
      .from('user_blocks')
      .insert({ blocker_id: blockerId, blocked_id: blockedId })
    setBlocking(false)
    // 23505 = already blocked — same outcome.
    if (err && err.code !== '23505') {
      setError('Could not block this person. Please try again.')
      return
    }
    onDone()
  }

  return (
    <div style={overlayStyle} role="dialog" aria-modal="true" aria-labelledby="block-title">
      <div style={sheetStyle}>
        <div id="block-title" style={sheetTitleStyle}>Block {name}?</div>
        <div style={{ fontSize: 14, color: 'var(--color-mgp-ink-2)', textAlign: 'center', lineHeight: 1.6 }}>
          You won&apos;t see each other&apos;s tee times and can&apos;t message each other.
        </div>
        {error && (
          <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)', textAlign: 'center' }}>{error}</div>
        )}
        <button
          type="button"
          onClick={block}
          disabled={blocking}
          style={{
            ...primaryButtonStyle,
            background: 'var(--color-mgp-danger)',
            cursor: blocking ? 'not-allowed' : 'pointer',
            opacity: blocking ? 0.7 : 1,
          }}
        >
          {blocking ? 'Blocking…' : 'Block'}
        </button>
        <button type="button" onClick={onClose} style={secondaryButtonStyle}>Cancel</button>
      </div>
    </div>
  )
}
