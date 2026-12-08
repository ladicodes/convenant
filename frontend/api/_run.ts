import { handle } from '../server/api'

/** Serverless entry (Vercel-style web handlers): every route forwards to server/api.ts. */
export const run = async (req: Request) =>
  (await handle(req, process.env as Record<string, string>)) ?? new Response('Not found', { status: 404 })
