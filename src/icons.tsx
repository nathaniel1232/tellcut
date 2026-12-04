import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }
const I = ({ size = 18, children, ...rest }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" {...rest}>
    {children}
  </svg>
)

export const Play = (p: P) => (
  <I {...p}>
    <path d="M7 4.5v15l12.5-7.5z" fill="currentColor" stroke="none" />
  </I>
)
export const Pause = (p: P) => (
  <I {...p}>
    <rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
    <rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none" />
  </I>
)
export const Undo = (p: P) => (
  <I {...p}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </I>
)
export const Redo = (p: P) => (
  <I {...p}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </I>
)
export const Scissors = (p: P) => (
  <I {...p}>
    <circle cx="6" cy="6" r="3" />
    <circle cx="6" cy="18" r="3" />
    <path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12" />
  </I>
)
export const Trash = (p: P) => (
  <I {...p}>
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
  </I>
)
export const Film = (p: P) => (
  <I {...p}>
    <rect x="3" y="4" width="18" height="16" rx="2.5" />
    <path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" />
  </I>
)
export const Doc = (p: P) => (
  <I {...p}>
    <path d="M5 5h14M5 10h14M5 15h9M5 20h6" />
  </I>
)
export const Type = (p: P) => (
  <I {...p}>
    <path d="M5 6V4.5h14V6M12 4.5v15M9 19.5h6" />
  </I>
)
export const CC = (p: P) => (
  <I {...p}>
    <rect x="3" y="5" width="18" height="14" rx="3" />
    <path d="M10.5 10.2a2.3 2.3 0 1 0 0 3.6M17 10.2a2.3 2.3 0 1 0 0 3.6" />
  </I>
)
export const Sun = (p: P) => (
  <I {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </I>
)
export const Wave = (p: P) => (
  <I {...p}>
    <path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M21 12h0" />
  </I>
)
export const Mic = (p: P) => (
  <I {...p}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </I>
)
export const Send = (p: P) => (
  <I {...p}>
    <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" />
  </I>
)
export const Upload = (p: P) => (
  <I {...p}>
    <path d="M12 15V4M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
  </I>
)
export const Download = (p: P) => (
  <I {...p}>
    <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />
  </I>
)
export const Check = (p: P) => (
  <I {...p}>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </I>
)
export const X = (p: P) => (
  <I {...p}>
    <path d="M6 6l12 12M18 6 6 18" />
  </I>
)
export const Clip = (p: P) => (
  <I {...p}>
    <path d="M21 11.5 12.6 19.9a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8" />
  </I>
)
export const Plus = (p: P) => (
  <I {...p}>
    <path d="M12 5v14M5 12h14" />
  </I>
)
export const Arrow = (p: P) => (
  <I {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </I>
)
export const Frame = (p: P) => (
  <I {...p}>
    <rect x="7" y="3" width="10" height="18" rx="2" />
  </I>
)
export const Music = (p: P) => (
  <I {...p}>
    <path d="M9 18V5l11-2v13" />
    <circle cx="6.5" cy="18" r="2.5" />
    <circle cx="17.5" cy="16" r="2.5" />
  </I>
)
export const Spark = (p: P) => (
  <I {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />
  </I>
)
export const Minus = (p: P) => (
  <I {...p}>
    <path d="M5 12h14" />
  </I>
)
export const Gauge = (p: P) => (
  <I {...p}>
    <path d="M4 17a8 8 0 1 1 16 0" />
    <path d="m12 17 4-6" />
  </I>
)

export const Rotate = (p: P) => (
  <I {...p}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <path d="M20 4v7h-7" />
  </I>
)
export const FlipH = (p: P) => (
  <I {...p}>
    <path d="M12 3v18" strokeDasharray="2 2" />
    <path d="M9 6 4 18h5z" />
    <path d="m15 6 5 12h-5z" fill="currentColor" />
  </I>
)
export const Copy = (p: P) => (
  <I {...p}>
    <rect x="8" y="8" width="12" height="12" rx="2" />
    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
  </I>
)
export const Shapes = (p: P) => (
  <I {...p}>
    <circle cx="7.5" cy="7.5" r="3.5" />
    <rect x="13" y="13" width="7" height="7" rx="1.5" />
    <path d="m17 3 3.5 6h-7z" />
  </I>
)
export const Transition = (p: P) => (
  <I {...p}>
    <rect x="3" y="6" width="9" height="12" rx="1.5" />
    <rect x="12" y="6" width="9" height="12" rx="1.5" fill="currentColor" fillOpacity="0.25" />
    <path d="m10 9 4 3-4 3" />
  </I>
)

export function Logo({ dark = false, size = 22 }: { dark?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={size} height={size} viewBox="0 0 32 32">
        <rect width="32" height="32" rx="8" fill={dark ? '#fff' : '#0B0B0C'} />
        <rect x="7" y="9" width="8" height="14" rx="2" fill={dark ? '#0B0B0C' : '#fff'} />
        <rect x="17" y="9" width="8" height="14" rx="2" fill="#FF5A1F" />
      </svg>
      <span className="font-display font-semibold tracking-[-0.02em]" style={{ fontSize: size * 0.82 }}>
        Tellcut
      </span>
    </span>
  )
}
