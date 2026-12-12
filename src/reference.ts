// /api/v1 described once: the routes (src/app.ts checks each endpoint's scope from this list) and the OpenAPI document
// (/api/v1/openapi.json) are both drawn from it, so neither can say something the other does not. The try-it page in
// Manage reads the main repo's copy (src/lib/api/reference.ts): keep the two lists the same.
import { API_SCOPE_HINTS, API_SCOPE_LABELS, API_SCOPES, type ApiScope } from './scopes.js'

export const API_BASE = '/api/v1'
/** The page sizes every list accepts (src/params.ts reads these). */
export const API_PAGE_DEFAULT = 50
export const API_PAGE_MAX = 200

export type ApiParam = {
  name: string
  /** `path`: part of the address (`{id}`); `query`: after the `?`. */
  in: 'path' | 'query'
  type: 'integer' | 'date-time'
  required: boolean
  description: string
  /** What the reference page's box suggests. */
  example: string
  minimum?: number
  maximum?: number
}
/** One field of the JSON body a POST or PATCH takes. */
export type ApiBodyField = {
  name: string
  type: 'string' | 'boolean' | 'integer' | 'string[]'
  /** Whether a POST must send it. A PATCH needs none: it changes the fields sent and leaves the rest. */
  required: boolean
  /** Whether null is taken (it clears the field). */
  nullable: boolean
  description: string
}
export type ApiEndpoint = {
  /** A short id: the OpenAPI operationId and the page's anchor. */
  id: string
  /** Left out for GET, which almost every endpoint is. POST adds a record, PATCH changes one. */
  method?: 'POST' | 'PATCH'
  /** What a POST or PATCH takes as its JSON body, with a made-up one to copy. */
  body?: { fields: readonly ApiBodyField[]; example: Record<string, unknown> }
  /** Under API_BASE; `{name}` marks a path parameter. */
  path: string
  title: string
  description: string
  /** What the token must have been given to ask this (src/scopes.ts); null when any token may. */
  scope: ApiScope | null
  params: readonly ApiParam[]
  /** A made-up answer (200, or 201 for a POST), shown before anything is sent. Never a real person. */
  example: unknown
  /** The refusals this endpoint can answer with, beside 401, 403 and 429 (every endpoint). */
  errors: readonly (400 | 404)[]
}

/** What every list takes. */
const PAGE_PARAMS: readonly ApiParam[] = [
  { name: 'limit', in: 'query', type: 'integer', required: false, minimum: 1, maximum: API_PAGE_MAX, example: '2', description: `How many to return: 1 to ${API_PAGE_MAX}. ${API_PAGE_DEFAULT} when left out.` },
  { name: 'after', in: 'query', type: 'integer', required: false, minimum: 1, example: '', description: 'The next_after of the page before. Leave out for the first page.' },
  { name: 'updated_since', in: 'query', type: 'date-time', required: false, example: '', description: 'Only records changed since this date, like 2026-12-01 or 2026-12-01T09:30:00Z.' },
]
const idParam = (what: string): ApiParam => ({ name: 'id', in: 'path', type: 'integer', required: true, minimum: 1, example: '1', description: `The ${what}’s id, from the list.` })
const PAGING = `${API_PAGE_DEFAULT} at a time. Pass each answer’s next_after back as after until it is null.`

