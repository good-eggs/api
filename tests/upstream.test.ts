import { describe, expect, it } from 'vitest'
import { askApp, type Ask } from '../src/upstream.js'

// How a request reaches the platform's app (src/upstream.ts), with fetch faked.

const TOKEN = `Bearer ge_api_${'a'.repeat(43)}`
const ask: Ask = { method: 'PATCH', path: '/partners/8', host: 'api.example', authorization: TOKEN, body: { text: '{"name":"x"}', contentType: 'application/json' }, clientIp: '203.0.113.9' }
const env = { APP_ORIGIN: 'https://app.internal/', EDGE_PROXY_SECRET: 's3' }
const answer = (status: number, body: string, headers: Record<string, string> = {}) => (async () => new Response(body, { status, headers })) as never

describe('asking the app', () => {
  it('goes to APP_ORIGIN and nowhere else, naming the hostname asked and the caller’s address', async () => {
    const calls: { url: string; init: RequestInit }[] = []
    const res = await askApp(ask, { env, fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response('{"data":{"id":8}}', { status: 200 }) }) as never })
    expect(res).toEqual({ status: 200, body: '{"data":{"id":8}}', headers: {} })
    expect(calls).toHaveLength(1)
    expect(calls[0]!.url).toBe('https://app.internal/api/v1/partners/8')
    expect(calls[0]!.init).toMatchObject({ method: 'PATCH', body: '{"name":"x"}', redirect: 'manual' })
    expect(calls[0]!.init.headers).toEqual({ 'x-forwarded-host': 'api.example', authorization: TOKEN, 'content-type': 'application/json', 'x-edge-client-ip': '203.0.113.9', 'x-edge-secret': 's3' })
  })
  it('sends no token, body or caller’s address it was not given', async () => {
    let init: RequestInit | undefined
    await askApp({ method: 'GET', path: '/openapi.json', host: 'api.example', authorization: null, clientIp: '203.0.113.9' }, {
      env: { APP_ORIGIN: 'https://app.internal' }, fetch: (async (_u: string, i: RequestInit) => { init = i; return new Response('{"openapi":"3.1.0"}') }) as never,
    })
    expect(init!.headers).toEqual({ 'x-forwarded-host': 'api.example' })
    expect(init!.body).toBeUndefined()
  })
  it('gives back refusals and the app’s own 500 as they came, with the headers a caller needs and no others', async () => {
    const res = await askApp(ask, { env, fetch: answer(429, '{"error":{"code":"rate_limited","message":"x"}}', { 'retry-after': '60', 'set-cookie': 'a=b', 'x-powered-by': 'x' }) })
    expect(res).toEqual({ status: 429, body: '{"error":{"code":"rate_limited","message":"x"}}', headers: { 'retry-after': '60' } })
    expect((await askApp(ask, { env, fetch: answer(405, '{"error":{}}', { allow: 'GET, POST' }) })).headers).toEqual({ allow: 'GET, POST' })
    expect((await askApp(ask, { env, fetch: answer(500, '{"error":{"code":"server_error","message":"x"}}') })).status).toBe(500)
  })
  it('is unavailable, without asking, when APP_ORIGIN is unset', async () => {
    let asked = false
    await expect(askApp(ask, { env: {}, fetch: (async () => { asked = true; return new Response('{}') }) as never })).rejects.toMatchObject({ name: 'Unavailable' })
    expect(asked).toBe(false)
  })
  it('is unavailable when the app answers a page, a redirect, a list, nothing, or not at all', async () => {
    const bad = [answer(502, '<html>'), answer(200, '<html>login</html>'), answer(307, '{"to":"/login"}'), answer(200, '[]'), answer(200, ''), answer(200, 'null'),
      (async () => { throw new Error('ECONNREFUSED') }) as never]
    for (const fetch of bad) await expect(askApp(ask, { env, fetch })).rejects.toMatchObject({ name: 'Unavailable' })
  })
})
