// Rate limits, counted in the same Upstash keys as the main app's /api/v1 (prefix and key shape are identical), so the
// two share one budget while both serve the API. Mirrors src/lib/forms/rateLimit.ts in the main repo.
import crypto from 'node:crypto'
import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'

export type Limiter = { limit(key: string): Promise<{ success: boolean }> }
export type LimitOptions = { prefix: string; max: number; windowMs: number }
/** Every request, with a token or not: 120 a minute per address per charity (a guesser is slowed before any lookup). */
export const API_IP_LIMIT: LimitOptions = { prefix: 'api-v1-ip', max: 120, windowMs: 60_000 }
/** One token, wherever it is used from: 300 a minute. */
export const API_TOKEN_LIMIT: LimitOptions = { prefix: 'api-v1-token', max: 300, windowMs: 60_000 }

export const tenantKey = (tenantId: string, client: string): string => `${tenantId}:${client}`

/** Per-process sliding window: development and tests, and production only when Upstash is not configured (warned). */
export function memoryLimiter(max: number, windowMs: number, now: () => number = Date.now): Limiter {
  const hits = new Map<string, number[]>()
  let calls = 0
  return {
    async limit(key) {
      const t = now()
      if (++calls % 100 === 0) for (const [k, times] of hits) if (!times.some((x) => t - x < windowMs)) hits.delete(k)
      const recent = (hits.get(key) ?? []).filter((x) => t - x < windowMs)
      const success = recent.length < max
      if (success) recent.push(t)
      hits.set(key, recent)
      return { success }
    },
  }
}

const shared = new Map<string, Limiter>()
export function getLimiter(opts: LimitOptions): Limiter {
  const existing = shared.get(opts.prefix)
  if (existing) return existing
  const url = process.env.UPSTASH_REDIS_REST_URL
  const token = process.env.UPSTASH_REDIS_REST_TOKEN
  let limiter: Limiter
  if (url && token) {
    const rl = new Ratelimit({ redis: new Redis({ url, token }), limiter: Ratelimit.slidingWindow(opts.max, `${Math.round(opts.windowMs / 1000)} s`), prefix: opts.prefix })
    limiter = { limit: async (key) => ({ success: (await rl.limit(key)).success }) }
  } else {
    if (process.env.APP_ENV === 'production') console.warn(`rate limit (${opts.prefix}): UPSTASH_REDIS_REST_URL/TOKEN not set, using per-instance rate limiting`)
    limiter = memoryLimiter(opts.max, opts.windowMs)
  }
  shared.set(opts.prefix, limiter)
  return limiter
}

const sha256 = (s: string): Buffer => crypto.createHash('sha256').update(s).digest()
const sameSecret = (given: string | null, secret: string): boolean => given !== null && crypto.timingSafeEqual(sha256(given), sha256(secret))

/**
 * The address a limiter counts a request under. A client can send any X-Forwarded-For, so once EDGE_PROXY_SECRET is set
 * only two things are believed: the address our own edge Worker names (X-Edge-Client-IP, with the secret in
 * X-Edge-Secret), and otherwise the last X-Forwarded-For address, which Google's front end adds itself.
 */
export function clientIp(h: Headers, env: Record<string, string | undefined> = process.env): string {
  const forwarded = (h.get('x-forwarded-for') ?? '').split(',').map((a) => a.trim()).filter(Boolean)
  const secret = env.EDGE_PROXY_SECRET
  if (!secret) return forwarded[0] || h.get('x-real-ip')?.trim() || 'unknown'
  const named = h.get('x-edge-client-ip')?.trim()
  if (named && sameSecret(h.get('x-edge-secret'), secret)) return named
  return forwarded.at(-1) || 'unknown'
}
