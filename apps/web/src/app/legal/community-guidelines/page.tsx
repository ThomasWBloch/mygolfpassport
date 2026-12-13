import Link from 'next/link'

/**
 * Community Guidelines — accepted once (checkbox) before a user's first
 * tee-time post (docs/OPEN_TEE_TIMES_SPEC.md §3c/§3f). No auth check —
 * reachable logged out (proxy.ts exempts /legal/).
 */
export const metadata = {
  title: 'Community Guidelines — My Golf Passport',
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 28 }}>
      <h2 style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 20, fontWeight: 500, color: 'var(--color-mgp-ink)', marginBottom: 10 }}>
        {title}
      </h2>
      <div style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--color-mgp-ink-2)' }}>{children}</div>
    </section>
  )
}

const mail = <a href="mailto:feedback@mygolfpassport.golf" style={{ color: 'var(--color-mgp-cover)' }}>feedback@mygolfpassport.golf</a>

export default function CommunityGuidelinesPage() {
  return (
    <div style={{ minHeight: '100vh', background: 'var(--color-mgp-cream)', fontFamily: 'var(--font-mgp-body)' }}>
      <div
        style={{
          background: 'var(--color-mgp-cover)',
          padding: '14px 16px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Link href="/" style={{ textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span aria-hidden style={{ display: 'inline-flex', color: 'var(--color-mgp-gold)', lineHeight: 0 }}>
            <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
              <path
                d="M3 10 L11 3 L19 10 L19 18 L13.5 18 L13.5 12.5 L8.5 12.5 L8.5 18 L3 18 Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          </span>
          <span style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 19, fontWeight: 500, color: 'var(--color-mgp-ink-inv)', letterSpacing: 0.5 }}>
            My Golf Passport
          </span>
        </Link>
      </div>

      <div style={{ maxWidth: 680, margin: '0 auto', padding: '32px 20px 64px' }}>
        <h1 style={{ fontFamily: 'var(--font-mgp-display)', fontSize: 30, fontWeight: 500, color: 'var(--color-mgp-ink)', marginBottom: 6 }}>
          Community Guidelines
        </h1>
        <p style={{ fontSize: 13, color: 'var(--color-mgp-ink-3)', marginBottom: 20 }}>Last updated: December 13, 2026</p>

        <p style={{ fontSize: 15, lineHeight: 1.6, color: 'var(--color-mgp-ink-2)' }}>
          My Golf Passport is a place for golfers to share where they&apos;ve played and find people to play with. These
          rules apply to everything you post or send in the app — tee times, messages and your profile.
        </p>

        <Section title="Be respectful">
          <p>No harassment, bullying, threats, or hate based on who someone is. Disagree politely or not at all.</p>
        </Section>

        <Section title="Keep it clean">
          <p>No sexual content, nudity, or graphic violence — in posts, messages, profile photos or names.</p>
        </Section>

        <Section title="No spam or ads">
          <p>
            Don&apos;t use My Golf Passport to advertise, sell, or promote products, services or other apps. Don&apos;t send
            the same message to lots of people.
          </p>
        </Section>

        <Section title="Tee times must be real">
          <p>
            Only post a tee time you have actually booked with the club, and keep it up to date. If plans change or the
            group is full, close or delete the post. My Golf Passport doesn&apos;t book or confirm anything — agree the
            details directly with the other golfers.
          </p>
        </Section>

        <Section title="Stay safe">
          <p>
            When you play with someone you met through the app, meet at the club, in public. Don&apos;t share more
            personal information than you need to, and never send money to someone you don&apos;t know.
          </p>
        </Section>

        <Section title="Report anything unsafe">
          <p>
            If a post, message or person makes you uncomfortable, use <strong>Report</strong> in the … menu. You can
            also <strong>Block</strong> someone: you won&apos;t see each other&apos;s tee times and can&apos;t message each
            other. We review reports within 24 hours.
          </p>
        </Section>

        <Section title="What happens if the rules are broken">
          <p>
            We remove content that breaks these guidelines, and we suspend or ban accounts that break them — without
            warning if it&apos;s serious.
          </p>
        </Section>

        <Section title="Contact">
          <p>
            Questions or concerns: {mail}. See also our{' '}
            <Link href="/legal/privacy" style={{ color: 'var(--color-mgp-cover)' }}>Privacy Policy</Link>.
          </p>
        </Section>
      </div>
    </div>
  )
}
