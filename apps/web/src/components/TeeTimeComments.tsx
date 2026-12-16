'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { createBrowserClient } from '@supabase/ssr'
import ReportDialog from '@/components/ReportDialog'
import { computeInitials } from '@/lib/initials'

/**
 * Comments on a tee-time post (supabase/migrations/20261216100000_tee_time_comments.sql).
 *
 * Sits at the bottom of a tee-time card. Collapsed it shows "Comments · N"
 * and the latest comment; opened it lists them all with a write box.
 * RLS decides everything: who can read and write (whoever can see the post),
 * who can delete (author or host), and hides blocked / reported comments.
 * Writing needs the Community Guidelines accepted once — asked inline the
 * first time, as on the post form.
 */

type Comment = {
  id: string
  author_id: string
  body: string
  created_at: string
  author: { full_name: string | null; avatar_url: string | null } | null
}

const MAX_BODY = 500

export default function TeeTimeComments({
  teeTimeId,
  hostId,
  userId,
}: {
  teeTimeId: string
  hostId: string
  userId: string
}) {
  const [supabase] = useState(() => createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  ))

  const [comments, setComments] = useState<Comment[] | null>(null)
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState('')
  const [posting, setPosting] = useState(false)
  const [error, setError] = useState('')
  const [needsGuidelines, setNeedsGuidelines] = useState<boolean | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [reporting, setReporting] = useState<Comment | null>(null)

  const isHost = hostId === userId

  const load = useCallback(async () => {
    const { data, error: err } = await supabase
      .from('tee_time_comments')
      .select('id, author_id, body, created_at, author:profiles!tee_time_comments_author_id_fkey(full_name, avatar_url)')
      .eq('tee_time_id', teeTimeId)
      .order('created_at', { ascending: true })
      .limit(200)
    if (err) { setComments([]); return }
    setComments((data ?? []) as unknown as Comment[])
  }, [supabase, teeTimeId])

  useEffect(() => { load() }, [load])

  // Guidelines are only checked once the thread is opened.
  useEffect(() => {
    if (!open || needsGuidelines !== null) return
    supabase
      .from('profile_details')
      .select('guidelines_accepted_at')
      .eq('user_id', userId)
      .maybeSingle()
      .then(({ data }) => setNeedsGuidelines(!data?.guidelines_accepted_at))
  }, [open, needsGuidelines, supabase, userId])

  const trimmed = body.trim()
  const canPost = trimmed.length > 0 && trimmed.length <= MAX_BODY && !posting
    && needsGuidelines !== null && (!needsGuidelines || agreed)

  async function post(e: React.FormEvent) {
    e.preventDefault()
    if (!canPost) return
    setPosting(true)
    setError('')

    if (needsGuidelines) {
      const { error: gErr } = await supabase
        .from('profile_details')
        .upsert({ user_id: userId, guidelines_accepted_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (gErr) {
        setPosting(false)
        setError('Could not save your agreement to the Community Guidelines. Please try again.')
        return
      }
      setNeedsGuidelines(false)
    }

    const { error: err } = await supabase
      .from('tee_time_comments')
      .insert({ tee_time_id: teeTimeId, author_id: userId, body: trimmed })
    setPosting(false)
    if (err) {
      setError(err.message?.includes('tee_time_comment_rate_limit')
        ? 'You’ve written a lot of comments in the last hour. Try again a bit later.'
        : 'Could not post your comment. Please try again.')
      return
    }
    setBody('')
    load()
  }

  async function remove(id: string) {
    setError('')
    const { error: err } = await supabase.from('tee_time_comments').delete().eq('id', id)
    setConfirmDelete(null)
    if (err) { setError('Could not delete the comment. Please try again.'); return }
    load()
  }

  const count = comments?.length ?? 0
  const latest = count > 0 ? comments![count - 1] : null

  return (
    <div style={{
      borderTop: '1px solid var(--color-mgp-border-faint)',
      paddingTop: 10,
      display: 'flex', flexDirection: 'column', gap: 10,
    }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
        style={{
          alignSelf: 'flex-start',
          display: 'inline-flex', alignItems: 'center', gap: 6,
          minHeight: 36, padding: '0 2px',
          background: 'none', border: 'none', cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
          color: 'var(--color-mgp-cover)',
        }}
      >
        <svg aria-hidden width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 5h16v11H9l-5 4z" />
        </svg>
        {count === 0 ? (open ? 'Comments' : 'Write a comment') : `Comments · ${count}`}
        <svg aria-hidden width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: open ? 'rotate(180deg)' : undefined }}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {/* Collapsed: the latest comment as a teaser */}
      {!open && latest && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          style={{
            textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 14, lineHeight: 1.4, color: 'var(--color-mgp-ink-2)',
            display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
            overflowWrap: 'anywhere',
          }}
        >
          <strong style={{ color: 'var(--color-mgp-ink)' }}>{firstOf(latest.author?.full_name)}</strong>{' '}
          {latest.body}
        </button>
      )}

      {open && (
        <>
          {comments === null && (
            <div style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>Loading comments…</div>
          )}

          {comments?.map(c => {
            const name = c.author?.full_name?.trim() || 'Golfer'
            const mine = c.author_id === userId
            return (
              <div key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                {c.author?.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.author.avatar_url} alt="" width={30} height={30} style={{ flex: '0 0 30px', width: 30, height: 30, borderRadius: '50%', objectFit: 'cover' }} />
                ) : (
                  <span aria-hidden style={{
                    flex: '0 0 30px', width: 30, height: 30, borderRadius: '50%',
                    background: 'var(--color-mgp-cover)', color: 'var(--color-mgp-gold)',
                    fontSize: 11, fontWeight: 700,
                    display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  }}>
                    {computeInitials(name)}
                  </span>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 13, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                    <Link href={`/profile/${c.author_id}`} style={{ fontWeight: 700, color: 'var(--color-mgp-ink)', textDecoration: 'none' }}>
                      {name}
                    </Link>
                    {c.author_id === hostId && (
                      <span style={{
                        fontFamily: 'var(--font-mgp-stamp)', fontSize: 9, fontWeight: 600, letterSpacing: 1.5,
                        textTransform: 'uppercase', color: 'var(--color-mgp-cover)',
                        border: '1px solid var(--color-mgp-cover)', padding: '1px 5px',
                      }}>
                        Host
                      </span>
                    )}
                    <span style={{ color: 'var(--color-mgp-ink-3)' }}>· {shortAgo(c.created_at)}</span>
                  </div>
                  <div style={{ fontSize: 14, lineHeight: 1.45, color: 'var(--color-mgp-ink)', marginTop: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {c.body}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                    {confirmDelete === c.id ? (
                      <>
                        <span style={{ fontSize: 12, color: 'var(--color-mgp-ink-2)' }}>Delete this comment?</span>
                        <button type="button" onClick={() => remove(c.id)} style={{ ...linkButton, color: 'var(--color-mgp-danger)' }}>Delete</button>
                        <button type="button" onClick={() => setConfirmDelete(null)} style={linkButton}>Cancel</button>
                      </>
                    ) : (
                      <>
                        {(mine || isHost) && (
                          <button type="button" onClick={() => setConfirmDelete(c.id)} style={linkButton}>Delete</button>
                        )}
                        {!mine && (
                          <button type="button" onClick={() => setReporting(c)} style={linkButton}>Report</button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            )
          })}

          <form onSubmit={post} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {needsGuidelines && (
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 13, color: 'var(--color-mgp-ink)', lineHeight: 1.4, cursor: 'pointer' }}>
                <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} style={{ marginTop: 2, width: 16, height: 16 }} />
                <span>
                  I agree to the{' '}
                  <a href="/legal/community-guidelines" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--color-mgp-cover)', fontWeight: 600 }}>
                    Community Guidelines
                  </a>
                </span>
              </label>
            )}
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label htmlFor={`ttc-${teeTimeId}`} style={srOnly}>Write a comment</label>
              <input
                id={`ttc-${teeTimeId}`}
                value={body}
                maxLength={MAX_BODY}
                onChange={e => setBody(e.target.value)}
                placeholder="Write a comment…"
                autoComplete="off"
                style={{
                  flex: 1, minWidth: 0, minHeight: 44, padding: '0 16px', boxSizing: 'border-box',
                  border: '1px solid var(--color-mgp-border)', borderRadius: 22,
                  background: 'var(--color-mgp-cream-warm)',
                  fontFamily: 'inherit', fontSize: 14, color: 'var(--color-mgp-ink)',
                }}
              />
              <button
                type="submit"
                disabled={!canPost}
                style={{
                  minHeight: 44, padding: '0 18px', borderRadius: 22, border: 'none',
                  background: 'var(--color-mgp-cover)', color: 'var(--color-mgp-ink-inv)',
                  fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
                  cursor: canPost ? 'pointer' : 'not-allowed', opacity: canPost ? 1 : 0.5,
                }}
              >
                {posting ? 'Posting…' : 'Post'}
              </button>
            </div>
          </form>
        </>
      )}

      {error && <div style={{ fontSize: 13, color: 'var(--color-mgp-danger)' }}>{error}</div>}

      {reporting && (
        <ReportDialog
          reporterId={userId}
          targetType="tee_time_comment"
          targetId={reporting.id}
          reportedUserId={reporting.author_id}
          onClose={() => setReporting(null)}
          onDone={() => { setReporting(null); load() }}
        />
      )}
    </div>
  )
}

function firstOf(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || 'Golfer'
}

function shortAgo(iso: string) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (min < 1) return 'now'
  if (min < 60) return `${min} min`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} h`
  const d = Math.floor(hr / 24)
  return `${d} d`
}

const linkButton: React.CSSProperties = {
  minHeight: 28, padding: '0 6px',
  background: 'none', border: 'none', cursor: 'pointer',
  fontFamily: 'inherit', fontSize: 12, fontWeight: 600,
  color: 'var(--color-mgp-ink-3)',
}

const srOnly: React.CSSProperties = {
  position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap',
}
