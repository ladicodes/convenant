import { useSyncExternalStore } from 'react'

export type Theme = 'dark' | 'light'
const KEY = 'covenant-theme'

/** Theme lives on <html data-theme>. index.html sets it before first paint (saved choice,
 *  else the system preference), so this only reads and flips it. */
export const currentTheme = (): Theme =>
  document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'

const subs = new Set<() => void>()
function subscribe(cb: () => void) {
  subs.add(cb)
  return () => subs.delete(cb)
}

export function setTheme(t: Theme) {
  const html = document.documentElement
  html.classList.add('theme-fade')
  html.dataset.theme = t
  try {
    localStorage.setItem(KEY, t)
  } catch {
    /* private mode: the choice lasts for this page only */
  }
  subs.forEach((f) => f())
  window.setTimeout(() => html.classList.remove('theme-fade'), 400)
}

export const useTheme = () => useSyncExternalStore(subscribe, currentTheme, () => 'dark' as Theme)
