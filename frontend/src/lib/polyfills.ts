// Solana and Pyth libraries expect Node's Buffer and a minimal `process` in the browser.
import { Buffer } from 'buffer'

const g = globalThis as unknown as {
  Buffer?: typeof Buffer
  process?: { env: Record<string, string | undefined>; browser: boolean; version: string; versions: Record<string, string>; nextTick: (f: (...a: unknown[]) => void, ...a: unknown[]) => void }
}
if (!g.Buffer) g.Buffer = Buffer
if (!g.process)
  g.process = { env: {}, browser: true, version: '', versions: {}, nextTick: (f, ...a) => queueMicrotask(() => f(...a)) }
