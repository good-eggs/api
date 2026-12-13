import { describe, expect, expectTypeOf, it } from 'vitest'
import { createClient, DEFAULT_BASE_URL, GoodEggsApiError, type Account, type NewPartner, type Page, type Partner, type PartnerChanges, type Person, type PersonWithConsents } from '../src/index.js'

const id = (n: number) => `0193b3a0-7c1e-7000-8000-${String(n).padStart(12, '0')}`
const P8 = id(8)
const TOKEN = `ge_api_${'a'.repeat(43)}`
const PARTNER: Partner = {
  id: P8, name: 'Riverside Food Bank', contact_name: 'Sam Lee', email: 'sam@riverside.example', phone: null, website: null, address: null, organisation_id: null,
  incorporated: false, email_source: null, archived: false, created_at: '2026-12-01T10:00:00.000Z', updated_at: '2026-12-01T10:00:00.000Z',
}
type Call = { url: string; method: string; headers: Record<string, string>; body: string | undefined }

function fake(answers: (unknown | Response)[]) {
  const calls: Call[] = []
  const send = (async (url: URL | string, init: RequestInit = {}) => {
    calls.push({ url: String(url), method: init.method ?? 'GET', headers: Object.fromEntries(new Headers(init.headers)), body: init.body as string | undefined })
    const next = answers.shift()
    return next instanceof Response ? next : new Response(JSON.stringify(next), { status: 200 })
  }) as typeof fetch
  return { api: createClient({ token: TOKEN, fetch: send }), calls }
}

