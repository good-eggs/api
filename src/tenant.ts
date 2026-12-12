// Which charity a request is for. On a charity's own address it is the hostname's (mirrors src/lib/tenant/{host,resolve}.ts
// in the main repo); on the shared API hostname (API_HOST) it is the token's (src/tokens.ts, tenantOfToken).
import { eq } from 'drizzle-orm'
import { getDb } from './db/client.js'
import { tenantDomains, tenants } from './db/schema.js'

export type Env = Record<string, string | undefined>
export type HostTenant = { tenantId: string; tenantName: string; status: 'active' | 'suspended'; host: string }

export const PLATFORM_TENANT_ID = 'platform'
export const isProduction = (env: Env = process.env): boolean => env.APP_ENV === 'production'
export const isLocalHost = (host: string): boolean => host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')

const HOSTNAME = /^[a-z0-9.-]+$/
/** A hostname as the platform stores it: lower-case, no port, no trailing dot. Null for anything else. */
export function normaliseHost(raw: string | null | undefined): string | null {
  const first = raw?.split(',')[0]?.trim()
  // ASCII before lower-casing: toLowerCase maps some non-ASCII letters to ASCII ones.
  if (!first || !/^[A-Za-z0-9.:[\]-]+$/.test(first)) return null
  const lower = first.toLowerCase()
  if (/^\[::1\](:\d+)?$/.test(lower)) return 'localhost'
  const host = lower.replace(/:\d+$/, '').replace(/\.+$/, '')
  if (!host || host.length > 253 || !HOSTNAME.test(host) || /^[.-]/.test(host) || host.includes('..')) return null
  return host
}
/** X-Forwarded-Host when present (the edge sets it to the charity's address), else Host. */
export const requestHost = (h: Headers): string | null => normaliseHost(h.get('x-forwarded-host') || h.get('host'))
/** The shared API hostname (API_HOST, e.g. api.goodeggs.net), or null when it is unset or malformed. */
export const apiHost = (env: Env = process.env): string | null => normaliseHost(env.API_HOST)
export const originFor = (host: string, env: Env = process.env): string => (isLocalHost(host) ? `http://${host}:${env.PORT || '8787'}` : `https://${host}`)

type Row = { tenantId: string; tenantName: string; status: string }
const byHost = async (host: string): Promise<Row | null> => (await getDb().select({ tenantId: tenants.id, tenantName: tenants.name, status: tenants.status })
  .from(tenantDomains).innerJoin(tenants, eq(tenants.id, tenantDomains.tenantId)).where(eq(tenantDomains.hostname, host)).limit(1))[0] ?? null
const byId = async (id: string): Promise<Row | null> => (await getDb().select({ tenantId: tenants.id, tenantName: tenants.name, status: tenants.status })
  .from(tenants).where(eq(tenants.id, id)).limit(1))[0] ?? null

/** A hostname's answer is remembered this long: a new domain, or a suspension, takes effect within a minute. */
export const TENANT_CACHE_MS = 60_000
/** Hostnames come from requests, so the memo is capped: past this many, the oldest answer goes first. */
const TENANT_CACHE_MAX = 1000
const memo = new Map<string, { at: number; value: HostTenant | null }>()
export const clearTenantCache = (): void => memo.clear()

export type ResolveDeps = { byHost: typeof byHost; byId: typeof byId; now: () => number; env: Env }

/** The charity that owns a normalised hostname, or null. Only `active` is open: any other status reads as suspended. */
export async function resolveTenant(host: string, over: Partial<ResolveDeps> = {}): Promise<HostTenant | null> {
  const d: ResolveDeps = { byHost, byId, now: Date.now, env: process.env, ...over }
  const hit = memo.get(host)
  if (hit && d.now() - hit.at < TENANT_CACHE_MS) return hit.value
  let row: Row | null = null
  // In production a local Host header names no charity; in development an unlisted one is DEFAULT_TENANT's.
  if (!(isProduction(d.env) && isLocalHost(host))) {
    row = await d.byHost(host)
    if (!row && !isProduction(d.env) && isLocalHost(host) && d.env.DEFAULT_TENANT) row = await d.byId(d.env.DEFAULT_TENANT)
  }
  const value = row ? { tenantId: row.tenantId, tenantName: row.tenantName, status: row.status === 'active' ? 'active' as const : 'suspended' as const, host } : null
  memo.delete(host)
  if (memo.size >= TENANT_CACHE_MAX) memo.delete(memo.keys().next().value!)
  memo.set(host, { at: d.now(), value })
  return value
}

/** The charity of the request these headers came with, or null: an unknown, malformed or missing host. */
export const tenantForHeaders = async (h: Headers): Promise<HostTenant | null> => {
  const host = requestHost(h)
  return host ? resolveTenant(host) : null
}
