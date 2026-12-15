'use client'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Fragment, Suspense, useEffect, useState } from 'react'

/**
 * Bottom navigation — Courses / Add / Social / You. "Add" is a button slot
 * (a gold circle) that opens a small menu: log a round, post a tee time, add
 * a friend (same as the mobile app). It used to start the log flow directly;
 * the menu makes tee times and friends findable from the one button
 * everybody already uses.
 *
 * Phase 1 of the S53 structural refactor: the 5-tab bar collapsed to 3 tabs
 * plus the add action. Routes /social, /you, /bucket-list don't exist yet —
 * Social currently aliases to /friends and You to /profile until Phase 2
 * adds the new routes.
 *
 * useSearchParams forces a Suspense boundary in the build, so the default
 * export wraps the inner component.
 *
 * Hidden on auth/onboarding routes (see ROUTES_WITHOUT_NAV) and on individual
 * chat threads. The bar stays visible across the whole /log flow.
 */

const ROUTES_WITHOUT_NAV = new Set<string>([
  '/welcome',
  '/beta',
  '/signin',
  '/signup',
  '/signup/check-email',
  '/auth/callback',
  '/login',
  '/forgot-password',
  '/reset-password',
  '/email-confirmed',
  '/onboarding',
  '/badge-demo',
])

type Tab = {
  href: string
  label: string
  matchPrefixes: string[]
  Icon: (props: { color: string }) => React.ReactElement
}

const TABS: Tab[] = [
  {
    // Courses tab links straight to the Atlas view. The home route ('/')
    // is intentionally NOT in matchPrefixes: on the home page no tab is
    // highlighted, since Home is its own surface, not the Courses scope.
    href: '/courses',
    label: 'Courses',
    matchPrefixes: ['/courses', '/clubs', '/map'],
    Icon: CoursesIcon,
  },
  {
    href: '/social',
    label: 'Social',
    matchPrefixes: ['/social', '/friends', '/leaderboard', '/messages'],
    Icon: SocialIcon,
  },
  {
    href: '/you',
    label: 'You',
    matchPrefixes: ['/you', '/profile', '/badges'],
    Icon: YouIcon,
  },
]

const isActive = (pathname: string, tab: Tab): boolean => {
  return tab.matchPrefixes.some((p) => {
    if (p === '/') return pathname === '/'
    return pathname === p || pathname.startsWith(p + '/')
  })
}

/** The signed-in user, for the row at the foot of the desktop side menu. */
export type NavUser = { name: string; initials: string; avatarUrl: string | null }

export default function BottomNav({ unreadCount = 0, me = null }: { unreadCount?: number; me?: NavUser | null }) {
  return (
    <Suspense fallback={null}>
      <BottomNavInner unreadCount={unreadCount} me={me} />
    </Suspense>
  )
}

