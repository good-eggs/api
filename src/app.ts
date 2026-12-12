// The Good Eggs API's front door. A charity's data is served by the platform's own app; this service stands in front
// of it on the API hostname (api.goodeggs.net, under /v1) and does four things:
//   1. refuses a method the API never takes, and a body too large to be a change;
//   2. slows a caller down by address, before the app sees the request;
//   3. passes the request to the app (src/upstream.ts) and gives its answer back as it came;
//   4. serves the browsable reference at /docs.
// It holds no database access and knows nothing about a charity's records: which token may read what, what an answer
// leaves out and what a change must satisfy are the app's rules, in one place.
import { Scalar } from '@scalar/hono-api-reference'
import { Hono } from 'hono'
import { requestHost } from './host.js'
import { clientIp, EDGE_IP_LIMIT, getLimiter, type Limiter } from './limit.js'
import { askApp, type Answer, type Ask } from './upstream.js'

export type ApiDeps = {
  limiter: () => Limiter
  /** Asks the platform's app and returns its answer. */
  ask: (ask: Ask) => Promise<Answer>
  log: (msg: string, err: unknown) => void
}
const defaultDeps: ApiDeps = {
  limiter: () => getLimiter(EDGE_IP_LIMIT),
  ask: askApp,
  // Never the request or the token: only the error's name.
  log: (msg, err) => console.error(`${msg}: ${(err as { name?: string } | null)?.name ?? 'Error'}`),
}

/** The methods the API has ever taken. The app says which of them one address takes (405 with Allow). */
export const METHODS = ['GET', 'POST', 'PATCH'] as const
/** The largest body a change may send, in characters (the app's own limit). */
export const API_BODY_MAX = 32_768
/** The reference page's one script: @scalar/api-reference, pinned. */
const DOCS_SCRIPT = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.88.0'
const HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const refuse = (status: number, code: string, message: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code, message } }), { status, headers: { ...HEADERS, ...headers } })

export function createApp(over: Partial<ApiDeps> = {}) {
  const deps = { ...defaultDeps, ...over }
  const root = new Hono()
  const api = new Hono()

  root.onError((err, c) => {
    if ((err as { name?: string }).name === 'Unavailable') return refuse(503, 'unavailable', 'The API cannot answer just now. Please try again in a minute.', { 'retry-after': '60' })
    deps.log('api request failed', err)
    return c.body(JSON.stringify({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } }), 500, HEADERS)
  })
  root.notFound(() => refuse(404, 'not_found', 'Not found.'))

  api.all('*', async (c) => {
    const req = c.req.raw
    const host = requestHost(req.headers)
    if (!host) return refuse(404, 'not_found', 'Not found.')
    if (!(METHODS as readonly string[]).includes(req.method)) return refuse(405, 'method_not_allowed', 'The API takes GET, and POST or PATCH where it can change a record.', { allow: METHODS.join(', ') })
    const ip = clientIp(req.headers)
    if (!(await deps.limiter().limit(ip)).success) return refuse(429, 'rate_limited', 'Too many requests. Try again in a minute.', { 'retry-after': '60' })
    let body: Ask['body']
    if (req.method !== 'GET') {
      const text = await req.text()
      if (text.length > API_BODY_MAX) return refuse(400, 'bad_request', `The body is too large: keep it under ${API_BODY_MAX / 1024} KB.`)
      body = { text, contentType: req.headers.get('content-type') }
    }
    const url = new URL(req.url)
    // /v1/people and /api/v1/people are the same address: the app's is /api/v1.
    const path = url.pathname.replace(/^\/(api\/)?v1/, '').replace(/\/$/, '')
    const answer = await deps.ask({ method: req.method, path: `${path}${url.search}`, host, authorization: req.headers.get('authorization'), body, clientIp: ip })
    return new Response(answer.body, { status: answer.status, headers: { ...HEADERS, ...answer.headers } })
  })
  // /v1 is the API hostname's address; /api/v1 is the one a charity's own hostname has always had.
  root.route('/v1', api)
  root.route('/api/v1', api)

  // The browsable reference (Scalar's middleware for Hono), drawn in the reader's browser from the OpenAPI file the
  // app serves. It holds no data and needs no token to read. Its script comes from jsDelivr at a pinned version, so a
  // new release of it reaches this page only when DOCS_SCRIPT changes here.
  root.get('/docs', Scalar({ url: '/v1/openapi.json', pageTitle: 'Good Eggs API', cdn: DOCS_SCRIPT, hideClientButton: true, telemetry: false, showDeveloperTools: 'never', agent: { disabled: true } }))
  root.get('/', (c) => c.redirect('/docs', 302))
  return root
}
