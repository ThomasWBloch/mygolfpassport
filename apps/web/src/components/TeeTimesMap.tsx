'use client'

import 'leaflet/dist/leaflet.css'
import L from 'leaflet'
import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import { useEffect } from 'react'
import { CARTO_TILE_URL } from '@/lib/map-tiles'

/**
 * Map panel above the open tee times list (docs/OPEN_TEE_TIMES_SPEC.md §3b,
 * step 10). One pin per course; the pin shows the number of the first card
 * at that course, and its popup lists every post there with a link that
 * jumps to the matching card (#tee-time-<id>). Loaded with ssr:false via
 * TeeTimesMapView — Leaflet needs `window`.
 */

// Fix Leaflet default icon error in Next.js (also done in the other map
// components — running it again is a no-op).
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl
L.Icon.Default.mergeOptions({ iconRetinaUrl: '', iconUrl: '', shadowUrl: '' })

export interface TeeTimeMapPost {
  id: string
  /** 1-based, matches the number shown on the card. */
  number: number
  when: string // 'Sun 6 Dec · 12:40'
  host: string
}

export interface TeeTimeMapPin {
  courseId: string
  title: string // club, or course name
  latitude: number
  longitude: number
  posts: TeeTimeMapPost[]
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function pinIcon(label: string): L.DivIcon {
  return L.divIcon({
    html: `<div style="min-width:26px;height:26px;padding:0 6px;box-sizing:border-box;background:var(--color-mgp-cover);color:var(--color-mgp-ink-inv);border:2px solid var(--color-mgp-gold);border-radius:13px;box-shadow:0 2px 6px rgba(15,37,25,0.3);display:flex;align-items:center;justify-content:center;font-family:var(--font-mgp-body);font-size:12px;font-weight:700;">${escapeHtml(label)}</div>`,
    className: '',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

function popupHtml(pin: TeeTimeMapPin): string {
  const rows = pin.posts
    .map(p => `
      <a href="#tee-time-${encodeURIComponent(p.id)}" style="display:flex;align-items:center;gap:8px;padding:6px 8px;text-decoration:none;border-radius:5px;border:0.5px solid var(--color-mgp-border-faint);background:var(--color-mgp-cream-warm);color:var(--color-mgp-ink);">
        <span style="flex:0 0 auto;min-width:20px;height:20px;border-radius:10px;background:var(--color-mgp-cover);color:var(--color-mgp-ink-inv);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;">${p.number}</span>
        <span style="display:flex;flex-direction:column;min-width:0;">
          <span style="font-size:13px;font-weight:600;">${escapeHtml(p.when)}</span>
          <span style="font-size:12px;color:var(--color-mgp-ink-3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(p.host)}</span>
        </span>
      </a>
    `)
    .join('')
  return `
    <div style="font-family:var(--font-mgp-body);min-width:180px;max-width:260px;">
      <div style="font-family:var(--font-mgp-display);font-size:16px;font-weight:500;color:var(--color-mgp-ink);margin-bottom:6px;">
        ${escapeHtml(pin.title)}
      </div>
      <div style="display:flex;flex-direction:column;gap:4px;max-height:220px;overflow-y:auto;">${rows}</div>
    </div>
  `
}

function PinLayer({ pins }: { pins: TeeTimeMapPin[] }) {
  const map = useMap()

  useEffect(() => {
    if (pins.length === 0) return
    const layer = L.layerGroup()
    for (const pin of pins) {
      const first = pin.posts[0]?.number ?? 0
      const label = pin.posts.length > 1 ? `${first}+` : String(first)
      L.marker([pin.latitude, pin.longitude], {
        icon: pinIcon(label),
        title: pin.title,
        alt: `${pin.title}: ${pin.posts.length} open tee ${pin.posts.length === 1 ? 'time' : 'times'}`,
      })
        .bindPopup(popupHtml(pin), { maxWidth: 280 })
        .addTo(layer)
    }
    layer.addTo(map)

    const bounds = L.latLngBounds(pins.map(p => L.latLng(p.latitude, p.longitude)))
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [36, 36], maxZoom: 11 })

    return () => { map.removeLayer(layer) }
  }, [map, pins])

  return null
}

export default function TeeTimesMap({ pins }: { pins: TeeTimeMapPin[] }) {
  return (
    <div className="mgp-tt-mapbox" style={{
      position: 'relative',
      borderRadius: 8,
      overflow: 'hidden',
      border: '1px solid var(--color-mgp-border)',
      width: '100%',
      height: 300,
    }}>
      <MapContainer
        center={[56, 10]}
        zoom={5}
        style={{ width: '100%', height: '100%' }}
        scrollWheelZoom={false}
        zoomControl={true}
      >
        <TileLayer
          url={CARTO_TILE_URL}
          attribution='&copy; OpenStreetMap contributors &copy; CARTO'
          maxZoom={20}
        />
        <PinLayer pins={pins} />
      </MapContainer>
    </div>
  )
}
