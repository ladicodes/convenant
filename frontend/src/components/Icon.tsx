/** One small stroke icon set: 16px grid, 1.5 stroke, currentColor. Replaces unicode glyphs. */
const PATHS = {
  arrowRight: 'M3 8h10M9 4l4 4-4 4',
  arrowUpRight: 'M5 11l6-6M6 5h5v5',
  check: 'M3.5 8.5l3 3 6-7',
  x: 'M4 4l8 8M12 4l-8 8',
  chevronLeft: 'M10 3.5L5.5 8l4.5 4.5',
  chevronRight: 'M6 3.5L10.5 8 6 12.5',
  copy: 'M5.5 5.5V3.5h7v7h-2M3.5 5.5h7v7h-7z',
  user: 'M8 7.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM3 13.5c.6-2.4 2.6-3.8 5-3.8s4.4 1.4 5 3.8',
  vault: 'M2.5 4.5h11v8h-11zM8 8.5m-1.8 0a1.8 1.8 0 103.6 0 1.8 1.8 0 10-3.6 0M5 12.5v1M11 12.5v1',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 16, className = '' }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={`ico ${className}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
