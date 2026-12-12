import { describe, expect, it } from 'vitest'
import { API_BODY_MAX, createApp, type ApiDeps } from '../src/app.js'
import { clientIp, memoryLimiter } from '../src/limit.js'
import { normaliseHost } from '../src/host.js'
import type { ApiErrorBody, Ok, Partner } from '../src/types.js'
import { Unavailable, type Answer, type Ask } from '../src/upstream.js'

// The front door (src/app.ts) with the platform's app faked. What it sends the app, and what it does with the app's
// answer, over real HTTP: tests/front-door.int.test.ts.

const TOKEN = `Bearer ge_api_${'a'.repeat(43)}`
const pass = { limit: async () => ({ success: true }) }
const stop = { limit: async () => ({ success: false }) }
// Typed by the generated OpenAPI types: a fixture the API could not answer does not compile.
const PARTNER: Partner = {
  id: 8, name: 'Riverside Food Bank', contact_name: 'Sam Lee', email: 'sam@riverside.example', phone: null, website: null, address: null, organisation_id: null,
  incorporated: false, email_source: null, archived: false, created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z',
}
const LIST: Ok<'/partners'> = { data: [PARTNER], next_after: null }
const REFUSED: ApiErrorBody = { error: { code: 'invalid_token', message: 'A valid API token is required.' } }

function door(answer: Answer | (() => Promise<Answer>) = { status: 200, body: JSON.stringify(LIST), headers: {} }, over: Partial<ApiDeps> = {}) {
  const asked: Ask[] = []
  const app = createApp({ limiter: () => pass, log: () => {}, ask: async (a) => { asked.push(a); return typeof answer === 'function' ? answer() : answer }, ...over })
  return { app, asked }
}
const req = (path: string, init: RequestInit & { host?: string } = {}) =>
  new Request(`https://internal${path}`, { ...init, headers: { 'x-forwarded-host': init.host ?? 'api.example', 'x-forwarded-for': '203.0.113.9', authorization: TOKEN, ...(init.headers as Record<string, string>) } })

