import { randomBytes } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../src/app.js'
import { closeDb, getDb, withTenant } from '../src/db/client.js'
import * as schema from '../src/db/schema.js'
import { hostOfTenant, type Change } from '../src/forward.js'
import { hashToken } from '../src/tokens.js'

// The whole service against a real Postgres that the main repo migrated (see vitest.int.config.ts), connected as the
// app's own role so row-level security applies. Two made-up charities, each with its own records and tokens.

const run = Math.random().toString(36).slice(2, 8)
const A = `apia${run}`
const B = `apib${run}`
const HOST_A = `${A}.int.test`
const HOST_B = `${B}.int.test`
// New tokens every run: the database may still hold an earlier run's charities.
const token = () => `ge_api_${randomBytes(32).toString('base64url')}`
const T = { people: token(), money: token(), all: token(), revoked: token(), expired: token(), noTwoFactor: token(), other: token(), orgs: token(), orgsWrite: token() }
let ann: number, cat: number, eventId: number, caseId: number, giftId: number, partnerId: number, orgId: number, otherPartnerId: number

const pass = { limit: async () => ({ success: true }) }
const API_HOST = 'api.int.test'
/** Changes the service sent on. The platform's app is not here: its side is tested in the main repository. */
const sent: { tenantId: string; change: Change }[] = []
const app = createApp({
  ipLimiter: () => pass, tokenLimiter: () => pass, apiHost: () => API_HOST,
  forward: async (tenantId, change) => { sent.push({ tenantId, change }); return { status: 201, body: { data: { id: 1 } } } },
})
const call = async (host: string, path: string, bearer?: string) => {
  const res = await app.request(new Request(`https://${host}/api/v1${path}`, { headers: { 'x-forwarded-host': host, ...(bearer && { authorization: `Bearer ${bearer}` }) } }))
  return { status: res.status, body: (await res.json()) as { data?: any; next_after?: number | null; error?: { code: string } } }
}