const EXAMPLE_PERSON = {
  id: 12, first_name: 'Sam', last_name: 'Example', full_name: 'Sam Example', email: 'sam@example.org', phone: '07000 000000',
  postcode: 'AB1 2CD', area: null, preferred_contact: 'email', roles: ['volunteer'], created_at: '2026-10-01T09:30:00.000Z', updated_at: '2026-12-01T14:05:00.000Z',
}
const EXAMPLE_VOLUNTEER = { id: 3, person_id: 12, status: 'active', position: 'Helper', skills: ['driving'], availability: 'Weekday mornings', created_at: '2026-10-01T09:30:00.000Z', updated_at: '2026-12-01T14:05:00.000Z' }
const EXAMPLE_DONATION = {
  id: 40, donor_person_id: 12, donor_is_organisation: false, amount_pence: 2500, currency: 'GBP', date: '2026-11-30', type: 'cash', source: 'online',
  gift_aid: true, programme_id: null, refunded_at: null, created_at: '2026-11-30T18:20:00.000Z', updated_at: '2026-11-30T18:20:00.000Z',
}
const EXAMPLE_EVENT = { id: 7, title: 'Stay and play', kind: 'session', starts_at: '2026-12-15T10:00:00.000Z', ends_at: '2026-12-15T12:00:00.000Z', location: 'Community hall', created_at: '2026-11-20T09:00:00.000Z', updated_at: '2026-11-20T09:00:00.000Z' }
const EXAMPLE_ATTENDANCE = { id: 91, person_id: 12, status: 'attended', checked_in_at: '2026-12-15T10:04:00.000Z', updated_at: '2026-12-15T10:04:00.000Z' }
const EXAMPLE_CASE = { id: 5, person_id: 12, pathway: 'Housing', status: 'open', concern: 'low', start_date: '2026-11-01', end_date: null, created_at: '2026-11-01T11:00:00.000Z', updated_at: '2026-12-01T14:05:00.000Z' }
const EXAMPLE_PARTNER = {
  id: 8, name: 'Example Housing Advice', contact_name: 'Alex Example', email: 'hello@example.org', phone: '01632 960000', website: 'https://example.org',
  address: '1 Example Street, Exampleton', organisation_id: null, incorporated: true, email_source: 'Their website', archived: false,
  created_at: '2026-11-02T10:00:00.000Z', updated_at: '2026-12-01T14:05:00.000Z',
}
const EXAMPLE_ORGANISATION = {
  id: 21, name: 'Example Community Fund', website: 'https://example.org', description: 'Small grants for local groups.', locality: 'local',
  show_on_website: false, list_in_directory: false, relationships: ['funder'], created_at: '2026-11-02T10:00:00.000Z', updated_at: '2026-12-01T14:05:00.000Z',
}
const text = (name: string, description: string, required = false): ApiBodyField => ({ name, type: 'string', required, nullable: !required, description })
const PARTNER_BODY: readonly ApiBodyField[] = [
  text('name', 'The partner’s name, up to 200 characters.', true),
  text('contact_name', 'Who to ask for.'),
  text('email', 'One email address.'),
  text('phone', 'Up to 40 characters.'),
  text('website', 'A web address. https:// is added when it is left off.'),
  text('address', 'Up to 500 characters.'),
  { name: 'organisation_id', type: 'integer', required: false, nullable: true, description: 'The id of the directory organisation this partner is, from List organisations.' },
  { name: 'incorporated', type: 'boolean', required: false, nullable: false, description: 'Whether it is a company or a CIO. False when left out.' },
  text('email_source', 'Where the email address came from, like “Their website”.'),
]
const ORGANISATION_BODY: readonly ApiBodyField[] = [
  text('name', 'The organisation’s name.', true),
  text('website', 'A web address.'),
  text('description', 'What it does, as the directory shows it.'),
  { name: 'locality', type: 'string', required: false, nullable: false, description: 'local, national or both. local when left out.' },
  { name: 'show_on_website', type: 'boolean', required: false, nullable: false, description: 'Whether your website may show it (as a partner logo, say). False when left out.' },
  { name: 'list_in_directory', type: 'boolean', required: false, nullable: false, description: 'Whether it is listed in your website’s directory. False when left out.' },
  { name: 'relationships', type: 'string[]', required: false, nullable: false, description: 'What it is to you: any of donor, corporatePartner, referralPartner, foodbank, funder.' },
]
const CHANGES = 'Send only the fields to change: the rest stay as they are.'
const EXAMPLE_FEATURE = { id: 'donations', name: 'Donations', section: 'Fundraising', enabled: true }

