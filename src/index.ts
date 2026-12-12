import { serve } from '@hono/node-server'
import { createApp } from './app.js'
import { closeDb } from './db/client.js'

const app = createApp()
// A liveness answer outside the API: it needs no hostname, token or database. Not /healthz: Cloud Run's front end
// keeps that path for itself and answers 404 before the request reaches the container.
// It names the commit that is running (APP_COMMIT, set when the image is built), so a release can be checked against it.
const health = JSON.stringify({ ok: true, commit: process.env.APP_COMMIT || 'dev' })
const fetch = (req: Request): Response | Promise<Response> =>
  new URL(req.url).pathname === '/health' ? new Response(health, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } }) : app.fetch(req)

const port = Number(process.env.PORT) || 8787
const server = serve({ fetch, port, hostname: '0.0.0.0' }, () => console.log(`good-eggs-api listening on :${port}`))

// Cloud Run sends SIGTERM before it stops an instance: finish what is in flight, then let go of the database.
const stop = () => { server.close(() => { void closeDb().finally(() => process.exit(0)) }) }
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
