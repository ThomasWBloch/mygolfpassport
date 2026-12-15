'use client'

import { useEffect, useState, type ReactNode } from 'react'

/**
 * Renders its children only on the desktop layout (≥1024px, same
 * breakpoint as the side menu in globals.css), or always when `always`
 * is set. For heavy extras such as a second map that phones would load
 * for nothing if they were merely hidden with CSS.
 */
const QUERY = '(min-width: 1024px)'

export default function DesktopOnly({
  always = false,
  className,
  children,
}: {
  always?: boolean
  className?: string
  children: ReactNode
}) {
  const [desktop, setDesktop] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia(QUERY)
    const update = () => setDesktop(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  if (!always && !desktop) return null
  return <div className={className}>{children}</div>
}
