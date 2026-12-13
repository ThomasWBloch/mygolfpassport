'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * "Message [first name]" for a tee-time host — find-or-create the 1:1
 * conversation via /api/conversations, then open the thread. The DB lets a
 * user start a conversation with someone who has an open tee time they can
 * see (docs/OPEN_TEE_TIMES_SPEC.md §2, Messaging change).
 */
export default function MessageHostButton({ hostId, firstName }: { hostId: string; firstName: string }) {
  const router = useRouter()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(false)

  async function open() {
    setLoading(true)
    setError(false)
    try {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otherUserId: hostId }),
      })
      const data = await res.json().catch(() => ({}))
      if (data.conversationId) {
        router.push(`/messages/${data.conversationId}`)
        return
      }
      setError(true)
    } catch {
      setError(true)
    }
    setLoading(false)
  }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
      <button
        type="button"
        onClick={open}
        disabled={loading}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6,
          minHeight: 44, padding: '0 14px',
          background: 'transparent',
          border: '1.5px solid var(--color-mgp-cover)',
          borderRadius: 4,
          color: 'var(--color-mgp-cover)',
          fontSize: 14, fontWeight: 600, fontFamily: 'inherit',
          cursor: loading ? 'not-allowed' : 'pointer',
          opacity: loading ? 0.6 : 1,
          whiteSpace: 'nowrap',
        }}
      >
        <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M21 12a8 8 0 0 1-11.5 7.2L4 21l1.8-5.5A8 8 0 1 1 21 12z" />
        </svg>
        {loading ? 'Opening…' : `Message ${firstName}`}
      </button>
      {error && (
        <span style={{ fontSize: 13, color: 'var(--color-mgp-danger)' }}>Could not open a conversation.</span>
      )}
    </span>
  )
}