export const API_ENDPOINTS: readonly ApiEndpoint[] = [
  {
    id: 'whoami', path: '', title: 'Check a token', scope: null,
    description: 'Names the charity the token belongs to and what it may read. Use it to check a token works before anything else.',
    params: [], errors: [],
    example: { data: { charity: 'Your charity', version: 'v1', scopes: ['people'] } },
  },
  {
    id: 'listFeatures', path: '/features', title: 'List features', scope: null,
    description: 'Every feature of Manage, and whether your charity has it switched on. A feature that is off still answers here: the switch only hides it in Manage.',
    params: [], errors: [],
    example: { data: [EXAMPLE_FEATURE] },
  },
  {
    id: 'listPeople', path: '/people', title: 'List people', scope: 'people',
    description: `Your people in id order, ${PAGING} Erased people are never listed.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_PERSON], next_after: 12 },
  },
  {
    id: 'getPerson', path: '/people/{id}', title: 'Read one person', scope: 'people',
    description: 'One person, with the consents they have given, newest first.',
    params: [idParam('person')], errors: [404],
    example: { data: { ...EXAMPLE_PERSON, consents: [{ type: 'newsletter', given: true, date: '2026-10-01T09:30:00.000Z', source: 'form' }] } },
  },
  {
    id: 'listVolunteers', path: '/volunteers', title: 'List volunteers', scope: 'people',
    description: `Your volunteer records in id order, ${PAGING} Each belongs to a person: read their contact details with person_id.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_VOLUNTEER], next_after: null },
  },
  {
    id: 'listDonations', path: '/donations', title: 'List donations', scope: 'fundraising',
    description: `Your donations in id order, ${PAGING} Amounts are in pence. A refunded donation stays listed, with refunded_at set.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_DONATION], next_after: 40 },
  },
  {
    id: 'getDonation', path: '/donations/{id}', title: 'Read one donation', scope: 'fundraising',
    description: 'One donation.',
    params: [idParam('donation')], errors: [404],
    example: { data: EXAMPLE_DONATION },
  },
  {
    id: 'listEvents', path: '/events', title: 'List events', scope: 'activities',
    description: `The events on your calendar in id order, ${PAGING} These are the sessions and meetings staff run, not the events page of your website.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_EVENT], next_after: null },
  },
  {
    id: 'getEvent', path: '/events/{id}', title: 'Read one event', scope: 'activities',
    description: 'One calendar event.',
    params: [idParam('event')], errors: [404],
    example: { data: EXAMPLE_EVENT },
  },
  {
    id: 'listAttendance', path: '/events/{id}/attendance', title: 'List who came to an event', scope: 'activities',
    description: `Everyone invited to one event and whether they came, ${PAGING}`,
    params: [idParam('event'), ...PAGE_PARAMS], errors: [400, 404],
    example: { data: [EXAMPLE_ATTENDANCE], next_after: null },
  },
  {
    id: 'listCases', path: '/cases', title: 'List cases', scope: 'casework',
    description: `Your cases in id order, ${PAGING} Summaries, notes and files are never served.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_CASE], next_after: null },
  },
  {
    id: 'getCase', path: '/cases/{id}', title: 'Read one case', scope: 'casework',
    description: 'One case.',
    params: [idParam('case')], errors: [404],
    example: { data: EXAMPLE_CASE },
  },
  {
    id: 'listPartners', path: '/partners', title: 'List partners', scope: 'organisations',
    description: `The partners you work with in id order, ${PAGING} Archived partners are listed too, with archived set. Notes are never served.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_PARTNER], next_after: null },
  },
  {
    id: 'getPartner', path: '/partners/{id}', title: 'Read one partner', scope: 'organisations',
    description: 'One partner.',
    params: [idParam('partner')], errors: [404],
    example: { data: EXAMPLE_PARTNER },
  },
  {
    id: 'listOrganisations', path: '/organisations', title: 'List organisations', scope: 'organisations',
    description: `The organisations in your directory in id order, ${PAGING} Internal notes, contacts, logos and tags are not served.`,
    params: PAGE_PARAMS, errors: [400],
    example: { data: [EXAMPLE_ORGANISATION], next_after: null },
  },
  {
    id: 'getOrganisation', path: '/organisations/{id}', title: 'Read one organisation', scope: 'organisations',
    description: 'One organisation from your directory.',
    params: [idParam('organisation')], errors: [404],
    example: { data: EXAMPLE_ORGANISATION },
  },
  {
    id: 'createPartner', method: 'POST', path: '/partners', title: 'Add a partner', scope: 'organisations:write',
    description: 'Adds a partner and answers with it. Sending the same partner twice adds it twice: list first if you are not sure.',
    params: [], errors: [400],
    body: { fields: PARTNER_BODY, example: { name: 'Example Housing Advice', email: 'hello@example.org', incorporated: true } },
    example: { data: EXAMPLE_PARTNER },
  },
  {
    id: 'updatePartner', method: 'PATCH', path: '/partners/{id}', title: 'Edit a partner', scope: 'organisations:write',
    description: `Changes a partner and answers with it. ${CHANGES} Its notes cannot be changed here.`,
    params: [idParam('partner')], errors: [400, 404],
    body: { fields: PARTNER_BODY, example: { phone: '01632 960000' } },
    example: { data: EXAMPLE_PARTNER },
  },
  {
    id: 'createOrganisation', method: 'POST', path: '/organisations', title: 'Add an organisation', scope: 'organisations:write',
    description: 'Adds an organisation to your directory and answers with it. It is shown nowhere on your website until show_on_website or list_in_directory is true.',
    params: [], errors: [400],
    body: { fields: ORGANISATION_BODY, example: { name: 'Example Community Fund', website: 'example.org', relationships: ['funder'] } },
    example: { data: EXAMPLE_ORGANISATION },
  },
  {
    id: 'updateOrganisation', method: 'PATCH', path: '/organisations/{id}', title: 'Edit an organisation', scope: 'organisations:write',
    description: `Changes an organisation and answers with it. ${CHANGES} Its logo, tags, contacts and internal notes are changed in Manage. Setting show_on_website or list_in_directory changes your website straight away.`,
    params: [idParam('organisation')], errors: [400, 404],
    body: { fields: ORGANISATION_BODY, example: { list_in_directory: true } },
    example: { data: EXAMPLE_ORGANISATION },
  },
]