describe('the client', () => {
  it('asks the public address with the token, and answers a list as a page', async () => {
    const { api, calls } = fake([{ data: [PARTNER], next_after: P8 }])
    const page = await api.partners.list({ limit: 1, updated_since: '2026-12-01' })
    expect(page).toEqual({ data: [PARTNER], next_after: P8 })
    expect(calls).toEqual([{ url: `${DEFAULT_BASE_URL}/partners?limit=1&updated_since=2026-12-01`, method: 'GET', headers: { authorization: `Bearer ${TOKEN}`, accept: 'application/json' }, body: undefined }])
  })
  it('answers one record without its wrapper', async () => {
    const { api, calls } = fake([{ data: PARTNER }, { data: { charity: 'Otter Trust', version: 'v1', scopes: ['people'] } }])
    expect(await api.partners.get(P8)).toEqual(PARTNER)
    expect((await api.whoami()).charity).toBe('Otter Trust')
    expect(calls.map((c) => c.url)).toEqual([`${DEFAULT_BASE_URL}/partners/${P8}`, DEFAULT_BASE_URL])
  })
  it('walks every page with all(), passing each next_after on', async () => {
    const { api, calls } = fake([{ data: [{ ...PARTNER, id: id(1) }, { ...PARTNER, id: id(2) }], next_after: id(2) }, { data: [{ ...PARTNER, id: id(3) }], next_after: null }])
    const ids: string[] = []
    for await (const p of api.partners.all({ limit: 2 })) ids.push(p.id)
    expect(ids).toEqual([id(1), id(2), id(3)])
    expect(calls.map((c) => c.url)).toEqual([`${DEFAULT_BASE_URL}/partners?limit=2`, `${DEFAULT_BASE_URL}/partners?limit=2&after=${id(2)}`])
  })
  it('sends a change as JSON: POST to add, PATCH to edit', async () => {
    const { api, calls } = fake([new Response(JSON.stringify({ data: PARTNER }), { status: 201 }), { data: { ...PARTNER, phone: '01632 960000' } }])
    expect(await api.partners.create({ name: 'Riverside Food Bank' })).toEqual(PARTNER)
    expect((await api.partners.update(P8, { phone: '01632 960000' })).phone).toBe('01632 960000')
    expect(calls.map((c) => [c.method, c.url, c.body, c.headers['content-type']])).toEqual([
      ['POST', `${DEFAULT_BASE_URL}/partners`, '{"name":"Riverside Food Bank"}', 'application/json'],
      ['PATCH', `${DEFAULT_BASE_URL}/partners/${P8}`, '{"phone":"01632 960000"}', 'application/json'],
    ])
  })
  it('reaches every part of the API at its own address', async () => {
    const { api, calls } = fake(Array.from({ length: 12 }, () => ({ data: [], next_after: null })))
    await api.features(); await api.people.list(); await api.people.get(id(3)); await api.volunteers.list(); await api.donations.list(); await api.donations.get(id(4))
    await api.events.list(); await api.events.get(id(5)); await api.events.attendance(id(5)).list(); await api.cases.list(); await api.cases.get(id(6)); await api.organisations.list()
    expect(calls.map((c) => c.url.replace(DEFAULT_BASE_URL, ''))).toEqual(['/features', '/people', `/people/${id(3)}`, '/volunteers', '/donations', `/donations/${id(4)}`, '/events', `/events/${id(5)}`, `/events/${id(5)}/attendance`, '/cases', `/cases/${id(6)}`, '/organisations'])
  })
  it('keeps two clients apart: each sends its own token to its own address', async () => {
    const seen: string[] = []
    const send = (async (url: URL | string, init: RequestInit = {}) => { seen.push(`${new Headers(init.headers).get('authorization')} ${String(url)}`); return new Response('{"data":[],"next_after":null}') }) as typeof fetch
    const a = createClient({ token: 'ge_api_a', fetch: send })
    const b = createClient({ token: 'ge_api_b', baseUrl: 'https://otter.example/api/v1', fetch: send })
    await Promise.all([a.people.list(), b.people.list(), a.cases.list()])
    expect(seen).toEqual([`Bearer ge_api_a ${DEFAULT_BASE_URL}/people`, 'Bearer ge_api_b https://otter.example/api/v1/people', `Bearer ge_api_a ${DEFAULT_BASE_URL}/cases`])
  })
  it('works against a charity’s own address', async () => {
    const calls: string[] = []
    const api = createClient({ token: TOKEN, baseUrl: 'https://otter.example/api/v1/', fetch: (async (u: URL) => { calls.push(String(u)); return new Response('{"data":[],"next_after":null}') }) as never })
    await api.people.list()
    expect(calls).toEqual(['https://otter.example/api/v1/people'])
  })
  it('throws a refusal as GoodEggsApiError, with the code, the fields at fault and how long to wait', async () => {
    const { api } = fake([
      new Response(JSON.stringify({ error: { code: 'bad_request', message: 'Check the fields.', fields: { email: 'Enter a valid email address.' } } }), { status: 400 }),
      new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'Too many requests.' } }), { status: 429, headers: { 'retry-after': '60' } }),
      new Response('<html>Bad gateway</html>', { status: 502 }),
      new Response('not json', { status: 200 }),
    ])
    await expect(api.partners.create({ name: 'x', email: 'nope' })).rejects.toMatchObject({ name: 'GoodEggsApiError', status: 400, code: 'bad_request', message: 'Check the fields.', fields: { email: 'Enter a valid email address.' } })
    await expect(api.people.list()).rejects.toMatchObject({ status: 429, code: 'rate_limited', retryAfter: 60 })
    await expect(api.people.list()).rejects.toMatchObject({ status: 502, code: 'unknown' })
    await expect(api.people.list()).rejects.toBeInstanceOf(GoodEggsApiError)
  })
  it('refuses an id that is not the text the API gives before it asks, and a missing token when it is made', async () => {
    const { api, calls } = fake([])
    for (const bad of ['8', '', 'abc', `${P8}x`, `../${P8}`, 8 as unknown as string]) expect(() => api.partners.get(bad)).toThrow(TypeError)
    expect(calls).toEqual([])
    expect(() => createClient({ token: '' })).toThrow(TypeError)
  })
})

describe('the types, which are generated from the API’s description', () => {
  it('are real shapes, not `never` or `any`', () => {
    const { api } = fake([])
    expectTypeOf(api.partners.list).returns.resolves.toEqualTypeOf<Page<Partner>>()
    expectTypeOf(api.people.get).returns.resolves.toEqualTypeOf<PersonWithConsents>()
    expectTypeOf<PersonWithConsents>().toMatchTypeOf<Person>()
    expectTypeOf<PersonWithConsents['consents']>().toBeArray()
    expectTypeOf<Account['scopes']>().toBeArray()
    expectTypeOf<NewPartner['name']>().toEqualTypeOf<string>()
    expectTypeOf<PartnerChanges['name']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<Partner['archived']>().toEqualTypeOf<boolean>()
    expectTypeOf<Partner>().not.toBeAny()
    expectTypeOf<NewPartner>().not.toBeNever()
    // @ts-expect-error a partner has no notes: the API never serves them
    PARTNER.notes
    // @ts-expect-error a new partner needs a name
    const missing: NewPartner = { email: 'a@b.example' }
    void missing
  })
})
