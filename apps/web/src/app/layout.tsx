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

// Country-flag emoji (🇩🇰, 🏴 Scotland…) for Windows, which has none and
// shows the letters "DK" instead. unicode-range limits the font to flag
// characters, so it is only downloaded on pages that show a flag and never
// touches other text. Twemoji art, CC-BY 4.0 — licence next to the file.
const countryFlags = localFont({
  src: './fonts/twemoji-country-flags.woff2',
  variable: '--font-mgp-flags',
  preload: false,
  // No generated Arial fallback face: it would have no unicode-range and
  // take over all text ahead of Inter/Cormorant.
  adjustFontFallback: false,
  declarations: [{
    prop: 'unicode-range',
    value: 'U+1F1E6-1F1FF, U+1F3F4, U+E0062-E0063, U+E0065, U+E0067, U+E006C, U+E006E, U+E0073-E0074, U+E0077, U+E007F',
  }],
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
      className={`${geistSans.variable} ${geistMono.variable} ${inter.variable} ${cormorant.variable} ${countryFlags.variable}`}
    >
      <body style={{ margin: 0, padding: 0 }}>
        {/* Width lives in globals.css (APP SHELL): a 430px phone column, and
            from 1024px next to the side menu when BottomNav renders one. */}
        <div className="mgp-app-shell mgp-bottom-nav-safe">
          {children}
        </div>
        <BottomNavShell />
      </body>
    </html>
  )
}