/** The endpoints in the groups the reference page shows: what any token can ask, then one group per scope. */
export const API_GROUPS: readonly { id: string; title: string; about: string; endpoints: readonly ApiEndpoint[] }[] = [
  { id: 'any', title: 'Any token', about: 'What every token can ask, whatever it was given.', endpoints: API_ENDPOINTS.filter((e) => e.scope === null) },
  ...API_SCOPES.map((s) => ({ id: s, title: API_SCOPE_LABELS[s], about: API_SCOPE_HINTS[s], endpoints: API_ENDPOINTS.filter((e) => e.scope === s) })),
]

export const API_ERRORS: Record<400 | 401 | 403 | 404 | 405 | 429, { code: string; when: string }> = {
  400: { code: 'bad_request', when: 'A value is not as described.' },
  401: { code: 'invalid_token', when: 'No token, or one that is wrong, expired, revoked or another charity’s.' },
  403: { code: 'forbidden', when: 'The token was not given that part of your records (code forbidden), or the charity’s subscription is unpaid (code on_hold).' },
  404: { code: 'not_found', when: 'Nothing at that address.' },
  405: { code: 'method_not_allowed', when: 'A method the address does not take. Most take GET alone.' },
  429: { code: 'rate_limited', when: 'Too many requests. Wait a minute.' },
}

const jsonType = (f: ApiBodyField) => (f.type === 'string[]' ? { type: 'array', items: { type: 'string' } } : { type: f.nullable ? [f.type, 'null'] : f.type })
/** The JSON schema of a body: every field for a POST's needs, none needed for a PATCH. Nothing else is taken. */
const bodySchema = (fields: readonly ApiBodyField[], method: 'POST' | 'PATCH') => ({
  type: 'object', additionalProperties: false,
  ...(method === 'POST' && { required: fields.filter((f) => f.required).map((f) => f.name) }),
  ...(method === 'PATCH' && { minProperties: 1 }),
  properties: Object.fromEntries(fields.map((f) => [f.name, { ...jsonType(f), description: f.description }])),
})

