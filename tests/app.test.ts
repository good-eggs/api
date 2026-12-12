import { describe, expect, it } from 'vitest'
import { createApp, type ApiDeps } from '../src/app.js'
import { onHold } from '../src/billing.js'
import { clientIp, memoryLimiter } from '../src/limit.js'
import { API_ENDPOINTS, API_PAGE_MAX } from '../src/reference.js'
import { API_SCOPES, parseScopes, type ApiScope } from '../src/scopes.js'
import { normaliseHost, resolveTenant } from '../src/tenant.js'
import { API_TOKEN_SHAPE, bearerOf, type ApiTokenHolder } from '../src/tokens.js'

// The gates every request passes before a route runs (src/app.ts), with the database faked. The database side is
// tests/api.int.test.ts.

const OTTER = { tenantId: 'otter', tenantName: 'Otter Trust', status: 'active' as const, host: 'otter.example' }
const GOOD = `ge_api_${'a'.repeat(43)}`
const TX = { tag: 'tx' } as never
const pass = { limit: async () => ({ success: true }) }
const stop = { limit: async () => ({ success: false }) }
const holder = (scopes: ApiScope[] = ['people']): ApiTokenHolder => ({ tokenId: 7, tenantId: 'otter', userId: 'u1', scopes })

const api = (over: Partial<ApiDeps> = {}) => createApp({
  hostTenant: async () => OTTER, ipLimiter: () => pass, tokenLimiter: () => pass, withTenant: async (_t, fn) => fn(TX),
  verify: async (_db, _t, raw) => (raw === GOOD ? holder() : null), onHold: async () => false, origin: (h) => `https://${h}`, log: () => {}, ...over,
})
const get = (path = '', token: string | null = GOOD, method = 'GET') =>
  new Request(`https://otter.example/api/v1${path}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} })
const codeOf = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code

describe('the gates', () => {
  it('does not exist on the apex, an unknown host or a suspended charity', async () => {
    for (const host of [null, { ...OTTER, tenantId: 'platform' }, { ...OTTER, status: 'suspended' as const }]) {
      const res = await api({ hostTenant: async () => host }).request(get())
      expect(res.status).toBe(404)
      expect(await codeOf(res)).toBe('not_found')
    }
  })
  it('is read only: any other method is 405, before the limiter or the token', async () => {
    let touched = false
    const spy = { limit: async () => { touched = true; return { success: true } } }
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const res = await api({ ipLimiter: () => spy, verify: async () => { touched = true; return holder() } }).request(get('/people', GOOD, method))
      expect(res.status).toBe(405)
      expect(res.headers.get('allow')).toBe('GET')
    }
    expect(touched).toBe(false)
  })
  it('rate limits per address and charity before it looks at the token', async () => {
    let verified = false
    const keys: string[] = []
    const res = await api({ ipLimiter: () => ({ limit: async (k) => { keys.push(k); return { success: false } } }), verify: async () => { verified = true; return holder() } }).request(get())
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('60')
    expect(keys[0]).toMatch(/^otter:/)
    expect(verified).toBe(false)
  })
  it('answers 401 with a Bearer challenge for no token or a wrong one, in the hostname’s own scope', async () => {
    const seen: unknown[] = []
    const app = api({ withTenant: async (t, fn) => { seen.push(t); return fn(TX) } })
    for (const token of [null, 'ge_api_nope', `ge_api_${'b'.repeat(43)}`]) {
      const res = await app.request(get('/people', token))
      expect(res.status).toBe(401)
      expect(res.headers.get('www-authenticate')).toMatch(/^Bearer /)
      expect(await codeOf(res)).toBe('invalid_token')
    }
    expect(seen).toEqual(['otter', 'otter', 'otter'])
  })
  it('rate limits a token wherever it is used from, and serves nothing on billing hold', async () => {
    expect((await api({ tokenLimiter: () => stop }).request(get())).status).toBe(429)
    const held = await api({ onHold: async () => true }).request(get())
    expect(held.status).toBe(403)
    expect(await codeOf(held)).toBe('on_hold')
  })
  it('names the charity and the token’s scopes, and never caches an answer', async () => {
    const res = await api({ verify: async () => holder(['fundraising', 'casework']) }).request(get())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { charity: 'Otter Trust', version: 'v1', scopes: ['fundraising', 'casework'] } })
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
  it('hides anything that goes wrong, and logs it without the request', async () => {
    const logged: string[] = []
    // TX is not a database: the route's query throws.
    const res = await api({ log: (m) => logged.push(m) }).request(get('/people'))
    expect(res.status).toBe(500)
    expect(await codeOf(res)).toBe('server_error')
    expect(logged).toEqual(['api v1 request failed'])
  })
})

describe('the shared API hostname', () => {
  const ALPHA = { tenantId: 'alpha', tenantName: 'Alpha Trust', status: 'active' as const }
  const shared = (over: Partial<ApiDeps> = {}) => api({
    apiHost: () => 'api.example', hostTenant: async () => { throw new Error('the API hostname is no charity’s') },
    tokenTenant: async (raw) => (raw === GOOD ? ALPHA : null), ...over,
  })
  const ask = (path = '', token: string | null = GOOD, method = 'GET') =>
    new Request(`https://api.example/v1${path}`, { method, headers: { host: 'api.example', ...(token && { authorization: `Bearer ${token}` }) } })

  it('serves the token’s own charity under /v1, in that charity’s scope', async () => {
    const seen: string[] = []
    const res = await shared({ withTenant: async (t, fn) => { seen.push(t); return fn(TX) }, verify: async (_d, t) => ({ ...holder(), tenantId: t }) }).request(ask())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { charity: 'Alpha Trust', version: 'v1', scopes: ['people'] } })
    expect(seen).toEqual(['alpha'])
    expect(res.headers.get('cache-control')).toBe('no-store')
  })
  it('answers 401 for no token, an unknown one, a suspended charity’s and the platform’s, without opening a scope', async () => {
    let opened = false
    const closed = { withTenant: async () => { opened = true; throw new Error('no') } }
    for (const [token, tenant] of [[null, null], ['ge_api_nope', null], [GOOD, null], [GOOD, { ...ALPHA, status: 'suspended' as const }], [GOOD, { ...ALPHA, tenantId: 'platform' }]] as const) {
      const res = await shared({ ...closed, tokenTenant: async () => tenant }).request(ask('/people', token))
      expect(res.status).toBe(401)
      expect(res.headers.get('www-authenticate')).toMatch(/^Bearer /)
    }
    expect(opened).toBe(false)
  })
  it('still verifies the token in its charity: a revoked one is 401', async () => {
    expect((await shared({ verify: async () => null }).request(ask())).status).toBe(401)
  })
  it('is GET only and rate limited per address before the token is read', async () => {
    let read = false
    const spy = { tokenTenant: async () => { read = true; return ALPHA } }
    const post = await shared(spy).request(ask('/people', GOOD, 'POST'))
    expect(post.status).toBe(405)
    const keys: string[] = []
    const res = await shared({ ...spy, ipLimiter: () => ({ limit: async (k) => { keys.push(k); return { success: false } } }) }).request(ask())
    expect(res.status).toBe(429)
    expect(keys[0]).toMatch(/^api:/)
    expect(read).toBe(false)
  })
  it('keeps scopes, the token limit and the billing hold', async () => {
    expect((await shared().request(ask('/donations'))).status).toBe(403)
    expect((await shared({ tokenLimiter: () => stop }).request(ask())).status).toBe(429)
    expect(await codeOf(await shared({ onHold: async () => true }).request(ask()))).toBe('on_hold')
  })
  it('describes itself without a token, at the address it was fetched from', async () => {
    const res = await shared().request(ask('/openapi.json', null))
    const doc = (await res.json()) as { info: { title: string }; servers: unknown }
    expect(doc.info.title).toBe('Good Eggs API')
    expect(doc.servers).toEqual([{ url: 'https://api.example/v1' }])
  })
  it('leaves a charity’s own hostname as it was, and answers 404 outside /v1 and /api/v1', async () => {
    const own = api({ apiHost: () => 'api.example' })
    expect((await own.request(get())).status).toBe(200)
    for (const path of ['/v2', '/people', '/docs/x']) {
      const res = await shared().request(new Request(`https://api.example${path}`, { headers: { host: 'api.example' } }))
      expect(res.status, path).toBe(404)
      expect(await codeOf(res)).toBe('not_found')
    }
  })
})

