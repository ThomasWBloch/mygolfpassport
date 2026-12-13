'use client'

import dynamic from 'next/dynamic'
import type { TeeTimeMapPin } from '@/components/TeeTimesMap'

/**
 * Client wrapper that loads TeeTimesMap with ssr:false (Leaflet needs
 * `window`), with the same "Loading map…" stub as the other maps.
 */
const TeeTimesMap = dynamic(() => import('@/components/TeeTimesMap'), {
  ssr: false,
  loading: () => (
    <div style={{
      width: '100%',
      height: 300,
      borderRadius: 8,
      background: 'var(--color-mgp-cream-warm)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
    }}>
      <div style={{
        color: 'var(--color-mgp-ink-3)',
        fontFamily: 'var(--font-mgp-stamp)',
        fontWeight: 600,
        fontSize: 11,
        letterSpacing: 1.5,
        textTransform: 'uppercase',
      }}>
        Loading map…
      </div>
    </div>
  ),
})

export default function TeeTimesMapView({ pins }: { pins: TeeTimeMapPin[] }) {
  return <TeeTimesMap pins={pins} />
}