type FieldType = 'integer' | 'string' | 'boolean' | 'date' | 'date-time' | 'string[]'
/** A record's JSON schema from its fields in order; a trailing `?` marks one that may be null. Every field is always present. */
const record = (fields: Record<string, FieldType | `${Exclude<FieldType, 'string[]'>}?`>) => ({
  type: 'object',
  required: Object.keys(fields),
  properties: Object.fromEntries(Object.entries(fields).map(([name, spec]) => {
    const nullable = spec.endsWith('?')
    const t = (nullable ? spec.slice(0, -1) : spec) as FieldType
    if (t === 'string[]') return [name, { type: 'array', items: { type: 'string' } }]
    const base = t === 'date' || t === 'date-time' ? 'string' : t
    return [name, { type: nullable ? [base, 'null'] : base, ...((t === 'date' || t === 'date-time') && { format: t }) }]
  })),
})
const SCHEMAS = {
  Person: record({
    id: 'integer', first_name: 'string', last_name: 'string?', full_name: 'string', email: 'string?', phone: 'string?', postcode: 'string?', area: 'string?',
    preferred_contact: 'string?', roles: 'string[]', created_at: 'date-time', updated_at: 'date-time',
  }),
  Consent: record({ type: 'string', given: 'boolean', date: 'date-time', source: 'string?' }),
  Volunteer: record({ id: 'integer', person_id: 'integer', status: 'string', position: 'string?', skills: 'string[]', availability: 'string?', created_at: 'date-time', updated_at: 'date-time' }),
  Donation: record({
    id: 'integer', donor_person_id: 'integer?', donor_is_organisation: 'boolean', amount_pence: 'integer', currency: 'string', date: 'date', type: 'string', source: 'string',
    gift_aid: 'boolean', programme_id: 'integer?', refunded_at: 'date-time?', created_at: 'date-time', updated_at: 'date-time',
  }),
  Event: record({ id: 'integer', title: 'string', kind: 'string', starts_at: 'date-time', ends_at: 'date-time', location: 'string?', created_at: 'date-time', updated_at: 'date-time' }),
  Attendance: record({ id: 'integer', person_id: 'integer', status: 'string', checked_in_at: 'date-time?', updated_at: 'date-time' }),
  Case: record({ id: 'integer', person_id: 'integer', pathway: 'string', status: 'string', concern: 'string', start_date: 'date', end_date: 'date?', created_at: 'date-time', updated_at: 'date-time' }),
  Feature: record({ id: 'string', name: 'string', section: 'string', enabled: 'boolean' }),
  Partner: record({
    id: 'integer', name: 'string', contact_name: 'string?', email: 'string?', phone: 'string?', website: 'string?', address: 'string?', organisation_id: 'integer?',
    incorporated: 'boolean', email_source: 'string?', archived: 'boolean', created_at: 'date-time', updated_at: 'date-time',
  }),
  Organisation: record({
    id: 'integer', name: 'string', website: 'string?', description: 'string?', locality: 'string', show_on_website: 'boolean', list_in_directory: 'boolean',
    relationships: 'string[]', created_at: 'date-time', updated_at: 'date-time',
  }),
} as const
const ref = (name: keyof typeof SCHEMAS) => ({ $ref: `#/components/schemas/${name}` })
const one = (data: unknown) => ({ type: 'object', required: ['data'], properties: { data } })
const page = (name: keyof typeof SCHEMAS) => ({ type: 'object', required: ['data', 'next_after'], properties: { data: { type: 'array', items: ref(name) }, next_after: { type: ['integer', 'null'] } } })
const RESPONSE_SCHEMAS: Record<string, unknown> = {
  whoami: one({ type: 'object', required: ['charity', 'version', 'scopes'], properties: { charity: { type: 'string' }, version: { type: 'string' }, scopes: { type: 'array', items: { type: 'string', enum: API_SCOPES } } } }),
  listFeatures: one({ type: 'array', items: ref('Feature') }),
  listPeople: page('Person'),
  getPerson: one({ allOf: [ref('Person'), { type: 'object', required: ['consents'], properties: { consents: { type: 'array', items: ref('Consent') } } }] }),
  listVolunteers: page('Volunteer'),
  listDonations: page('Donation'), getDonation: one(ref('Donation')),
  listEvents: page('Event'), getEvent: one(ref('Event')), listAttendance: page('Attendance'),
  listCases: page('Case'), getCase: one(ref('Case')),
  listPartners: page('Partner'), getPartner: one(ref('Partner')), createPartner: one(ref('Partner')), updatePartner: one(ref('Partner')),
  listOrganisations: page('Organisation'), getOrganisation: one(ref('Organisation')), createOrganisation: one(ref('Organisation')), updateOrganisation: one(ref('Organisation')),
}

