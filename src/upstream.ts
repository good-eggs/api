// The platform's own app, where every request is answered. This service is the API's front door: it holds no
// database access, no table definitions and no rules about a charity's records. It names the hostname the caller
// used, passes the caller's token on untouched, and gives the app's answer back as it came.
//
// Requests go to APP_ORIGIN (the app's own address, set on the service) and nowhere else: never to a hostname taken
// from the request, so a token cannot be sent to an address a caller chose.
export type Env = Record<string, string | undefined>

/** How long the app has to answer. */
export const UPSTREAM_TIMEOUT_MS = 15_000

export type Ask = {
  method: string
  /** Under /api/v1 in the app, with any query string: `/partners/8?limit=5`. */
  path: string
  /** The hostname the caller used: the app finds the charity by it, or on the API hostname by the token. */
  host: string
  /** The caller's Authorization header, as sent. */
  authorization: string | null
  /** The body of a change, with its content type. */
  body?: { text: string; contentType: string | null }
  clientIp: string
}
export type Answer = { status: number; body: string; headers: Record<string, string> }
export type UpstreamDeps = { env: Env; fetch: typeof fetch }

export class Unavailable extends Error { override name = 'Unavailable' }

/** The headers of the app's answer a caller needs: how to retry, what an address takes, how to authenticate. */
const KEPT = ['www-authenticate', 'retry-after', 'allow'] as const

/** Asks the app and returns its answer. Anything but JSON coming back (a page, a redirect, nothing) is Unavailable. */
export async function askApp(ask: Ask, over: Partial<UpstreamDeps> = {}): Promise<Answer> {
  const d: UpstreamDeps = { env: process.env, fetch: globalThis.fetch, ...over }
  const origin = d.env.APP_ORIGIN?.replace(/\/+$/, '')
  if (!origin) throw new Unavailable('APP_ORIGIN is not set')
  const headers: Record<string, string> = { 'x-forwarded-host': ask.host }
  if (ask.authorization) headers.authorization = ask.authorization
  if (ask.body?.contentType) headers['content-type'] = ask.body.contentType
  // The app counts requests by address: it is told the caller's, the way the edge tells it, so one busy caller is not
  // every caller. Without the shared secret it counts this service's own address.
  if (d.env.EDGE_PROXY_SECRET) Object.assign(headers, { 'x-edge-client-ip': ask.clientIp, 'x-edge-secret': d.env.EDGE_PROXY_SECRET })
  let res: Response
  let body: string
  try {
    res = await d.fetch(`${origin}/api/v1${ask.path}`, { method: ask.method, headers, body: ask.body?.text, redirect: 'manual', signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) })
    body = await res.text()
  } catch {
    throw new Unavailable('the app did not answer')
  }
  // Every answer of the app's API is a JSON object. A page of HTML, a redirect or an empty body is the app being unwell.
  let parsed: unknown
  try { parsed = JSON.parse(body) } catch { throw new Unavailable('the app did not answer in JSON') }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed) || (res.status >= 300 && res.status < 400)) throw new Unavailable('the app did not answer in JSON')
  const kept: Record<string, string> = {}
  for (const name of KEPT) { const v = res.headers.get(name); if (v) kept[name] = v }
  return { status: res.status, body, headers: kept }
}
