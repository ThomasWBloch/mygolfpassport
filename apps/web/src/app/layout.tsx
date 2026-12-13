import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import BottomNavShell from '@/components/BottomNavShell'

// Fonts are self-hosted (latin subset, variable woff2 from Google Fonts, OFL —
// licences next to the files) so the build never depends on reaching Google.
// Fetching them at build time broke Vercel deploys once its build cache was gone.

const geistSans = localFont({
  src: './fonts/geist-latin.woff2',
  variable: '--font-geist-sans',
  weight: '100 900',
})

const geistMono = localFont({
  src: './fonts/geist-mono-latin.woff2',
  variable: '--font-geist-mono',
  weight: '100 900',
})

const inter = localFont({
  src: './fonts/inter-latin.woff2',
  variable: '--font-mgp-body-sans',
  weight: '400 700',
})

const cormorant = localFont({
  src: [
    { path: './fonts/cormorant-garamond-latin.woff2', weight: '400 700', style: 'normal' },
    { path: './fonts/cormorant-garamond-latin-italic.woff2', weight: '400 700', style: 'italic' },
  ],
  variable: '--font-mgp-display-serif',
  adjustFontFallback: 'Times New Roman',
})

export const metadata: Metadata = {
  // Absolute base for og:image / icon URLs. Without it Next falls back to the
  // deployment's *.vercel.app host, which is what link previews then point at.
  metadataBase: new URL('https://mygolfpassport.golf'),
  title: 'My Golf Passport',
  description: 'Track the golf courses you have played',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${cormorant.variable}`}
    >
      <body style={{ margin: 0, padding: 0 }}>
        <div
          className="mgp-app-shell mgp-bottom-nav-safe"
          style={{
            maxWidth: 430,
            margin: '0 auto',
            minHeight: '100vh',
            position: 'relative',
          }}
        >
          {children}
        </div>
        <BottomNavShell />
      </body>
    </html>
  )
}