describe('scopes', () => {
  const scoped = API_ENDPOINTS.filter((e) => e.scope !== null)
  it.each(scoped.map((e) => [e.path, e.scope!] as const))('%s answers 403 forbidden to a token without %s, before it reads anything or looks at the id', async (path, scope) => {
    const app = api({ verify: async () => holder(API_SCOPES.filter((s) => s !== scope)) })
    for (const id of ['1', 'abc']) {
      const res = await app.request(get(path.replace('{id}', id)))
      expect(res.status).toBe(403)
      expect(await codeOf(res)).toBe('forbidden')
    }
  })
  it('covers every data endpoint: only the connection test and the feature list need none', () => {
    expect(API_ENDPOINTS.filter((e) => e.scope === null).map((e) => e.path)).toEqual(['', '/features'])
  })
  it('drop anything unknown from a stored list (fail closed)', () => {
    expect(parseScopes(['casework', 'website', 'people', 'people', 7])).toEqual(['people', 'casework'])
    expect(parseScopes(null)).toEqual([])
  })
})

describe('parameters', () => {
  const all = api({ verify: async () => holder([...API_SCOPES]) })
  const lists = API_ENDPOINTS.filter((e) => e.params.some((p) => p.name === 'limit')).map((e) => e.path.replace('{id}', '1'))
  it.each(['limit=0', `limit=${API_PAGE_MAX + 1}`, 'limit=abc', 'limit=1.5', 'after=0', 'after=-1', 'after=x', 'updated_since=yesterday', 'updated_since=2026-13-45', 'updated_since=1'])('every list refuses ?%s with 400', async (qs) => {
    expect(lists.length).toBe(6)
    for (const path of lists) {
      const res = await all.request(get(`${path}?${qs}`))
      expect(res.status, path).toBe(400)
      expect(await codeOf(res)).toBe('bad_request')
    }
  })
  it.each(['abc', '0', '-1', '1.5', '99999999999', '1%20or%201=1'])('answers 404 for the id %s without a query', async (id) => {
    for (const e of API_ENDPOINTS.filter((x) => x.path.includes('{id}'))) expect((await all.request(get(e.path.replace('{id}', id)))).status, e.path).toBe(404)
  })
})

