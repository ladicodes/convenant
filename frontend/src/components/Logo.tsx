/** Covenant mark: a "C" drawn as a clock face, open on the right, with one hand
 *  set to twelve (the deadline) from a brass pivot (the seal on the reserve).
 *  Built on a 32-unit grid so the strokes stay crisp at 16px. */
export function LogoMark({ size = 26, title }: { size?: number; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <path d="M23.7 6.8A12 12 0 1 0 23.7 25.2" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <path d="M16 16V8.2" fill="none" stroke="var(--seal, #d4a253)" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2.2" fill="var(--seal, #d4a253)" />
    </svg>
  )
}

/** Mark + wordmark lockup. */
export function Logo({ size = 26 }: { size?: number }) {
  return (
    <>
      <LogoMark size={size} />
      <span>COVENANT</span>
    </>
  )
}