beforeAll(async () => {
  // As the platform (every tenant policy accepts it): the seeding the main app does through Manage.
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.platform', 'on', true)`)
    const one = async <R extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await tx.execute<R>(q)).rows[0]!
    for (const [id, name, host] of [[A, 'Alpha Trust', HOST_A], [B, 'Beta Trust', HOST_B]] as const) {
      await tx.execute(sql`insert into app.tenants (id, slug, name) values (${id}, ${id}, ${name})`)
      await tx.execute(sql`insert into app.tenant_domains (hostname, tenant_id, kind, is_primary) values (${host}, ${id}, 'platform', true)`)
      await tx.execute(sql`insert into app.users (id, tenant_id, name, email, is_admin, two_factor_enabled) values (${`u-${id}`}, ${id}, 'Ada Admin', ${`${id}@int.test`}, true, true)`)
    }
    await tx.execute(sql`insert into app.users (id, tenant_id, name, email, is_admin, two_factor_enabled) values (${`u2-${A}`}, ${A}, 'Ben', ${`ben-${A}@int.test`}, true, false)`)
    const tok = (tenant: string, user: string, raw: string, scopes: string[], extra: { expires?: string; revoked?: boolean } = {}) => tx.execute(sql`
      insert into app.tenant_api_tokens (tenant_id, user_id, name, token_hash, scopes, expires_at, revoked_at)
      values (${tenant}, ${user}, 'Sync', ${hashToken(raw)}, ${sql.raw(`'{${scopes.join(',')}}'::text[]`)}, ${extra.expires ?? '2999-01-01'}, ${extra.revoked ? sql`now()` : null})`)
    await tok(A, `u-${A}`, T.people, ['people'])
    await tok(A, `u-${A}`, T.money, ['fundraising'])
    await tok(A, `u-${A}`, T.all, ['people', 'fundraising', 'activities', 'casework'])
    await tok(A, `u-${A}`, T.revoked, ['people'], { revoked: true })
    await tok(A, `u-${A}`, T.expired, ['people'], { expires: '2020-01-01' })
    await tok(A, `u2-${A}`, T.noTwoFactor, ['people'])
    await tok(B, `u-${B}`, T.other, ['people', 'fundraising', 'activities', 'casework', 'organisations:write'])
    await tok(A, `u-${A}`, T.orgs, ['organisations'])
    await tok(A, `u-${A}`, T.orgsWrite, ['organisations:write'])
    await tx.execute(sql`insert into app.tenant_domains (hostname, tenant_id, kind, is_primary) values (${`aaa-${HOST_A}`}, ${A}, 'custom', false)`)
    orgId = (await one<{ id: number }>(sql`insert into app.directory_organisations (tenant_id, name, website, description, locality, show_on_website, crm_relationships, crm_internal_notes)
      values (${A}, 'Riverside Food Bank', 'https://riverside.example', 'Food parcels', 'local', false, '{foodbank}', 'Ask for Sam, not the manager') returning id`)).id
    await tx.execute(sql`insert into app.directory_organisations (tenant_id, name) values (${B}, 'Beta Housing')`)
    partnerId = (await one<{ id: number }>(sql`insert into app.partners (tenant_id, name, contact_name, email, notes, directory_organisation_payload_id)
      values (${A}, 'Riverside Food Bank', 'Sam Lee', 'sam@riverside.example', 'Owes us a van', ${orgId}) returning id`)).id
    await tx.execute(sql`insert into app.partners (tenant_id, name, archived_at) values (${A}, 'Old Mill Trust', now())`)
    otherPartnerId = (await one<{ id: number }>(sql`insert into app.partners (tenant_id, name) values (${B}, 'Beta Advice') returning id`)).id
    const person = async (tenant: string, first: string, erased = false) => (await one<{ id: number }>(sql`
      insert into app.people (tenant_id, first_name, last_name, full_name, email, gender, date_of_birth, erased_at)
      values (${tenant}, ${first}, 'Example', ${`${first} Example`}, ${`${first.toLowerCase()}@int.test`}, 'female', '1980-01-01', ${erased ? sql`now()` : null}) returning id`)).id
    ann = await person(A, 'Ann')
    cat = await person(A, 'Cat', true)
    const zed = await person(B, 'Zed')
    await tx.execute(sql`insert into app.person_consents (tenant_id, person_id, type, given, date, source, wording) values (${A}, ${ann}, 'newsletter', true, '2026-01-02T00:00:00Z', 'form', 'Yes please')`)
    await tx.execute(sql`insert into app.volunteers (tenant_id, person_id, status, skills, dbs_status) values (${A}, ${ann}, 'active', '{driving}', 'expired'), (${A}, ${cat}, 'active', '{}', 'none'), (${B}, ${zed}, 'active', '{}', 'none')`)
    giftId = (await one<{ id: number }>(sql`insert into app.donations (tenant_id, donor_person_id, amount_pence, date, gift_aid, notes) values (${A}, ${ann}, 2500, '2026-11-30', true, 'In memory of Dot') returning id`)).id
    await tx.execute(sql`insert into app.donations (tenant_id, donor_person_id, amount_pence, date) values (${B}, ${zed}, 777, '2026-12-01')`)
    eventId = (await one<{ id: number }>(sql`insert into app.internal_events (tenant_id, title, starts_at, ends_at, notes) values (${A}, 'Stay and play', '2026-12-15T10:00:00Z', '2026-12-15T12:00:00Z', 'Bring the urn') returning id`)).id
    await tx.execute(sql`insert into app.attendance (tenant_id, person_id, internal_event_id, status, note) values (${A}, ${ann}, ${eventId}, 'attended', 'Arrived upset'), (${A}, ${cat}, ${eventId}, 'invited', null)`)
    const pathway = (await one<{ id: number }>(sql`insert into app.case_pathways (tenant_id, name) values (${A}, 'Housing') returning id`)).id
    caseId = (await one<{ id: number }>(sql`insert into app.cases (tenant_id, person_id, pathway_id, start_date, concern, summary) values (${A}, ${ann}, ${pathway}, '2026-11-01', 'high', 'Eviction notice served') returning id`)).id
    await tx.execute(sql`insert into app.cases (tenant_id, person_id, pathway_id, start_date) values (${A}, ${cat}, ${pathway}, '2026-11-02')`)
  })
})
afterAll(closeDb)

