'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createBrowserClient } from '@supabase/ssr'
import ReportDialog from '@/components/ReportDialog'
import BlockConfirmDialog from '@/components/BlockConfirmDialog'

/**
 * ⋯ overflow with Report / Block / Unblock for another user
 * (docs/OPEN_TEE_TIMES_SPEC.md §3e). Used on the public profile and in a
 * message thread. The DB enforces what a block does; this only writes
 * content_reports / user_blocks and refreshes the page.
 */
export default function UserSafetyMenu({
  viewerId,
  targetId,
  name,
  blockedByMe,
  reportLabel,
  blockLabel,
  allowUnblock = false,
  tone = 'light',
  onBlockedChange,
}: {
  viewerId: string
  targetId: string
  /** Display name used in "Block {name}?". */
  name: string
  /** The viewer has blocked this user (own user_blocks row). */
  blockedByMe: boolean
  reportLabel: string
  blockLabel: string
  /** Show "Unblock user" when already blocked (profile only). */
  allowUnblock?: boolean
  /** 'dark' for use on the cover-green bar. */
  tone?: 'light' | 'dark'
  onBlockedChange?: (blocked: boolean) => void
}) {
  const router = useRouter()
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))
  const [open, setOpen] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const [unblocking, setUnblocking] = useState(false)
  const [error, setError] = useState('')
  const wrapRef = useRef<HTMLDivElement>(null)

  // Close the menu on outside click / Escape.
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  async function unblock() {
    setOpen(false)
    setUnblocking(true)
    setError('')
    const { error: err } = await supabase
      .from('user_blocks')
      .delete()
      .eq('blocker_id', viewerId)
      .eq('blocked_id', targetId)
    setUnblocking(false)
    if (err) { setError('Could not unblock. Please try again.'); return }
    onBlockedChange?.(false)
    router.refresh()
  }

  const dark = tone === 'dark'

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end' }}>
      <button
        type="button"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={unblocking}
        onClick={() => setOpen(o => !o)}
        style={{
          width: 44, height: 44, borderRadius: 22,
          background: 'transparent', border: 'none', cursor: 'pointer',
          color: dark ? 'var(--color-mgp-ink-inv)' : 'var(--color-mgp-ink-3)',
          fontSize: 22, lineHeight: 1,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}
      >
        ⋯
      </button>
      {open && (
        <div role="menu" style={{
          position: 'absolute', top: 44, right: 0, zIndex: 50,
          minWidth: 180,
          background: 'var(--color-mgp-paper)',
          border: '1px solid var(--color-mgp-border)',
          borderRadius: 8,
          boxShadow: '0 4px 16px rgba(31,58,46,0.12)',
          overflow: 'hidden',
          fontFamily: 'var(--font-mgp-body)',
        }}>
          <button role="menuitem" type="button" onClick={() => { setOpen(false); setReporting(true) }} style={menuItem}>
            {reportLabel}
          </button>
          {blockedByMe ? (
            allowUnblock && (
              <button role="menuitem" type="button" onClick={unblock} style={{ ...menuItem, borderTop: '1px solid var(--color-mgp-border-faint)' }}>
                Unblock user
              </button>
            )
          ) : (
            <button role="menuitem" type="button" onClick={() => { setOpen(false); setBlocking(true) }} style={{ ...menuItem, color: 'var(--color-mgp-danger)', borderTop: '1px solid var(--color-mgp-border-faint)' }}>
              {blockLabel}
            </button>
          )}
        </div>
      )}
      {error && (
        <span style={{ fontSize: 13, color: 'var(--color-mgp-danger)', marginTop: 4 }}>{error}</span>
      )}

      {reporting && (
        <ReportDialog
          reporterId={viewerId}
          targetType="user"
          targetId={targetId}
          reportedUserId={targetId}
          onClose={() => setReporting(false)}
          onDone={() => setReporting(false)}
        />
      )}
      {blocking && (
        <BlockConfirmDialog
          blockerId={viewerId}
          blockedId={targetId}
          name={name}
          onClose={() => setBlocking(false)}
          onDone={() => {
            setBlocking(false)
            onBlockedChange?.(true)
            router.refresh()
          }}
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
  whiteSpace: 'nowrap',
}
