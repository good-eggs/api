import { serve } from '@hono/node-server'
import { createApp } from './app.js'

const app = createApp()
const health = JSON.stringify({ ok: true, commit: process.env.APP_COMMIT || 'dev' })
const fetch = (req: Request): Response | Promise<Response> =>
  new URL(req.url).pathname === '/health' ? new Response(health, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : app.fetch(req)

const port = Number(process.env.PORT) || 8787
const server = serve({ fetch, port, hostname: '0.0.0.0' }, () => console.log(`good-eggs-api listening on :${port}`))

const stop = () => { server.close(() => process.exit(0)) }
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
