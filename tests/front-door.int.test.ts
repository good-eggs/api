import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { serve } from '@hono/node-server'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { askApp } from '../src/upstream.js'

// The whole service over real HTTP: a caller, this front door, and a stand-in for the platform's app that records
// what reached it. No database anywhere: this service has none. The app's own side is tested in its repository.

type Seen = { method: string; url: string; headers: IncomingMessage['headers']; body: string }
const seen: Seen[] = []
let stub: Server
let door: ReturnType<typeof serve>
let base: string
const TOKEN = `Bearer ge_api_${'b'.repeat(43)}`

beforeAll(async () => {
  stub = createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      seen.push({ method: req.method!, url: req.url!, headers: req.headers, body })
      const send = (status: number, json: unknown, headers: Record<string, string> = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(typeof json === 'string' ? json : JSON.stringify(json)) }
      if (req.url === '/api/v1/broken') { res.writeHead(502, { 'content-type': 'text/html' }); return res.end('<html>Bad gateway</html>') }
      if (req.url === '/api/v1/moved') { res.writeHead(307, { location: 'https://elsewhere.example/' }); return res.end() }
      if (!req.headers.authorization && req.url !== '/api/v1/openapi.json') return send(401, { error: { code: 'invalid_token', message: 'A valid API token is required.' } }, { 'www-authenticate': 'Bearer realm="good-eggs-api"' })
      if (req.method === 'POST') return send(201, { data: { id: 9, ...JSON.parse(body) } })
      return send(200, { data: { host: req.headers['x-forwarded-host'], path: req.url } }, { 'set-cookie': 'session=1' })
    })
  })
  await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
  const env = { APP_ORIGIN: `http://127.0.0.1:${(stub.address() as AddressInfo).port}`, EDGE_PROXY_SECRET: 'int-secret' }
  const app = createApp({ limiter: () => ({ limit: async () => ({ success: true }) }), ask: (a) => askApp(a, { env }), log: () => {} })
  await new Promise<void>((r) => { door = serve({ fetch: app.fetch, port: 0, hostname: '127.0.0.1' }, () => r()) })
  base = `http://127.0.0.1:${(door.address() as AddressInfo).port}`
})
afterAll(() => { door.close(); stub.close() })

const call = (path: string, init: RequestInit = {}) => fetch(`${base}${path}`, { ...init, headers: { 'x-forwarded-host': 'api.int.test', 'x-forwarded-for': '203.0.113.9', ...(init.headers as Record<string, string>) } })

describe('the front door over real HTTP', () => {
  it('passes a read to the app’s /api/v1 with the hostname asked, the token and the caller’s address', async () => {
    const res = await call('/v1/partners?limit=2', { headers: { authorization: TOKEN } })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ data: { host: 'api.int.test', path: '/api/v1/partners?limit=2' } })
    const last = seen.at(-1)!
    expect(last).toMatchObject({ method: 'GET', url: '/api/v1/partners?limit=2', body: '' })
    expect(last.headers).toMatchObject({ authorization: TOKEN, 'x-forwarded-host': 'api.int.test', 'x-edge-client-ip': '203.0.113.9', 'x-edge-secret': 'int-secret' })
  })
  it('does not pass the app’s cookies or other headers back', async () => {
    const res = await call('/v1/people', { headers: { authorization: TOKEN } })
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })
  it('does not pass the caller’s cookies or other headers on', async () => {
    await call('/v1/people', { headers: { authorization: TOKEN, cookie: 'session=abc', 'x-edge-secret': 'forged', 'x-tenant-id': 'other' } })
    const last = seen.at(-1)!
    expect(last.headers.cookie).toBeUndefined()
    expect(last.headers['x-tenant-id']).toBeUndefined()
    expect(last.headers['x-edge-secret']).toBe('int-secret')
  })
  it('passes a change with its body, and the app’s 201 back', async () => {
    const res = await call('/v1/partners', { method: 'POST', headers: { authorization: TOKEN, 'content-type': 'application/json' }, body: '{"name":"Riverside Food Bank"}' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ data: { id: 9, name: 'Riverside Food Bank' } })
    expect(seen.at(-1)).toMatchObject({ method: 'POST', url: '/api/v1/partners', body: '{"name":"Riverside Food Bank"}' })
  })
  it('gives back a 401 with its Bearer challenge', async () => {
    const res = await call('/v1/people')
    expect(res.status).toBe(401)
    expect(res.headers.get('www-authenticate')).toContain('Bearer')
  })
  it('serves the OpenAPI file without a token, and a charity’s own hostname under /api/v1', async () => {
    expect((await call('/v1/openapi.json')).status).toBe(200)
    const res = await call('/api/v1/people', { headers: { authorization: TOKEN, 'x-forwarded-host': 'otter.int.test' } })
    expect(await res.json()).toEqual({ data: { host: 'otter.int.test', path: '/api/v1/people' } })
  })
  it('answers 503, never the app’s page or redirect, when the app is unwell', async () => {
    for (const path of ['/v1/broken', '/v1/moved']) {
      const res = await call(path, { headers: { authorization: TOKEN }, redirect: 'manual' })
      expect(res.status, path).toBe(503)
      expect(res.headers.get('location')).toBeNull()
      expect(await res.json()).toEqual({ error: { code: 'unavailable', message: expect.any(String) } })
    }
  })
  it('refuses DELETE itself, and never asks the app', async () => {
    const before = seen.length
    expect((await call('/v1/partners/3', { method: 'DELETE', headers: { authorization: TOKEN } })).status).toBe(405)
    expect(seen.length).toBe(before)
  })
})
