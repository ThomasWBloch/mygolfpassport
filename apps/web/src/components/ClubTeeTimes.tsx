import Link from 'next/link'
import MessageHostButton from '@/components/MessageHostButton'
import TeeTimeComments from '@/components/TeeTimeComments'
import {
  type TeeTimeRow,
  firstName, formatTeeDate, formatTeeTime, teeDateStamp,
} from '@/lib/tee-times'

/**
 * "Open tee times" section on the club page (docs/OPEN_TEE_TIMES_SPEC.md §3d).
 * Rows come from open_tee_times(p_club, p_country, p_sort => 'soon',
 * p_limit => 5) — RLS decides what the viewer sees. When there is nothing to
 * show, only a one-line note and the post button remain.
 */
export default function ClubTeeTimes({
  rows,
  postCourseId,
  userId,
}: {
  rows: TeeTimeRow[]
  postCourseId: string
  userId: string
}) {
  // The RPC also returns the viewer's own closed posts; the club page only
  // lists open ones.
  const open = rows.filter(t => t.status === 'open')

  const postButton = (
    <Link
      href={`/tee-times/new?course=${postCourseId}`}
      style={{
        flex: '1 1 auto',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        minHeight: 44, padding: '0 14px',
        background: 'var(--color-mgp-cover)',
        color: 'var(--color-mgp-ink-inv)',
        borderRadius: 4,
        fontSize: 14, fontWeight: 600,
        textDecoration: 'none',
      }}
    >
      + Post a tee time here
    </Link>
  )

  if (open.length === 0) {
    return (
      <div style={{
        background: 'var(--color-mgp-paper)',
        border: '0.5px solid var(--color-mgp-border)',
        borderRadius: 8,
        padding: '12px 16px',
        display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10,
      }}>
        <span style={{ fontSize: 14, color: 'var(--color-mgp-ink-2)' }}>No open tee times here yet</span>
        <div style={{ display: 'flex' }}>{postButton}</div>
      </div>
    )
  }

  return (
    <section aria-labelledby="club-tt-h" style={{
      background: 'var(--color-mgp-paper)',
      border: '1.5px solid var(--color-mgp-gold)',
      borderRadius: 8,
      boxShadow: '0 2px 6px rgba(31,58,46,0.08)',
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 16px 10px' }}>
        <h2 id="club-tt-h" style={{
          margin: 0,
          fontFamily: 'var(--font-mgp-display)',
          fontSize: 22, fontWeight: 500,
          color: 'var(--color-mgp-ink)',
        }}>
          Open tee times
        </h2>
        <span style={{
          background: 'var(--color-mgp-gold)',
          color: 'var(--color-mgp-cover-ink)',
          fontSize: 12, fontWeight: 700,
          minWidth: 22, height: 22, borderRadius: 11, padding: '0 6px',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        }}>
          {open.length}
        </span>
      </div>

      {open.map(t => {
        const stamp = teeDateStamp(t.tee_date)
        const name = t.host_name?.trim() || 'Golfer'
        return (
          <div key={t.id} style={{
            padding: '12px 16px',
            borderTop: '0.5px solid var(--color-mgp-border-faint)',
            display: 'flex', flexDirection: 'column', gap: 8,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span aria-hidden style={{
                flex: '0 0 46px', height: 54,
                border: '2px solid var(--color-mgp-cover)',
                color: 'var(--color-mgp-cover)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                transform: 'rotate(-4deg)',
              }}>
                <span style={stampSmall}>{stamp.day}</span>
                <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 22, fontWeight: 600, lineHeight: 1 }}>{stamp.date}</span>
                <span style={stampSmall}>{stamp.month}</span>
              </span>
              <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--color-mgp-ink)' }}>
                  {formatTeeDate(t.tee_date)} · {formatTeeTime(t.tee_time)}
                </span>
                <span style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)' }}>
                  {t.is_own ? 'Your post' : name}
                  {!t.is_own && t.host_handicap != null ? ` · HCP ${t.host_handicap}` : ''}
                </span>
              </span>
              <span style={{
                background: 'var(--color-mgp-cream-cool)',
                fontSize: 12, fontWeight: 600,
                padding: '4px 8px', borderRadius: 4,
                color: 'var(--color-mgp-ink)', whiteSpace: 'nowrap',
              }}>
                {t.open_spots === 1 ? '1 spot' : `${t.open_spots} spots`}
              </span>
            </div>
            {t.message && (
              <p style={{
                margin: 0, fontSize: 14, lineHeight: 1.45, fontStyle: 'italic',
                color: 'var(--color-mgp-ink-2)',
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical',
                overflow: 'hidden', overflowWrap: 'anywhere',
              }}>
                &ldquo;{t.message}&rdquo;
              </p>
            )}
            {!t.is_own && <MessageHostButton hostId={t.host_id} firstName={firstName(t.host_name)} />}
            <TeeTimeComments teeTimeId={t.id} hostId={t.host_id} userId={userId} />
          </div>
        )
      })}

      <div style={{
        display: 'flex', flexWrap: 'wrap', gap: 8,
        padding: '12px 16px 14px',
        borderTop: '0.5px solid var(--color-mgp-border-faint)',
      }}>
        {postButton}
        <Link href="/social?tab=teetimes" style={{
          display: 'flex', alignItems: 'center',
          minHeight: 44, padding: '0 10px',
          fontSize: 14, fontWeight: 600,
          color: 'var(--color-mgp-cover)',
        }}>
          All open tee times →
        </Link>
      </div>
    </section>
  )
}

const stampSmall: React.CSSProperties = {
  fontFamily: 'var(--font-mgp-stamp)',
  fontWeight: 600,
  fontSize: 8,
  letterSpacing: 1.5,
  textTransform: 'uppercase',
}
