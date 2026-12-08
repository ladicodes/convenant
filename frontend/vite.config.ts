import react from '@vitejs/plugin-react'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin, type ViteDevServer, type PreviewServer } from 'vite'
import { handle } from './server/api'

/** Serves server/api.ts (Pyth proxy, Solana Actions) from the dev and preview servers.
 *  Server env (PYTH_API_KEY, HERMES_URL, RPC_URL) comes from .env without the VITE_ prefix,
 *  so it is never bundled into the browser. */
function covenantApi(env: Record<string, string>): Plugin {
  const mount = (server: ViteDevServer | PreviewServer) =>
    server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const path = (req.url ?? '').split('?')[0]
      if (!path.startsWith('/api/') && path !== '/actions.json') return next()
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const host = req.headers.host ?? 'localhost'
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers: req.headers as Record<string, string>,
        body: req.method === 'GET' || req.method === 'HEAD' || !chunks.length ? undefined : Buffer.concat(chunks),
      })
      const out = await handle(request, env)
      if (!out) return next()
      res.statusCode = out.status
      out.headers.forEach((v, k) => res.setHeader(k, v))
      res.end(Buffer.from(await out.arrayBuffer()))
    })
  return {
    name: 'covenant-api',
    configureServer(server) {
      mount(server)
    },
    configurePreviewServer(server) {
      mount(server)
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>
  return {
    plugins: [react(), covenantApi(env)],
    // one web3.js for the app and Pyth's receiver (its jito-ts dependency pins an old one)
    resolve: { dedupe: ['@solana/web3.js'] },
  }
})