/** The OpenAPI 3.1 document for the API at `origin` + `base`, for Postman and tools like it. */
export function openApiDocument(origin: string, charity: string, base: string = API_BASE) {
  const refusal = (status: keyof typeof API_ERRORS) => ({
    description: API_ERRORS[status].when,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' }, example: { error: { code: API_ERRORS[status].code, message: API_ERRORS[status].when } } } },
  })
  const operation = (e: ApiEndpoint) => ({
    operationId: e.id, summary: e.title, tags: [e.scope ? API_SCOPE_LABELS[e.scope] : 'Any token'],
    description: e.scope ? `${e.description} Needs a token given ${API_SCOPE_LABELS[e.scope]}.` : e.description,
    parameters: e.params.map((p) => ({
      name: p.name, in: p.in, required: p.required, description: p.description,
      schema: p.type === 'integer' ? { type: 'integer', minimum: p.minimum ?? 1, ...(p.maximum !== undefined && { maximum: p.maximum }) } : { type: 'string', format: 'date-time' },
    })),
    ...(e.method && e.body && { requestBody: { required: true, content: { 'application/json': { schema: bodySchema(e.body.fields, e.method), example: e.body.example } } } }),
    responses: {
      [e.method === 'POST' ? 201 : 200]: { description: e.method === 'POST' ? 'Added' : 'OK', content: { 'application/json': { schema: RESPONSE_SCHEMAS[e.id], example: e.example } } },
      ...Object.fromEntries(([...e.errors, 401, 403, 429] as const).map((s) => [s, refusal(s)])),
    },
  })
  // One entry per address, with an operation for each method it takes.
  const paths: Record<string, Partial<Record<'get' | 'post' | 'patch', ReturnType<typeof operation>>>> = {}
  for (const e of API_ENDPOINTS) (paths[e.path || '/'] ??= {})[(e.method ?? 'GET').toLowerCase() as 'get' | 'post' | 'patch'] = operation(e)
  return {
    openapi: '3.1.0',
    info: {
      title: `${charity} API`, version: 'v1',
      description: 'Access to this charity’s records, for a token an admin makes in Manage under API tokens. Each token is given the parts it may read (people, fundraising, activities, casework, organisations): asking for another answers 403. Almost every request is a GET. A token given “Organisations: add and edit” may also POST and PATCH partners and directory organisations, with a JSON body; nothing else can be changed and nothing can be deleted. Every request is over HTTPS, with the token as a Bearer Authorization header.',
    },
    servers: [{ url: `${origin}${base}` }],
    security: [{ token: [] }],
    paths,
    components: {
      securitySchemes: { token: { type: 'http', scheme: 'bearer', description: 'An API token from Manage, under Admin > API tokens.' } },
      schemas: {
        ...SCHEMAS,
        Error: { type: 'object', required: ['error'], properties: { error: { type: 'object', required: ['code', 'message'], properties: { code: { type: 'string' }, message: { type: 'string' }, fields: { type: 'object', additionalProperties: { type: 'string' }, description: 'For a body that was refused: what is wrong with each field, by its name.' } } } } },
      },
    },
  }
}
