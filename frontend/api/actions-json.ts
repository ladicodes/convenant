import { run } from './_run'
export const GET = (req: Request) => run(new Request(new URL('/actions.json', req.url), req))