describe('the database this service reads', () => {
  it('has every table and column src/db/schema.ts names', async () => {
    await getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.platform', 'on', true)`)
      for (const table of Object.values(schema)) await tx.select().from(table as typeof schema.people).limit(1)
    })
  })
  it('hides tenant rows outside a charity’s scope, and another charity’s inside one (row-level security)', async () => {
    expect(await getDb().select().from(schema.people)).toHaveLength(0)
    const seen = await withTenant(A, (db) => db.select({ tenantId: schema.people.tenantId }).from(schema.people))
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((r) => r.tenantId === A)).toBe(true)
  })
})

describe('tokens', () => {
  it('names the charity and the scopes of a good token, on its own hostname only', async () => {
    expect((await call(HOST_A, '', T.money)).body).toEqual({ data: { charity: 'Alpha Trust', version: 'v1', scopes: ['fundraising'] } })
    expect((await call(HOST_B, '', T.money)).status).toBe(401)
    expect((await call('nobody.int.test', '', T.money)).status).toBe(404)
  })
  it('refuses a revoked or expired token, and one whose maker has 2FA off', async () => {
    for (const t of [T.revoked, T.expired, T.noTwoFactor, undefined]) expect((await call(HOST_A, '', t)).status).toBe(401)
  })
  it('stamps the token’s last use and audits its first request of the day, once', async () => {
    await call(HOST_A, '', T.all)
    await call(HOST_A, '', T.all)
    await withTenant(A, async (db) => {
      const [row] = await db.select().from(schema.tenantApiTokens).where(sql`${schema.tenantApiTokens.tokenHash} = ${hashToken(T.all)}`)
      expect(row!.lastUsedAt).toBeInstanceOf(Date)
      const used = await db.select().from(schema.auditLog).where(sql`${schema.auditLog.action} = 'api_token.use' and ${schema.auditLog.entityId} = ${String(row!.id)}`)
      expect(used).toMatchObject([{ tenantId: A, actorUserId: `u-${A}`, entityType: 'api_token' }])
    })
  })
  it('reads only what it was given', async () => {
    expect((await call(HOST_A, '/donations', T.money)).status).toBe(200)
    for (const path of ['/people', `/people/${ann}`, '/volunteers', '/events', `/events/${eventId}/attendance`, '/cases', `/cases/${caseId}`]) {
      const res = await call(HOST_A, path, T.money)
      expect(res.status, path).toBe(403)
      expect(res.body.error?.code).toBe('forbidden')
    }
  })
})

describe('the shared API hostname', () => {
  const shared = async (path: string, bearer?: string) => {
    const res = await app.request(new Request(`https://${API_HOST}/v1${path}`, { headers: { 'x-forwarded-host': API_HOST, ...(bearer && { authorization: `Bearer ${bearer}` }) } }))
    return { status: res.status, body: (await res.json()) as { data?: any; error?: { code: string } } }
  }
  it('finds each token’s own charity, and serves only that charity’s records', async () => {
    expect((await shared('', T.money)).body).toEqual({ data: { charity: 'Alpha Trust', version: 'v1', scopes: ['fundraising'] } })
    expect((await shared('', T.other)).body.data.charity).toBe('Beta Trust')
    const a = await shared('/people', T.all)
    expect(a.body.data.map((p: { first_name: string }) => p.first_name)).toEqual(['Ann'])
    const b = await shared('/people', T.other)
    expect(b.body.data.map((p: { first_name: string }) => p.first_name)).toEqual(['Zed'])
    expect((await shared(`/donations/${giftId}`, T.other)).status).toBe(404)
  })
  it('refuses a revoked, expired, 2FA-less, unknown or missing token, and keeps scopes', async () => {
    for (const t of [T.revoked, T.expired, T.noTwoFactor, `ge_api_${'x'.repeat(43)}`, undefined]) expect((await shared('', t)).status).toBe(401)
    expect((await shared('/cases', T.money)).status).toBe(403)
  })
  it('refuses a suspended charity’s token', async () => {
    const set = (status: string) => getDb().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.platform', 'on', true)`)
      await tx.execute(sql`update app.tenants set status = ${status} where id = ${B}`)
    })
    await set('suspended')
    try { expect((await shared('', T.other)).status).toBe(401) } finally { await set('active') }
    expect((await shared('', T.other)).status).toBe(200)
  })
})

