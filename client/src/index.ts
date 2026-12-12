import type { components, paths } from './generated/api.js'

export type { components, paths }

type Schemas = components['schemas']
export type Person = Schemas['Person']
export type Consent = Schemas['Consent']
export type Volunteer = Schemas['Volunteer']
export type Donation = Schemas['Donation']
export type Event = Schemas['Event']
export type Attendance = Schemas['Attendance']
export type Case = Schemas['Case']
export type Partner = Schemas['Partner']
export type Organisation = Schemas['Organisation']
export type Feature = Schemas['Feature']
/** The body of every refusal. */
export type ApiErrorBody = Schemas['Error']

type Json<T> = T extends { content: { 'application/json': infer B } } ? B : never
type Op<P extends keyof paths, M extends 'get' | 'post' | 'patch'> = NonNullable<paths[P][M]>
type Res<O> = O extends { responses: infer R } ? (R extends { 200: infer A } ? Json<A> : R extends { 201: infer A } ? Json<A> : never) : never
type Query<O> = O extends { parameters: { query?: infer Q } } ? NonNullable<Q> : never
type Body<O> = O extends { requestBody: infer B } ? Json<B> : never
type Data<T> = T extends { data: infer D } ? D : never

/** The JSON a GET of `P` answers with: `Ok<'/partners'>` is a page of partners. */
export type Ok<P extends keyof paths> = Res<Op<P, 'get'>>
/** One page of a list: the records, and what to pass as `after` for the next page (null on the last). */
export type Page<T> = { data: T[]; next_after: number | null }
/** What every list takes: how many, where to carry on from, and only records changed since a date. */
export type ListQuery = Query<Op<'/people', 'get'>>

export type Account = Data<Ok<'/'>>
export type PersonWithConsents = Data<Ok<'/people/{id}'>>
export type NewPartner = Body<Op<'/partners', 'post'>>
export type PartnerChanges = Body<Op<'/partners/{id}', 'patch'>>
export type NewOrganisation = Body<Op<'/organisations', 'post'>>
export type OrganisationChanges = Body<Op<'/organisations/{id}', 'patch'>>

/** The API's public address. */
export const DEFAULT_BASE_URL = 'https://api.goodeggs.net/v1'

export type ClientOptions = {
  /** A token an admin made in Manage, under API tokens: `ge_api_…`. Keep it on a server, never in a web page. */
  token: string
  /** Where the API is. Defaults to https://api.goodeggs.net/v1; a charity's own address is `https://their-site.example/api/v1`. */
  baseUrl?: string
  /** The fetch to use. Defaults to the global one (Node 18 and later, browsers, workers). */
  fetch?: typeof fetch
}

/**
 * A refusal from the API. `status` and `code` say what kind (401 `invalid_token`, 403 `forbidden`, 429 `rate_limited`,
 * …); `message` is written for a person; `fields` names what is wrong with each field of a change; `retryAfter` is
 * how many seconds to wait, when the API says.
 */
export class GoodEggsApiError extends Error {
  override name = 'GoodEggsApiError'
  constructor(readonly status: number, readonly code: string, message: string, readonly fields?: Record<string, string>, readonly retryAfter?: number) { super(message) }
}

type QueryValue = string | number | undefined
type Ask = { query?: Record<string, QueryValue>; body?: unknown }

/** A list's two ways in: one page at a time, or every record in turn. */
export type Listing<T, Q = ListQuery> = {
  /** One page. Pass its `next_after` back as `after` for the next one. */
  list(query?: Q): Promise<Page<T>>
  /** Every record, page after page: `for await (const partner of api.partners.all())`. */
  all(query?: Q): AsyncGenerator<T, void, undefined>
}

/**
 * A client for one token. Every method asks the API once and answers with typed data, or throws GoodEggsApiError.
 * A token reads only what the admin who made it ticked: asking for anything else is a 403.
 */
