// A charity's own data over HTTPS, for a token an admin made in Manage. Served two ways:
//   - on the shared API hostname (API_HOST, api.goodeggs.net) under /v1: the charity is the token's own;
//   - on a charity's own hostname under /api/v1: the charity is the hostname's, and the token must be that charity's.
// Every request passes the same gates, in this order: the hostname (the API host, or an active charity's, never the
// apex), GET only, a rate limit per address, the token (verified in its charity's own scope), a rate limit per token,
// the billing hold, then the scope the route needs. The route runs in one transaction scoped to that charity.
import { Scalar } from '@scalar/hono-api-reference'
import { Hono, type Context, type MiddlewareHandler } from 'hono'
import { isOnHold } from './billing.js'
import { withTenant, type DbOrTx } from './db/client.js'
import { ApiError, notFound } from './errors.js'
import { API_IP_LIMIT, API_TOKEN_LIMIT, clientIp, getLimiter, tenantKey, type Limiter } from './limit.js'
import { pageParams, positiveInt } from './params.js'
import { API_ENDPOINTS, openApiDocument } from './reference.js'
import { getCase, listCases } from './routes/cases.js'
import { getDonation, listDonations } from './routes/donations.js'
import { getEvent, listAttendance, listEvents } from './routes/events.js'
import { listFeatures } from './routes/features.js'
import { getPerson, listPeople, listVolunteers } from './routes/people.js'
import type { ApiScope } from './scopes.js'
import { apiHost, originFor, PLATFORM_TENANT_ID, requestHost, tenantForHeaders, type HostTenant } from './tenant.js'
import { bearerOf, tenantOfToken, verifyApiToken, type ApiTokenHolder } from './tokens.js'

export type ApiDeps = {
  /** The shared API hostname, or null when there is none (then only charities' own hostnames are served). */
  apiHost: () => string | null
  hostTenant: (h: Headers) => Promise<HostTenant | null>
  /** On the API hostname: the charity a token belongs to, or null. Says nothing about whether the token is still good. */
  tokenTenant: (raw: string | null) => Promise<Omit<HostTenant, 'host'> | null>
  ipLimiter: () => Limiter
  tokenLimiter: () => Limiter
  withTenant: <T>(tenantId: string, fn: (db: DbOrTx) => Promise<T>) => Promise<T>
  verify: (db: DbOrTx, tenantId: string, raw: string | null) => Promise<ApiTokenHolder | null>
  onHold: (tenantId: string) => Promise<boolean>
  origin: (host: string) => string
  log: (msg: string, err: unknown) => void
}
const defaultDeps: ApiDeps = {
  apiHost,
  hostTenant: tenantForHeaders,
  tokenTenant: tenantOfToken,
  ipLimiter: () => getLimiter(API_IP_LIMIT),
  tokenLimiter: () => getLimiter(API_TOKEN_LIMIT),
  withTenant,
  verify: verifyApiToken,
  onHold: isOnHold,
  origin: (host) => originFor(host),
  // Never the request or the token: only the error's name.
  log: (msg, err) => console.error(`${msg}: ${(err as { name?: string } | null)?.name ?? 'Error'}`),
}

type Env = { Variables: { host: string; tenant: HostTenant | null; db: DbOrTx; holder: ApiTokenHolder } }
type Ctx = Context<Env>

/** The reference page's one script: @scalar/api-reference, pinned. */
const DOCS_SCRIPT = 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.88.0'
const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
const NO_TOKEN = () => new ApiError(401, 'invalid_token', 'A valid API token is required: send it as “Authorization: Bearer …”. An admin makes one in Manage, under API tokens.', {
  'www-authenticate': 'Bearer realm="good-eggs-api", error="invalid_token"',
})
/** The key the per-address limit counts under on the API hostname, where no charity is known before the token. */
const SHARED = 'api'
const TOO_MANY = new ApiError(429, 'rate_limited', 'Too many requests. Try again in a minute.', { 'retry-after': '60' })
const isApiError = (e: unknown): e is ApiError => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'ApiError'