describe('the records', () => {
  it('lists this charity’s people only, never the erased, never special category data', async () => {
    const res = await call(HOST_A, '/people', T.people)
    expect(res.body.data).toEqual([{
      id: ann, first_name: 'Ann', last_name: 'Example', full_name: 'Ann Example', email: 'ann@int.test', phone: null, postcode: null, area: null,
      preferred_contact: null, roles: [], created_at: expect.any(String), updated_at: expect.any(String),
    }])
    expect(res.body.next_after).toBeNull()
    for (const hidden of ['Zed', 'Cat', 'female', '1980', 'gender', 'date_of_birth']) expect(JSON.stringify(res.body)).not.toContain(hidden)
    expect((await call(HOST_A, '/people?updated_since=2999-01-01', T.people)).body.data).toEqual([])
  })
  it('reads one person with their consents, without the wording; an erased or unknown one is 404', async () => {
    const res = await call(HOST_A, `/people/${ann}`, T.people)
    expect(res.body.data).toMatchObject({ id: ann, consents: [{ type: 'newsletter', given: true, date: '2026-01-02T00:00:00.000Z', source: 'form' }] })
    expect(JSON.stringify(res.body)).not.toContain('Yes please')
    for (const id of [cat, 2_000_000_000]) expect((await call(HOST_A, `/people/${id}`, T.people)).status).toBe(404)
  })
  it('lists volunteers without DBS details, never an erased person’s', async () => {
    const res = await call(HOST_A, '/volunteers', T.people)
    expect(res.body.data).toMatchObject([{ person_id: ann, status: 'active', skills: ['driving'] }])
    for (const hidden of ['expired', 'dbs']) expect(JSON.stringify(res.body)).not.toContain(hidden)
  })
  it('lists and reads donations without notes, this charity’s only', async () => {
    const list = await call(HOST_A, '/donations', T.money)
    expect(list.body.data).toEqual([{
      id: giftId, donor_person_id: ann, donor_is_organisation: false, amount_pence: 2500, currency: 'GBP', date: '2026-11-30', type: 'cash', source: 'manual',
      gift_aid: true, programme_id: null, refunded_at: null, created_at: expect.any(String), updated_at: expect.any(String),
    }])
    for (const hidden of ['In memory', '777']) expect(JSON.stringify(list.body)).not.toContain(hidden)
    expect((await call(HOST_A, `/donations/${giftId}`, T.money)).body.data).toMatchObject({ id: giftId, amount_pence: 2500 })
    expect((await call(HOST_B, `/donations/${giftId}`, T.other)).status).toBe(404)
  })
  it('lists events and who came, without notes, never an erased person', async () => {
    const events = await call(HOST_A, '/events', T.all)
    expect(events.body.data).toMatchObject([{ id: eventId, title: 'Stay and play', starts_at: '2026-12-15T10:00:00.000Z', location: null }])
    const came = await call(HOST_A, `/events/${eventId}/attendance`, T.all)
    expect(came.body.data).toMatchObject([{ person_id: ann, status: 'attended' }])
    for (const hidden of ['urn', 'upset']) expect(JSON.stringify([events.body, came.body])).not.toContain(hidden)
    expect((await call(HOST_B, `/events/${eventId}/attendance`, T.other)).status).toBe(404)
  })
  it('lists and reads cases without summaries, never an erased person’s', async () => {
    const list = await call(HOST_A, '/cases', T.all)
    expect(list.body.data).toEqual([{ id: caseId, person_id: ann, pathway: 'Housing', status: 'open', concern: 'high', start_date: '2026-11-01', end_date: null, created_at: expect.any(String), updated_at: expect.any(String) }])
    expect(JSON.stringify(list.body)).not.toContain('Eviction')
    expect((await call(HOST_A, `/cases/${caseId + 1}`, T.all)).status).toBe(404)
  })
  it('lists and reads partners without notes, archived ones marked, this charity’s only', async () => {
    const list = await call(HOST_A, '/partners', T.orgs)
    expect(list.status).toBe(200)
    expect(list.body.data).toEqual([
      { id: partnerId, name: 'Riverside Food Bank', contact_name: 'Sam Lee', email: 'sam@riverside.example', phone: null, website: null, address: null, organisation_id: orgId, incorporated: false,
        email_source: null, archived: false, created_at: expect.any(String), updated_at: expect.any(String) },
      expect.objectContaining({ name: 'Old Mill Trust', archived: true }),
    ])
    expect(JSON.stringify(list.body)).not.toContain('van')
    expect((await call(HOST_A, `/partners/${partnerId}`, T.orgs)).body.data.name).toBe('Riverside Food Bank')
    expect((await call(HOST_A, `/partners/${otherPartnerId}`, T.orgs)).status).toBe(404)
    expect((await call(HOST_B, '/partners', T.other)).body.data.map((p: { name: string }) => p.name)).toEqual(['Beta Advice'])
  })
  it('lists and reads directory organisations without internal notes, this charity’s only', async () => {
    const list = await call(HOST_A, '/organisations', T.orgsWrite) // adding and editing reads too
    expect(list.body.data).toEqual([{ id: orgId, name: 'Riverside Food Bank', website: 'https://riverside.example', description: 'Food parcels', locality: 'local', show_on_website: false,
      list_in_directory: false, relationships: ['foodbank'], created_at: expect.any(String), updated_at: expect.any(String) }])
    expect(JSON.stringify(list.body)).not.toContain('Sam')
    expect((await call(HOST_A, `/organisations/${orgId}`, T.orgs)).status).toBe(200)
    expect((await call(HOST_A, `/organisations/${orgId + 1}`, T.orgs)).status).toBe(404)
  })
  it('opens partners and organisations to the Organisations scopes alone, and nothing else to them', async () => {
    for (const path of ['/partners', `/partners/${partnerId}`, '/organisations', `/organisations/${orgId}`]) expect((await call(HOST_A, path, T.all)).status, path).toBe(403)
    for (const path of ['/people', '/donations', '/events', '/cases']) expect((await call(HOST_A, path, T.orgsWrite)).status, path).toBe(403)
  })
  it('sends a change on for the token’s own charity only once the token is good and may change organisations', async () => {
    const post = (host: string, path: string, bearer: string, method = 'POST') => app.request(new Request(`https://${host}/${host === API_HOST ? 'v1' : 'api/v1'}${path}`, {
      method, headers: { 'x-forwarded-host': host, authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: '{"name":"New Partner"}',
    }))
    for (const bearer of [T.orgs, T.all, T.revoked, T.expired, T.noTwoFactor]) expect((await post(HOST_A, '/partners', bearer)).status).toBeGreaterThanOrEqual(401)
    expect((await post(HOST_B, '/partners', T.orgsWrite)).status).toBe(401) // another charity's hostname
    expect(sent).toEqual([])
    expect((await post(HOST_A, '/partners', T.orgsWrite)).status).toBe(201)
    expect((await post(API_HOST, `/organisations/${orgId}`, T.other, 'PATCH')).status).toBe(201)
    expect(sent).toEqual([
      { tenantId: A, change: { method: 'POST', path: '/partners', token: T.orgsWrite, body: '{"name":"New Partner"}', clientIp: expect.any(String) } },
      { tenantId: B, change: { method: 'PATCH', path: `/organisations/${orgId}`, token: T.other, body: '{"name":"New Partner"}', clientIp: expect.any(String) } },
    ])
    // Nothing is written here: the partners are the ones seeded.
    expect((await call(HOST_A, '/partners', T.orgs)).body.data).toHaveLength(2)
  })
  it('names the charity to the platform’s app by its primary hostname', async () => {
    expect(await hostOfTenant(A)).toBe(HOST_A) // not aaa-…, which sorts first
    expect(await hostOfTenant('no-such-charity')).toBeNull()
  })
  it('pages by id', async () => {
    const first = await call(HOST_A, '/cases?limit=1', T.all)
    expect(first.body.next_after).toBeNull() // the second case is an erased person's, so there is no second page
    expect((await call(HOST_A, `/cases?after=${caseId}`, T.all)).body.data).toEqual([])
  })
  it('says which features are on, to any token', async () => {
    const res = await call(HOST_A, '/features', T.money)
    expect(res.body.data.find((f: { id: string }) => f.id === 'donations')).toEqual({ id: 'donations', name: 'Donations', section: 'Fundraising', enabled: true })
    expect(res.body.data).toHaveLength(18)
  })
})