export function createClient(options: ClientOptions) {
  const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '')
  const send = options.fetch ?? globalThis.fetch
  if (!options.token) throw new TypeError('createClient: a token is required')
  if (typeof send !== 'function') throw new TypeError('createClient: no fetch here; pass one as options.fetch')

  async function request<T>(method: 'GET' | 'POST' | 'PATCH', path: string, ask: Ask = {}): Promise<T> {
    const url = new URL(`${base}${path}`)
    for (const [k, v] of Object.entries(ask.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v))
    const res = await send(url, {
      method,
      headers: { authorization: `Bearer ${options.token}`, accept: 'application/json', ...(ask.body !== undefined && { 'content-type': 'application/json' }) },
      body: ask.body === undefined ? undefined : JSON.stringify(ask.body),
    })
    const text = await res.text()
    let json: unknown
    try { json = JSON.parse(text) } catch { json = undefined }
    if (!res.ok) {
      const error = (json as Partial<ApiErrorBody> | undefined)?.error as { code?: string; message?: string; fields?: Record<string, string> } | undefined
      const wait = Number(res.headers.get('retry-after'))
      throw new GoodEggsApiError(res.status, error?.code ?? 'unknown', error?.message ?? `The API answered ${res.status}.`, error?.fields, Number.isFinite(wait) && wait > 0 ? wait : undefined)
    }
    if (json === undefined) throw new GoodEggsApiError(res.status, 'unknown', 'The API did not answer in JSON.')
    return json as T
  }
  const one = async <T>(method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown): Promise<T> => (await request<{ data: T }>(method, path, { body })).data
  const listing = <T, Q extends ListQuery = ListQuery>(path: string): Listing<T, Q> => ({
    list: (query) => request<Page<T>>('GET', path, { query }),
    async *all(query) {
      let after = query?.after
      do {
        const page = await request<Page<T>>('GET', path, { query: { ...query, after } })
        yield* page.data
        after = page.next_after ?? undefined
      } while (after !== undefined)
    },
  })
  const id = (n: number): string => {
    if (!Number.isSafeInteger(n) || n < 1) throw new TypeError('an id is a whole number, 1 or more')
    return String(n)
  }

  return {
    /** The charity the token belongs to and what the token may do: a connection test any token can make. */
    whoami: () => one<Account>('GET', ''),
    /** Manage's features and which are switched on. Any token. */
    features: () => one<Feature[]>('GET', '/features'),
    /** People: contact details. Needs People. */
    people: { ...listing<Person>('/people'), /** One person, with their consents. */ get: (personId: number) => one<PersonWithConsents>('GET', `/people/${id(personId)}`) },
    /** Volunteer records. Needs People. */
    volunteers: listing<Volunteer>('/volunteers'),
    /** Donations, amounts in pence. Needs Fundraising. */
    donations: { ...listing<Donation>('/donations'), get: (donationId: number) => one<Donation>('GET', `/donations/${id(donationId)}`) },
    /** Calendar events and who came. Needs Activities. */
    events: {
      ...listing<Event>('/events'),
      get: (eventId: number) => one<Event>('GET', `/events/${id(eventId)}`),
      /** Who was invited to one event and whether they came. */
      attendance: (eventId: number) => listing<Attendance>(`/events/${id(eventId)}/attendance`),
    },
    /** Cases: whose, the pathway, the status and the dates. Needs Casework. */
    cases: { ...listing<Case>('/cases'), get: (caseId: number) => one<Case>('GET', `/cases/${id(caseId)}`) },
    /** Partner organisations. Reading needs Organisations; adding and editing needs "Organisations: add and edit". */
    partners: {
      ...listing<Partner>('/partners'),
      get: (partnerId: number) => one<Partner>('GET', `/partners/${id(partnerId)}`),
      create: (partner: NewPartner) => one<Partner>('POST', '/partners', partner),
      /** Changes only the fields sent. */
      update: (partnerId: number, changes: PartnerChanges) => one<Partner>('PATCH', `/partners/${id(partnerId)}`, changes),
    },
    /** The directory's organisations. Same permissions as partners. */
    organisations: {
      ...listing<Organisation>('/organisations'),
      get: (organisationId: number) => one<Organisation>('GET', `/organisations/${id(organisationId)}`),
      create: (organisation: NewOrganisation) => one<Organisation>('POST', '/organisations', organisation),
      /** Changes only the fields sent. */
      update: (organisationId: number, changes: OrganisationChanges) => one<Organisation>('PATCH', `/organisations/${id(organisationId)}`, changes),
    },
  }
}

export type GoodEggsClient = ReturnType<typeof createClient>
