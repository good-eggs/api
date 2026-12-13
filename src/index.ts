import * as ops from './generated/client.js'
import type { Err, Ok, RequestOptions } from './generated/runtime.js'
import type * as Schemas from './generated/types.js'

export type Person = Schemas.Person
export type Consent = Schemas.Consent
export type Volunteer = Schemas.Volunteer
export type Donation = Schemas.Donation
export type Event = Schemas.Event
export type Attendance = Schemas.Attendance
export type Case = Schemas.Case
export type Partner = Schemas.Partner
export type Organisation = Schemas.Organisation
export type Feature = Schemas.Feature
/** The body of every refusal. */
export type ApiErrorBody = Schemas.ErrorModel

type Answer = Ok<number, unknown> | Err<number, unknown>
type Body<R> = Extract<R, { ok: true }> extends { data: infer B } ? B : never
type Data<R> = Body<R> extends { data: infer D } ? D : never
type Item<R> = Data<R> extends readonly (infer T)[] ? T : never

/** One page of a list: the records, and what to pass as `after` for the next page (null on the last). */
export type Page<T> = { data: T[]; next_after: string | null }
/** What every list takes: how many, where to carry on from, and only records changed since a date. */
export type ListQuery = NonNullable<ops.ListPeopleArgs['query']>

export type Account = Data<ops.WhoamiResult>
export type PersonWithConsents = Data<ops.GetPersonResult>
export type NewPartner = ops.CreatePartnerArgs['body']
export type PartnerChanges = ops.UpdatePartnerArgs['body']
export type NewOrganisation = ops.CreateOrganisationArgs['body']
export type OrganisationChanges = ops.UpdateOrganisationArgs['body']

/**
 * What an id looks like. Every record's id is this text (never a number), and so is the `after` of a list. Checked
 * before a request is sent, so a slip is a TypeError here and not a 404 from the API.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

/** A list's two ways in: one page at a time, or every record in turn. */
export type Listing<T, Q = ListQuery> = {
  /** One page. Pass its `next_after` back as `after` for the next one. */
  list(query?: Q): Promise<Page<T>>
  /** Every record, page after page: `for await (const partner of api.partners.all())`. */
  all(query?: Q): AsyncGenerator<T, void, undefined>
}

/** What a refusal's body says, when it is the API's own and not a gateway's page. */
function refusal(result: Err<number, unknown>): GoodEggsApiError {
  const body = result.error as Partial<ApiErrorBody> | string | undefined
  const error = typeof body === 'object' ? body.error : undefined
  const wait = Number(result.response.headers.get('retry-after'))
  return new GoodEggsApiError(result.status, error?.code ?? 'unknown', error?.message ?? `The API answered ${result.status}.`, error?.fields, Number.isFinite(wait) && wait > 0 ? wait : undefined)
}

/** The JSON of an answer, or the refusal thrown. */
async function answer<R extends Answer>(asked: Promise<R>): Promise<Body<R>> {
  const result: Answer = await asked
  if (!result.ok) throw refusal(result)
  if (result.data === null || typeof result.data !== 'object') throw new GoodEggsApiError(result.status, 'unknown', 'The API did not answer in JSON.')
  return result.data as Body<R>
}

/**
 * A client for one token. Every method asks the API once and answers with typed data, or throws GoodEggsApiError.
 * A token reads only what the admin who made it ticked: asking for anything else is a 403.
 *
 * The requests themselves are the functions kiln generates from the API's description (`src/generated`); this gives
 * each of them the token and the address of one client, so two clients in one process never share either.
 */
export function createClient(options: ClientOptions) {
  const send = options.fetch ?? globalThis.fetch
  if (!options.token) throw new TypeError('createClient: a token is required')
  if (typeof send !== 'function') throw new TypeError('createClient: no fetch here; pass one as options.fetch')
  const init: RequestOptions = {
    baseUrl: (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, ''),
    headers: { authorization: `Bearer ${options.token}`, accept: 'application/json' },
    fetch: send,
  }

  const one = async <R extends Answer>(asked: Promise<R>): Promise<Data<R>> => ((await answer(asked)) as { data: Data<R> }).data
  const listing = <R extends Answer>(ask: (query: ListQuery | undefined) => Promise<R>): Listing<Item<R>> => {
    const page = async (query: ListQuery | undefined): Promise<Page<Item<R>>> => (await answer(ask(query))) as Page<Item<R>>
    return {
      list: page,
      async *all(query) {
        let after = query?.after
        do {
          const next = await page({ ...query, after })
          yield* next.data
          after = next.next_after ?? undefined
        } while (after !== undefined)
      },
    }
  }
  const at = (id: string): { path: { id: string } } => {
    if (typeof id !== 'string' || !UUID.test(id)) throw new TypeError('an id is the text the API gave as a record’s id, like 0193b3a0-7c1e-7000-8000-000000000001')
    return { path: { id } }
  }

  return {
    /** The charity the token belongs to and what the token may do: a connection test any token can make. */
    whoami: () => one(ops.whoami(init)),
    /** Manage's features and which are switched on. Any token. */
    features: () => one(ops.listFeatures(init)),
    /** People: contact details. Needs People. */
    people: { ...listing((query) => ops.listPeople({ query }, init)), /** One person, with their consents. */ get: (personId: string) => one(ops.getPerson(at(personId), init)) },
    /** Volunteer records. Needs People. */
    volunteers: listing((query) => ops.listVolunteers({ query }, init)),
    /** Donations, amounts in pence. Needs Fundraising. */
    donations: { ...listing((query) => ops.listDonations({ query }, init)), get: (donationId: string) => one(ops.getDonation(at(donationId), init)) },
    /** Calendar events and who came. Needs Activities. */
    events: {
      ...listing((query) => ops.listEvents({ query }, init)),
      get: (eventId: string) => one(ops.getEvent(at(eventId), init)),
      /** Who was invited to one event and whether they came. */
      attendance: (eventId: string) => {
        const event = at(eventId)
        return listing((query) => ops.listAttendance({ ...event, query }, init))
      },
    },
    /** Cases: whose, the pathway, the status and the dates. Needs Casework. */
    cases: { ...listing((query) => ops.listCases({ query }, init)), get: (caseId: string) => one(ops.getCase(at(caseId), init)) },
    /** Partner organisations. Reading needs Organisations; adding and editing needs "Organisations: add and edit". */
    partners: {
      ...listing((query) => ops.listPartners({ query }, init)),
      get: (partnerId: string) => one(ops.getPartner(at(partnerId), init)),
      create: (partner: NewPartner) => one(ops.createPartner({ body: partner }, init)),
      /** Changes only the fields sent. */
      update: (partnerId: string, changes: PartnerChanges) => one(ops.updatePartner({ ...at(partnerId), body: changes }, init)),
    },
    /** The directory's organisations. Same permissions as partners. */
    organisations: {
      ...listing((query) => ops.listOrganisations({ query }, init)),
      get: (organisationId: string) => one(ops.getOrganisation(at(organisationId), init)),
      create: (organisation: NewOrganisation) => one(ops.createOrganisation({ body: organisation }, init)),
      /** Changes only the fields sent. */
      update: (organisationId: string, changes: OrganisationChanges) => one(ops.updateOrganisation({ ...at(organisationId), body: changes }, init)),
    },
  }
}

export type GoodEggsClient = ReturnType<typeof createClient>