describe('/api/v1/openapi.json', () => {
  it('describes the charity’s API without a token: every endpoint, the bearer scheme, the charity’s own address', async () => {
    const res = await api().request(get('/openapi.json', null))
    expect(res.status).toBe(200)
    const doc = (await res.json()) as { openapi: string; info: { title: string }; servers: unknown; paths: Record<string, { get: { responses: object } }> }
    expect(doc.openapi).toBe('3.1.0')
    expect(doc.info.title).toBe('Otter Trust API')
    expect(doc.servers).toEqual([{ url: 'https://otter.example/api/v1' }])
    expect(Object.keys(doc.paths)).toEqual(API_ENDPOINTS.map((e) => e.path || '/'))
    for (const p of Object.values(doc.paths)) expect(Object.keys(p.get.responses)).toEqual(expect.arrayContaining(['200', '401', '403', '429']))
  })
  it('follows the hostname, method and rate rules', async () => {
    expect((await api({ hostTenant: async () => null }).request(get('/openapi.json', null))).status).toBe(404)
    expect((await api().request(get('/openapi.json', null, 'POST'))).status).toBe(405)
    expect((await api({ ipLimiter: () => stop }).request(get('/openapi.json', null))).status).toBe(429)
  })
})

describe('/docs', () => {
  it('serves the browsable reference without a token, pointed at the OpenAPI file, with its script pinned', async () => {
    const res = await api().request(new Request('https://api.example/docs', { headers: { host: 'api.example' } }))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/^text\/html/)
    const html = await res.text()
    expect(html).toContain('/v1/openapi.json')
    expect(html).toContain('Good Eggs API')
    expect(html).toMatch(/cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference@\d+\.\d+\.\d+/)
    expect(html).not.toMatch(/api-reference(@latest)?["/]/)
  })
  it('is where the bare address leads', async () => {
    const res = await api().request(new Request('https://api.example/', { headers: { host: 'api.example' } }))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('/docs')
  })
})

describe('the pieces', () => {
  it('reads a bearer token of the right shape only', () => {
    expect(bearerOf(new Headers({ authorization: `Bearer ${GOOD}` }))).toBe(GOOD)
    expect(bearerOf(new Headers({ authorization: 'Basic abc' }))).toBeNull()
    expect(GOOD).toMatch(API_TOKEN_SHAPE)
    expect('ge_mcp_abc').not.toMatch(API_TOKEN_SHAPE)
  })
  it('normalises hostnames and refuses odd ones', () => {
    expect(normaliseHost('Otter.Example:443')).toBe('otter.example')
    expect(normaliseHost('otter.example.')).toBe('otter.example')
    for (const bad of ['', '..', '-x.example', 'a b', 'a/b', 'ottKer.example'.replace('K', 'K')]) expect(normaliseHost(bad)).toBeNull()
  })
  it('resolves a hostname once a minute, never a local one in production, and falls back to DEFAULT_TENANT only in development', async () => {
    let lookups = 0
    const row = { tenantId: 'otter', tenantName: 'Otter Trust', status: 'active' }
    const deps = { byHost: async (h: string) => { lookups++; return h === 'otter.test' ? row : null }, byId: async () => row, now: () => 1000, env: {} }
    expect(await resolveTenant('otter.test', deps)).toMatchObject({ tenantId: 'otter', status: 'active' })
    await resolveTenant('otter.test', deps)
    expect(lookups).toBe(1)
    expect(await resolveTenant('a.localhost', { ...deps, env: { APP_ENV: 'production', DEFAULT_TENANT: 'otter' } })).toBeNull()
    expect(await resolveTenant('b.localhost', { ...deps, env: { DEFAULT_TENANT: 'otter' } })).toMatchObject({ tenantId: 'otter' })
    expect(await resolveTenant('c.localhost', deps)).toBeNull()
    expect(await resolveTenant('held.test', { ...deps, byHost: async () => ({ ...row, status: 'archived' }) })).toMatchObject({ status: 'suspended' })
  })
  it('holds only a priced, unexempt, real charity that Stripe has given up on', () => {
    const row = { pricePence: 1000, status: 'unpaid', cancelledUnpaid: false, holdWaivedAt: null, billingExempt: false }
    expect(onHold(row, false)).toBe(true)
    expect(onHold({ ...row, status: 'cancelled', cancelledUnpaid: true }, false)).toBe(true)
    for (const free of [{ ...row, status: 'past_due' }, { ...row, status: 'cancelled' }, { ...row, billingExempt: true }, { ...row, pricePence: null }, { ...row, holdWaivedAt: new Date() }]) expect(onHold(free, false)).toBe(false)
    expect(onHold(row, true)).toBe(false)
    expect(onHold(null, false)).toBe(false)
  })
  it('believes the edge’s address only with the shared secret', () => {
    const h = new Headers({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2', 'x-edge-client-ip': '9.9.9.9', 'x-edge-secret': 's3' })
    expect(clientIp(h, {})).toBe('1.1.1.1')
    expect(clientIp(h, { EDGE_PROXY_SECRET: 's3' })).toBe('9.9.9.9')
    expect(clientIp(h, { EDGE_PROXY_SECRET: 'other' })).toBe('2.2.2.2')
  })
  it('counts requests in a sliding window', async () => {
    let t = 0
    const l = memoryLimiter(2, 1000, () => t)
    expect([(await l.limit('a')).success, (await l.limit('a')).success, (await l.limit('a')).success, (await l.limit('b')).success]).toEqual([true, true, false, true])
    t = 1001
    expect((await l.limit('a')).success).toBe(true)
  })
})
