/**
 * Medal for 1st/2nd/3rd place: a passport stamp in gold, silver or bronze
 * hanging from a green-and-gold ribbon (mockup option B, chosen 2026-12-15).
 * Replaces the 🥇🥈🥉 emoji, which look generic on Windows. Ranks below 3
 * return null so callers keep their own "#4".
 */

const METALS = {
  1: { tint: '#f6ebc4', ink: '#8a6a1c', label: '1st place' },
  2: { tint: '#eceef0', ink: '#6c7278', label: '2nd place' },
  3: { tint: '#f3dcc7', ink: '#7a4620', label: '3rd place' },
} as const

export default function RankMedal({ rank, height = 38 }: { rank: number; height?: number }) {
  const metal = METALS[rank as 1 | 2 | 3]
  if (!metal) return null
  const width = (height * 40) / 52
  const detailed = height >= 48 // the gold stripes and inner ring only read at larger sizes
  return (
    <svg width={width} height={height} viewBox="0 0 40 52" role="img" aria-label={metal.label} style={{ display: 'block' }}>
      <path d="M10 0 H19 L23 20 H14 Z" fill="var(--color-mgp-cover)" />
      <path d="M21 0 H30 L26 20 H17 Z" fill="var(--color-mgp-cover-light)" />
      {detailed && (
        <path d="M13.5 0 H15.5 L19.3 17 H17.3 Z M24.5 0 H26.5 L22.7 17 H20.7 Z" fill="var(--color-mgp-gold)" />
      )}
      <circle cx="20" cy="34" r="17" fill={metal.tint} stroke={metal.ink} strokeWidth={detailed ? 2 : 2.6} />
      {detailed && (
        <circle cx="20" cy="34" r="13.6" fill="none" stroke={metal.ink} strokeWidth="0.8" strokeDasharray="1.6 1.2" />
      )}
      <text
        x="20" y="34"
        textAnchor="middle" dominantBaseline="central"
        fontFamily="var(--font-mgp-display)" fontSize={detailed ? 17 : 23} fontWeight={700}
        fill={metal.ink}
      >
        {rank}
      </text>
    </svg>
  )
}
