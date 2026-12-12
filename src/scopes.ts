// What an API token may read, chosen by the admin who makes it in Manage (/manage/api-tokens). Each scope is one of
// Manage's sections at Read, never more. Kept in step with src/lib/api/scopes.ts in the main repo, which owns the list
// (and the database check on tenant_api_tokens.scopes).

/** The sections a token can be given, in the order the form lists them. */
export const API_SCOPES = ['people', 'fundraising', 'activities', 'casework'] as const
export type ApiScope = (typeof API_SCOPES)[number]

export const API_SCOPE_LABELS: Record<ApiScope, string> = { people: 'People', fundraising: 'Fundraising', activities: 'Activities', casework: 'Casework' }

/** What each scope lets a token read, in the form and the reference. */
export const API_SCOPE_HINTS: Record<ApiScope, string> = {
  people: 'Contact details, consents and volunteers. Never gender, ethnicity, date of birth or notes.',
  fundraising: 'Donations: who gave, how much and when. Never notes or card details.',
  activities: 'Calendar events and who attended each one.',
  casework: 'Cases: whose, the pathway, the status and the dates. Never summaries, notes or files.',
}

/** A token made before scopes were chosen, and the form's starting choice. */
export const DEFAULT_API_SCOPES: readonly ApiScope[] = ['people']

const isScope = (v: unknown): v is ApiScope => typeof v === 'string' && (API_SCOPES as readonly string[]).includes(v)
/** The known scopes in a stored list, in API_SCOPES order, once each. Anything unknown is dropped (fail closed). */
export const parseScopes = (stored: unknown): ApiScope[] => (Array.isArray(stored) ? API_SCOPES.filter((s) => stored.some((v) => isScope(v) && v === s)) : [])

/** "People and Fundraising", for the email and the tokens list. */
export const scopeSummary = (scopes: readonly ApiScope[]): string => {
  const names = API_SCOPES.filter((s) => scopes.includes(s)).map((s) => API_SCOPE_LABELS[s])
  return names.length <= 1 ? (names[0] ?? 'Nothing') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}