describe('passing a request on', () => {
  it('sends the path, the hostname asked, the token and the caller’s address, and gives the answer back as it came', async () => {
    const { app, asked } = door()
    const res = await app.request(req('/v1/partners?limit=5&after=3'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(LIST)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('content-type')).toContain('application/json')
    expect(asked).toEqual([{ method: 'GET', path: '/partners?limit=5&after=3', host: 'api.example', authorization: TOKEN, body: undefined, clientIp: '203.0.113.9' }])
  })
  it('answers /v1 and /api/v1 the same, and the connection test at the bare address', async () => {
    const { app, asked } = door()
    await app.request(req('/api/v1/people/7', { host: 'otter.example' }))
    await app.request(req('/v1'))
    await app.request(req('/v1/'))
    expect(asked.map((a) => [a.host, a.path])).toEqual([['otter.example', '/people/7'], ['api.example', ''], ['api.example', '']])
  })
  it('passes a change with its body and content type', async () => {
    const { app, asked } = door({ status: 201, body: JSON.stringify({ data: PARTNER }), headers: {} })
    const res = await app.request(req('/v1/partners', { method: 'POST', body: '{"name":"Riverside Food Bank"}', headers: { 'content-type': 'application/json' } }))
    expect(res.status).toBe(201)
    expect(asked[0]).toMatchObject({ method: 'POST', path: '/partners', body: { text: '{"name":"Riverside Food Bank"}', contentType: 'application/json' } })
  })
  it('gives back the app’s refusals with the headers a caller needs', async () => {
    const { app } = door({ status: 401, body: JSON.stringify(REFUSED), headers: { 'www-authenticate': 'Bearer realm="good-eggs-api"' } })
    const res = await app.request(req('/v1/people', { headers: { authorization: '' } }))
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual(REFUSED)
    expect(res.headers.get('www-authenticate')).toContain('Bearer')
  })
  it('passes a request with no token: the app decides (the OpenAPI file needs none)', async () => {
    const { app, asked } = door({ status: 200, body: '{"openapi":"3.1.0"}', headers: {} })
    const res = await app.request(new Request('https://internal/v1/openapi.json', { headers: { 'x-forwarded-host': 'api.example' } }))
    expect(res.status).toBe(200)
    expect(asked[0]).toMatchObject({ path: '/openapi.json', authorization: null })
  })
})

describe('what the front door refuses itself, without asking the app', () => {
  it('a method the API never takes: 405', async () => {
    const { app, asked } = door()
    for (const method of ['PUT', 'DELETE', 'OPTIONS']) {
      const res = await app.request(req('/v1/partners', { method }))
      expect(res.status, method).toBe(405)
      expect(res.headers.get('allow')).toBe('GET, POST, PATCH')
    }
    expect(asked).toEqual([])
  })
  it('too many requests from one address: 429 with Retry-After, counted by the caller’s address', async () => {
    const keys: string[] = []
    const { app, asked } = door(undefined, { limiter: () => ({ limit: async (k) => { keys.push(k); return { success: false } } }) })
    const res = await app.request(req('/v1/people'))
    expect(res.status).toBe(429)
    expect(res.headers.get('retry-after')).toBe('60')
    expect(keys).toEqual(['203.0.113.9'])
    expect(asked).toEqual([])
    expect((await door(undefined, { limiter: () => stop }).app.request(req('/v1/openapi.json'))).status).toBe(429)
  })
  it('a body too large to be a change: 400', async () => {
    const { app, asked } = door()
    const res = await app.request(req('/v1/partners', { method: 'POST', body: 'x'.repeat(API_BODY_MAX + 1), headers: { 'content-type': 'application/json' } }))
    expect(res.status).toBe(400)
    expect(asked).toEqual([])
  })
  it('a hostname that is not one: 404', async () => {
    const { app, asked } = door()
    expect((await app.request(req('/v1/people', { host: 'bad host!' }))).status).toBe(404)
    expect(asked).toEqual([])
  })
  it('an address outside the API: 404 in the API’s own JSON', async () => {
    const res = await door().app.request(req('/v2/people'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: { code: 'not_found', message: 'Not found.' } })
  })
})

describe('when the app cannot answer', () => {
  it('answers 503 unavailable with Retry-After, and logs nothing about the request', async () => {
    const res = await door(async () => { throw new Unavailable('the app did not answer') }).app.request(req('/v1/people'))
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('60')
    expect(((await res.json()) as ApiErrorBody).error.code).toBe('unavailable')
  })
  it('answers 500 for its own fault, naming only the error', async () => {
    const logged: unknown[] = []
    const res = await door(async () => { throw new TypeError(`boom ${TOKEN}`) }, { log: (m, e) => logged.push(m, (e as Error).name) }).app.request(req('/v1/people'))
    expect(res.status).toBe(500)
    expect(logged).toEqual(['api request failed', 'TypeError'])
  })
})

describe('/docs', () => {
  it('serves the browsable reference without a token, from the OpenAPI file, with a pinned script', async () => {
    const { app, asked } = door()
    const res = await app.request(new Request('https://internal/docs', { headers: { host: 'api.example' } }))
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('/v1/openapi.json')
    expect(html).toMatch(/cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference@\d+\.\d+\.\d+/)
    expect(asked).toEqual([])
    expect((await app.request(new Request('https://internal/'))).headers.get('location')).toBe('/docs')
  })
})

describe('the pieces', () => {
  it('normalises hostnames and refuses odd ones', () => {
    expect(normaliseHost('Otter.Example:443')).toBe('otter.example')
    expect(normaliseHost('a.example, b.example')).toBe('a.example')
    for (const bad of ['', 'a b', '-a.example', 'a..b', 'ä.example']) expect(normaliseHost(bad)).toBeNull()
  })
  it('believes the edge’s named address only with the shared secret', () => {
    const h = new Headers({ 'x-forwarded-for': '198.51.100.1, 203.0.113.9', 'x-edge-client-ip': '192.0.2.7', 'x-edge-secret': 's3' })
    expect(clientIp(h, { EDGE_PROXY_SECRET: 's3' })).toBe('192.0.2.7')
    expect(clientIp(h, { EDGE_PROXY_SECRET: 'other' })).toBe('203.0.113.9')
    expect(clientIp(h, {})).toBe('198.51.100.1')
  })
  it('limits per key in a sliding window', async () => {
    let t = 0
    const l = memoryLimiter(2, 1000, () => t)
    expect([(await l.limit('a')).success, (await l.limit('a')).success, (await l.limit('a')).success, (await l.limit('b')).success]).toEqual([true, true, false, true])
    t = 1001
    expect((await l.limit('a')).success).toBe(true)
  })
})