/** The scope each path needs, from the one list the OpenAPI file is drawn from (`{id}` becomes Hono's `:id`). */
const SCOPE_OF = new Map(API_ENDPOINTS.map((e) => [e.path.replace(/\{(\w+)\}/g, ':$1'), e.scope]))

export function createApp(over: Partial<ApiDeps> = {}) {
  const deps = { ...defaultDeps, ...over }
  const root = new Hono<Env>()
  const app = new Hono<Env>()

  root.onError((err, c) => {
    if (isApiError(err)) return c.json({ error: { code: err.code, message: err.message } }, err.status, { ...HEADERS, ...err.headers })
    deps.log('api v1 request failed', err)
    return c.json({ error: { code: 'server_error', message: 'Something went wrong. Please try again.' } }, 500, HEADERS)
  })
  root.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404, HEADERS))

  // Gate 1 to 3: the hostname, the method, the address. Nothing here reads the token.
  app.use('*', async (c, next) => {
    const shared = deps.apiHost()
    const here = requestHost(c.req.raw.headers)
    let tenant: HostTenant | null = null
    if (!shared || here !== shared) {
      tenant = await deps.hostTenant(c.req.raw.headers)
      // On a charity's hostname: the apex has no charity data, and a suspended site answers nothing.
      if (!tenant || tenant.tenantId === PLATFORM_TENANT_ID || tenant.status !== 'active') throw new ApiError(404, 'not_found', 'Not found.')
    }
    if (c.req.method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'This API is read only: use GET.', { allow: 'GET' })
    if (!(await deps.ipLimiter().limit(tenantKey(tenant?.tenantId ?? SHARED, clientIp(c.req.raw.headers)))).success) throw TOO_MANY
    c.set('host', tenant?.host ?? shared!)
    c.set('tenant', tenant)
    await next()
    for (const [k, v] of Object.entries(HEADERS)) c.res.headers.set(k, v)
  })

  // Public, because it holds no data and no secret: only the address, and on a charity's hostname its name, which its
  // website already shows. The server address is the one the file was fetched from.
  app.get('/openapi.json', (c) => {
    const base = new URL(c.req.url).pathname.replace(/\/openapi\.json$/, '')
    return c.text(JSON.stringify(openApiDocument(deps.origin(c.var.host), c.var.tenant?.tenantName ?? 'Good Eggs', base), null, 2), 200, { 'content-type': 'application/json; charset=utf-8' })
  })

  // Gate 4 to 6: the token, its own limit, the billing hold. Everything after runs inside the charity's transaction.
  const auth: MiddlewareHandler<Env> = async (c, next) => {
    const raw = bearerOf(c.req.raw.headers)
    let tenant = c.var.tenant
    if (!tenant) {
      // The API hostname: the charity is the token's. A suspended charity's token is refused like an unknown one.
      const found = await deps.tokenTenant(raw)
      if (!found || found.tenantId === PLATFORM_TENANT_ID || found.status !== 'active') throw NO_TOKEN()
      tenant = { ...found, host: c.var.host }
      c.set('tenant', tenant)
    }
    const { tenantId } = tenant
    // A refusal is returned, not thrown, from inside the transaction: the token's last-used stamp and the day's audit
    // row are kept even when the request is then refused (as the main app's /api/v1 does).
    const refusal = await deps.withTenant(tenantId, async (db): Promise<ApiError | null> => {
      const holder = await deps.verify(db, tenantId, raw)
      if (!holder) return NO_TOKEN()
      if (!(await deps.tokenLimiter().limit(tenantKey(tenantId, `token:${holder.tokenId}`))).success) return TOO_MANY
      // Billing hold: nothing is served for a charity that has not paid, as in Manage.
      if (await deps.onHold(tenantId)) return new ApiError(403, 'on_hold', 'This charity’s subscription is unpaid. An admin can pay from Billing in Manage.')
      c.set('db', db)
      c.set('holder', holder)
      await next()
      return null
    })
    if (refusal) throw refusal
  }
  app.use('*', auth)

  /** Gate 7: the route's scope, read from the endpoint list and checked before the route looks at anything. */
  const get = (path: string, handler: (c: Ctx) => Promise<unknown>) => {
    if (!SCOPE_OF.has(path)) throw new Error(`route ${path} is not in the endpoint list (src/reference.ts)`)
    const scope: ApiScope | null = SCOPE_OF.get(path)!
    app.get(path || '/', async (c) => {
      if (scope && !c.var.holder.scopes.includes(scope)) throw new ApiError(403, 'forbidden', 'This token may not read that. An admin can make one that can, in Manage under API tokens.')
      return c.json(await handler(c) as object)
    })
  }
  const page = (c: Ctx) => pageParams(new URL(c.req.url).searchParams)
  const tid = (c: Ctx) => c.var.tenant!.tenantId
  const one = async <T>(c: Ctx, what: string, read: (id: number) => Promise<T | null>): Promise<{ data: T }> => {
    const id = positiveInt(c.req.param('id'))
    const found = id === undefined ? null : await read(id)
    if (found === null) throw notFound(what)
    return { data: found }
  }

  get('', async (c) => ({ data: { charity: c.var.tenant!.tenantName, version: 'v1', scopes: c.var.holder.scopes } }))
  get('/features', async (c) => ({ data: await listFeatures(c.var.db, tid(c)) }))
  get('/people', (c) => listPeople(c.var.db, tid(c), page(c)))
  get('/people/:id', (c) => one(c, 'person', (id) => getPerson(c.var.db, tid(c), id)))
  get('/volunteers', (c) => listVolunteers(c.var.db, tid(c), page(c)))
  get('/donations', (c) => listDonations(c.var.db, tid(c), page(c)))
  get('/donations/:id', (c) => one(c, 'donation', (id) => getDonation(c.var.db, tid(c), id)))
  get('/events', (c) => listEvents(c.var.db, tid(c), page(c)))
  get('/events/:id', (c) => one(c, 'event', (id) => getEvent(c.var.db, tid(c), id)))
  get('/events/:id/attendance', async (c) => {
    const opts = page(c)
    const id = positiveInt(c.req.param('id'))
    const found = id === undefined ? null : await listAttendance(c.var.db, tid(c), id, opts)
    if (!found) throw notFound('event')
    return found
  })
  get('/cases', (c) => listCases(c.var.db, tid(c), page(c)))
  get('/cases/:id', (c) => one(c, 'case', (id) => getCase(c.var.db, tid(c), id)))

  // Every endpoint in the list has a route: a mismatch stops the server starting, not a request failing.
  const served = new Set(app.routes.filter((r) => r.method === 'GET').map((r) => r.path.replace(/\/$/, '')))
  for (const p of SCOPE_OF.keys()) if (!served.has(p)) throw new Error(`endpoint ${p || '/'} has no route (src/app.ts)`)
  // /v1 is the API hostname's address; /api/v1 is the one a charity's own hostname has always had. Both answer the same.
  root.route('/v1', app)
  root.route('/api/v1', app)

  // The browsable reference (Scalar's middleware for Hono), drawn in the reader's browser from the OpenAPI file above.
  // It holds no data and needs no token to read. Its script comes from jsDelivr at a pinned version, so a new release
  // of it reaches this page only when DOCS_SCRIPT changes here.
  root.get('/docs', Scalar({ url: '/v1/openapi.json', pageTitle: 'Good Eggs API', cdn: DOCS_SCRIPT, hideClientButton: true, telemetry: false, showDeveloperTools: 'never', agent: { disabled: true } }))
  root.get('/', (c) => c.redirect('/docs', 302))
  return root
}
