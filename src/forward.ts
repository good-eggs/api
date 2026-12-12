// A change (POST, PATCH) is not made here. This service reads the database; the rules for adding or editing a record
// (what is valid, what is audited, what the website must refresh) live in the platform's own app, in one place. So a
// change that has passed this service's gates is sent on to that app's /api/v1, on one of the charity's own hostnames,
// with the same token, and its answer is given back as it came.
//
// It goes to APP_ORIGIN (the app's own address, set on the service), never to the charity's public hostname: a domain
// whose DNS points somewhere else must not be handed a token. Unset, changes answer 503.
import { asc, desc, eq } from 'drizzle-orm'
import { getDb } from './db/client.js'
import { tenantDomains } from './db/schema.js'
import { ApiError } from './errors.js'
import type { Env } from './tenant.js'

/** The largest body a change may send, in characters (the app's own limit). */
export const API_BODY_MAX = 32_768
/** How long the app has to answer. */
export const FORWARD_TIMEOUT_MS = 15_000

export type Change = { method: 'POST' | 'PATCH'; /** Under /api/v1, with any query string: `/partners/8`. */ path: string; token: string; body: string; clientIp: string }
export type Forwarded = { status: number; body: unknown }
export type ForwardDeps = { env: Env; fetch: typeof fetch; hostOf: (tenantId: string) => Promise<string | null> }

/** One of the charity's hostnames, its primary first: the app knows the charity by it. */
export const hostOfTenant = async (tenantId: string): Promise<string | null> =>
  (await getDb().select({ hostname: tenantDomains.hostname }).from(tenantDomains).where(eq(tenantDomains.tenantId, tenantId))
    .orderBy(desc(tenantDomains.isPrimary), asc(tenantDomains.hostname)).limit(1))[0]?.hostname ?? null

const UNAVAILABLE = () => new ApiError(503, 'unavailable', 'Changes cannot be made here just now. Reading still works. Please try again later.', { 'retry-after': '60' })

/** The body of a change as text, or a 400: it must be a JSON object of a sensible size. The app checks its fields. */
export async function changeBody(req: Request): Promise<string> {
  if (!/^application\/json\b/i.test(req.headers.get('content-type') ?? '')) throw new ApiError(400, 'bad_request', 'Send the body as JSON, with the header “Content-Type: application/json”.')
  const text = await req.text()
  if (text.length > API_BODY_MAX) throw new ApiError(400, 'bad_request', `The body is too large: keep it under ${API_BODY_MAX / 1024} KB.`)
  let value: unknown
  try { value = JSON.parse(text) } catch { throw new ApiError(400, 'bad_request', 'The body is not valid JSON.') }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new ApiError(400, 'bad_request', 'The body must be a JSON object, like {"name": "…"}.')
  return text
}

/** Sends a change to the app and returns its answer. Anything but the API's own JSON coming back is a 503 here. */
export async function forwardChange(tenantId: string, change: Change, over: Partial<ForwardDeps> = {}): Promise<Forwarded> {
  const d: ForwardDeps = { env: process.env, fetch: globalThis.fetch, hostOf: hostOfTenant, ...over }
  const origin = d.env.APP_ORIGIN?.replace(/\/+$/, '')
  const host = origin ? await d.hostOf(tenantId) : null
  if (!origin || !host) throw UNAVAILABLE()
  const headers: Record<string, string> = { authorization: `Bearer ${change.token}`, 'content-type': 'application/json', 'x-forwarded-host': host }
  // The app counts requests by address: it is told the caller's, the way the edge tells it, so one busy caller is not
  // every caller. Without the shared secret it counts this service's own address.
  if (d.env.EDGE_PROXY_SECRET) Object.assign(headers, { 'x-edge-client-ip': change.clientIp, 'x-edge-secret': d.env.EDGE_PROXY_SECRET })
  let res: Response
  try {
    res = await d.fetch(`${origin}/api/v1${change.path}`, { method: change.method, headers, body: change.body, redirect: 'manual', signal: AbortSignal.timeout(FORWARD_TIMEOUT_MS) })
  } catch {
    throw UNAVAILABLE()
  }
  const body: unknown = await res.json().catch(() => undefined)
  // Its answers are JSON objects with `data` or `error`. A page of HTML, a redirect or a 5xx is the app being unwell.
  if (res.status >= 500 || typeof body !== 'object' || body === null || !('data' in body || 'error' in body)) throw UNAVAILABLE()
  return { status: res.status, body }
}
