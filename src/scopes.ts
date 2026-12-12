// What an API token may do, chosen by the admin who makes it in Manage (/manage/api-tokens). Four scopes are one of
// Manage's sections at Read. Organisations is its own pair: `organisations` reads partners and directory organisations,
// `organisations:write` adds and edits them (and reads them too). Kept in step with src/lib/api/scopes.ts in the main
// repo, which owns the list (and the database check on tenant_api_tokens.scopes).

/** Everything a token can be given, in the order the form lists them. */
export const API_SCOPES = ['people', 'fundraising', 'activities', 'casework', 'organisations', 'organisations:write'] as const
export type ApiScope = (typeof API_SCOPES)[number]

/** The scopes that let a token change records. */
export const API_WRITE_SCOPES: readonly ApiScope[] = ['organisations:write']
export const isWriteScope = (s: ApiScope): boolean => API_WRITE_SCOPES.includes(s)
/** The scopes that only read, as the form's first group lists them. */
export const API_READ_SCOPES: readonly ApiScope[] = API_SCOPES.filter((s) => !isWriteScope(s))

export const API_SCOPE_LABELS: Record<ApiScope, string> = {
  people: 'People', fundraising: 'Fundraising', activities: 'Activities', casework: 'Casework',
  organisations: 'Organisations', 'organisations:write': 'Organisations: add and edit',
}

/** What each scope lets a token do, in the form and the reference. */
export const API_SCOPE_HINTS: Record<ApiScope, string> = {
  people: 'Contact details, consents and volunteers. Never gender, ethnicity, date of birth or notes.',
  fundraising: 'Donations: who gave, how much and when. Never notes or card details.',
  activities: 'Calendar events and who attended each one.',
  casework: 'Cases: whose, the pathway, the status and the dates. Never summaries, notes or files.',
  organisations: 'Partners and the organisations in your directory: names, contact details and relationships. Never notes.',
  'organisations:write': 'Add and edit partners and directory organisations. Never delete. A new organisation stays off your website until it is switched on.',
}

/** A token made before scopes were chosen, and the form's starting choice. */
export const DEFAULT_API_SCOPES: readonly ApiScope[] = ['people']

const isScope = (v: unknown): v is ApiScope => typeof v === 'string' && (API_SCOPES as readonly string[]).includes(v)
/** The known scopes in a stored list, in API_SCOPES order, once each. Anything unknown is dropped (fail closed). */
export const parseScopes = (stored: unknown): ApiScope[] => (Array.isArray(stored) ? API_SCOPES.filter((s) => stored.some((v) => isScope(v) && v === s)) : [])

/** Whether a token holds `need`. A write scope reads too: `organisations:write` passes for `organisations`. */
export const hasScope = (scopes: readonly ApiScope[], need: ApiScope): boolean =>
  scopes.includes(need) || (!isWriteScope(need) && scopes.some((s) => s === `${need}:write`))

const list = (names: string[]): string => (names.length <= 1 ? (names[0] ?? 'nothing') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)

/** "People and Fundraising", for the tokens list. */
export const scopeSummary = (scopes: readonly ApiScope[]): string => {
  const names = API_SCOPES.filter((s) => scopes.includes(s)).map((s) => API_SCOPE_LABELS[s])
  return names.length ? list(names) : 'Nothing'
}

/** "read People and Organisations, and add and edit Organisations", for the email every admin gets when a token is made. */
export const scopeSentence = (scopes: readonly ApiScope[]): string => {
  const reads = API_READ_SCOPES.filter((s) => hasScope(scopes, s)).map((s) => API_SCOPE_LABELS[s])
  const changes = API_WRITE_SCOPES.filter((s) => scopes.includes(s)).map((s) => API_SCOPE_LABELS[s.replace(':write', '') as ApiScope])
  return `read ${list(reads)}${changes.length ? `, and add and edit ${list(changes)},` : ''}`
}