function BottomNavInner({ unreadCount, me }: { unreadCount: number; me: NavUser | null }) {
  const pathname = usePathname() || '/'
  const searchParams = useSearchParams()
  const router = useRouter()
  // Which button opened the Add menu decides where it shows: rising from
  // the bottom bar (phones) or beside the side menu's Add button (desktop).
  const [addOpen, setAddOpen] = useState<false | 'bar' | 'side'>(false)

  useEffect(() => {
    if (!addOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAddOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [addOpen])

  const isChatThread = pathname.startsWith('/messages/') && pathname !== '/messages'
  const isInviteLanding = pathname.startsWith('/i/')
  const isLegalPage = pathname.startsWith('/legal/')
  if (ROUTES_WITHOUT_NAV.has(pathname) || isInviteLanding || isLegalPage) return null

  // Earlier we hid the tab-bar on /log?course= (the rating form) to avoid
  // competition with the in-page submit. That also stripped the nav from
  // the success screen, leaving no way out except browser-back. Now the
  // bar stays on across the whole /log flow.
  // Chat threads keep the whole phone screen for the conversation and its
  // input, so no bottom bar there; on desktop they get the side menu.
  const hideTabBar = isChatThread

  const addActions: AddAction[] = [
    {
      label: 'Log a round',
      Icon: FlagIcon,
      // Re-enter /log with a fresh ?t= so LogForm's success-screen state
      // resets when the user picks this from inside /log.
      href: () => (pathname === '/log' ? `/log?t=${Date.now()}` : '/log'),
    },
    { label: 'Post a tee time', Icon: CalendarIcon, href: () => '/tee-times/new' },
    { label: 'Add a friend', Icon: PersonPlusIcon, href: () => '/social?tab=friends' },
  ]

  const choose = (a: AddAction) => {
    setAddOpen(false)
    router.push(a.href())
  }

  return (
    <>
      <SideNav
        pathname={pathname}
        unreadCount={unreadCount}
        me={me}
        addOpen={addOpen === 'side'}
        onAdd={() => setAddOpen(o => (o === 'side' ? false : 'side'))}
      />
      {!hideTabBar && (
        <nav
          aria-label="Primary"
          className="mgp-bottom-nav"
          style={{
            position: 'fixed',
            bottom: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: '100%',
            maxWidth: 430,
            height: 72,
            background: 'var(--color-mgp-cover)',
            borderTop: '2px solid var(--color-mgp-gold)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-around',
            zIndex: 50,
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            boxShadow: '0 -4px 16px rgba(15, 37, 25, 0.4)',
          }}
        >
          {TABS.map((t, i) => (
            <Fragment key={t.href}>
              <NavItem
                tab={t}
                active={isActive(pathname, t)}
                showUnreadDot={t.label === 'Social' && unreadCount > 0}
              />
              {i === 0 && <AddButton open={addOpen === 'bar'} onClick={() => setAddOpen(o => (o === 'bar' ? false : 'bar'))} />}
            </Fragment>
          ))}
        </nav>
      )}
      {addOpen && (
        <AddMenu
          actions={addActions}
          placement={addOpen}
          onChoose={choose}
          onClose={() => setAddOpen(false)}
        />
      )}
    </>
  )
}

type AddAction = {
  label: string
  Icon: (props: { color: string }) => React.ReactElement
  href: () => string
}

/**
 * The Add menu. placement 'bar': a sheet rising from the tab bar, inside the
 * same 430px column. placement 'side': a box beside the side menu's Add
 * button (desktop).
 */
function AddMenu({
  actions,
  placement,
  onChoose,
  onClose,
}: {
  actions: AddAction[]
  placement: 'bar' | 'side'
  onChoose: (a: AddAction) => void
  onClose: () => void
}) {
  const position: React.CSSProperties = placement === 'side'
    ? { top: 84, left: 196, width: 340 }
    : {
        bottom: 'calc(72px + env(safe-area-inset-bottom, 0px) + 10px)',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'calc(100% - 24px)',
        maxWidth: 406,
      }
  return (
    <>
      <div
        aria-hidden
        onClick={onClose}
        style={{ position: 'fixed', inset: 0, background: 'rgba(15, 37, 25, 0.45)', zIndex: 49 }}
      />
      <div
        id="add-menu"
        role="menu"
        aria-label="Add"
        style={{
          position: 'fixed',
          ...position,
          background: 'var(--color-mgp-cream)',
          border: '1px solid var(--color-mgp-border)',
          borderRadius: 18,
          boxShadow: '0 8px 28px rgba(15, 37, 25, 0.3)',
          padding: '14px 14px 14px',
          zIndex: 51,
        }}
      >
        <div aria-hidden style={{
          fontFamily: 'var(--font-mgp-stamp)', fontSize: 11, fontWeight: 600,
          letterSpacing: 2.5, textTransform: 'uppercase', textAlign: 'center',
          color: 'var(--color-mgp-ink-3)', marginBottom: 10,
        }}>
          Add
        </div>
        <div style={{
          background: 'var(--color-mgp-paper)',
          border: '1px solid var(--color-mgp-border)',
          borderRadius: 14,
          overflow: 'hidden',
        }}>
          {actions.map((a, i) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              autoFocus={i === 0}
              onClick={() => onChoose(a)}
              style={{
                width: '100%',
                minHeight: 64,
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: 14,
                background: 'none',
                border: 'none',
                borderTop: i > 0 ? '1px solid var(--color-mgp-border-faint)' : 'none',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <span aria-hidden style={{
                width: 40, height: 40, borderRadius: '50%', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                background: 'var(--color-mgp-cream-warm)',
                border: '1px solid var(--color-mgp-gold)',
              }}>
                <a.Icon color="var(--color-mgp-cover)" />
              </span>
              <span style={{
                flex: 1,
                fontFamily: 'var(--font-mgp-display)',
                fontSize: 20, fontWeight: 500,
                color: 'var(--color-mgp-ink)',
              }}>
                {a.label}
              </span>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden style={{ color: 'var(--color-mgp-ink-3)', flexShrink: 0 }}>
                <path d="M9 5 L16 12 L9 19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}

function AddButton({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label="Add"
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls="add-menu"
      onClick={onClick}
      style={{
        flex: 1,
        background: 'none',
        border: 'none',
        padding: 0,
        cursor: 'pointer',
        color: 'var(--color-mgp-gold)',
        fontFamily: 'var(--font-mgp-stamp)',
        fontWeight: 600,
        fontSize: 11,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <span
        aria-hidden
        style={{
          width: 30,
          height: 30,
          borderRadius: '50%',
          background:
            'linear-gradient(180deg, var(--color-mgp-gold-light) 0%, var(--color-mgp-gold) 60%, var(--color-mgp-gold-dark) 100%)',
          color: 'var(--color-mgp-cover-ink)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 4 V20 M4 12 H20" stroke="currentColor" strokeWidth={4.5} strokeLinecap="round" />
        </svg>
      </span>
      <span style={{ marginTop: 4 }}>Add</span>
    </button>
  )
}

/**
 * Desktop side menu (≥1024px; hidden below by .mgp-side-nav in globals.css,
 * where the bottom bar takes over). Same tabs and Add menu as the bar. Its
 * presence on the page is also what widens the app shell — see DESKTOP
 * SHELL in globals.css.
 */
function SideNav({
  pathname,
  unreadCount,
  me,
  addOpen,
  onAdd,
}: {
  pathname: string
  unreadCount: number
  me: NavUser | null
  addOpen: boolean
  onAdd: () => void
}) {
  return (
    <nav aria-label="Primary" className="mgp-side-nav">
      <Link
        href="/"
        aria-label="My Golf Passport, home"
        style={{
          display: 'flex', alignItems: 'center', gap: 10,
          padding: '0 8px 22px', textDecoration: 'none',
        }}
      >
        <span aria-hidden style={{
          width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
          border: '1.5px solid var(--color-mgp-gold)',
          color: 'var(--color-mgp-gold)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'var(--font-mgp-display)', fontSize: 18, fontWeight: 600,
        }}>
          M
        </span>
        <span style={{
          fontFamily: 'var(--font-mgp-display)', fontSize: 21, fontWeight: 600,
          color: 'var(--color-mgp-ink-inv)', lineHeight: 1.05,
        }}>
          My Golf<br />Passport
        </span>
      </Link>

      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={addOpen}
        aria-controls="add-menu"
        onClick={onAdd}
        style={{
          display: 'flex', alignItems: 'center', gap: 12,
          minHeight: 48, padding: '0 16px', marginBottom: 14,
          border: 'none', borderRadius: 24, cursor: 'pointer',
          background:
            'linear-gradient(180deg, var(--color-mgp-gold-light) 0%, var(--color-mgp-gold) 60%, var(--color-mgp-gold-dark) 100%)',
          color: 'var(--color-mgp-cover-ink)',
          fontFamily: 'var(--font-mgp-stamp)', fontSize: 13, fontWeight: 700,
          letterSpacing: 1.5, textTransform: 'uppercase',
        }}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden>
          <path d="M12 4 V20 M4 12 H20" stroke="currentColor" strokeWidth={4} strokeLinecap="round" />
        </svg>
        Add
      </button>

      {TABS.map(t => {
        const active = isActive(pathname, t)
        return (
          <Link
            key={t.href}
            href={t.href}
            className="mgp-side-link"
            aria-current={active ? 'page' : undefined}
          >
            <t.Icon color="currentColor" />
            {t.label}
            {t.label === 'Social' && unreadCount > 0 && (
              <span
                aria-label="Unread messages"
                style={{
                  marginLeft: 'auto', width: 10, height: 10, borderRadius: 5,
                  background: '#d92626',
                }}
              />
            )}
          </Link>
        )
      })}

      {me && (
        <Link
          href="/you"
          className="mgp-side-me"
          aria-label={`${me.name}, your profile`}
        >
          <span aria-hidden className="mgp-side-me-avatar">
            {me.avatarUrl
              ? <img src={me.avatarUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              : me.initials}
          </span>
          <span style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <span className="mgp-side-me-name">{me.name}</span>
            <span className="mgp-side-me-sub">View profile</span>
          </span>
        </Link>
      )}
    </nav>
  )
}

function NavItem({
  tab,
  active,
  showUnreadDot = false,
}: {
  tab: Tab
  active: boolean
  showUnreadDot?: boolean
}) {
  const iconColor = active
    ? 'var(--color-mgp-gold-light)'
    : 'var(--color-mgp-gold)'

  return (
    <Link
      href={tab.href}
      style={{
        flex: 1,
        textAlign: 'center',
        textDecoration: 'none',
        color: 'var(--color-mgp-gold)',
        opacity: active ? 1 : 0.55,
        fontFamily: 'var(--font-mgp-stamp)',
        fontWeight: 600,
        fontSize: 11,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {active && (
        <span
          aria-hidden
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 40,
            height: 3,
            background: 'var(--color-mgp-gold-light)',
            borderRadius: 1.5,
          }}
        />
      )}
      <div style={{ position: 'relative', lineHeight: 0 }}>
        <tab.Icon color={iconColor} />
        {showUnreadDot && (
          <span
            aria-label="Unread messages"
            style={{
              position: 'absolute',
              top: -5,
              right: -7,
              width: 16,
              height: 16,
              borderRadius: 8,
              background: '#d92626',
              border: '2px solid var(--color-mgp-cream)',
              boxShadow: '0 0 0 1px rgba(0,0,0,0.15)',
              boxSizing: 'border-box',
            }}
          />
        )}
      </div>
      <span style={{ marginTop: 4 }}>{tab.label}</span>
    </Link>
  )
}

// ── Icons ──────────────────────────────────────────────────────────────────
// All 24x24, stroke 1.8, line-only except where currentColor fill is needed
// to keep the silhouette readable at small sizes.

function CoursesIcon({ color }: { color: string }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      style={{ color }}
    >
      <ellipse
        cx="12"
        cy="16"
        rx="9"
        ry="2.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <line
        x1="14"
        y1="16"
        x2="14"
        y2="3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 14 3 L 22 6 L 14 9 Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="16" r="1.2" fill="currentColor" />
    </svg>
  )
}

function SocialIcon({ color }: { color: string }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      style={{ color }}
    >
      <circle
        cx="8"
        cy="7"
        r="3.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="16"
        cy="7"
        r="3.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 2 18 C 2 13 5 11 8 11 C 11 11 14 13 14 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 10 18 C 10 13 13 11 16 11 C 19 11 22 13 22 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function FlagIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden style={{ color, flexShrink: 0 }}>
      <path d="M5 21 V4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M5 4 H17 L14.5 8 L17 12 H5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function CalendarIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden style={{ color, flexShrink: 0 }}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M3.5 10 H20.5 M8 3 V7 M16 3 V7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function PersonPlusIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden style={{ color, flexShrink: 0 }}>
      <circle cx="9.5" cy="8" r="3.8" stroke="currentColor" strokeWidth="1.8" />
      <path d="M2.5 20 C2.5 15.5 5.5 13.5 9.5 13.5 C13.5 13.5 16.5 15.5 16.5 20" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M19 8 V14 M16 11 H22" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  )
}

function YouIcon({ color }: { color: string }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      style={{ color }}
    >
      <circle
        cx="12"
        cy="7"
        r="4"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 4 18 C 4 12 8 10 12 10 C 16 10 20 12 20 18"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
