// Checking a charity's API token. Tokens are made and revoked in Manage (the main repo, src/lib/api/tokens.ts): this
// service only verifies them. Only a SHA-256 hash is stored, so a token is looked up by its hash, in the charity's own
// scope (row-level security: another charity's token is not found).
import crypto from 'node:crypto'
import { and, eq, sql } from 'drizzle-orm'
import { getDb, type DbOrTx } from './db/client.js'
import { auditLog, tenantApiTokens, tenants, users } from './db/schema.js'
import { parseScopes, type ApiScope } from './scopes.js'

/** A token as the admin copies it: the prefix and 43 base64url characters (32 random bytes). */
export const API_TOKEN_SHAPE = /^ge_api_[A-Za-z0-9_-]{43}$/
export const hashToken = (token: string): string => crypto.createHash('sha256').update(token).digest('hex')
/** `last_used_at` is written at most this often per token. */
const TOUCH_EVERY = 60_000

export function bearerOf(h: Headers): string | null {
  const m = /^Bearer\s+(\S+)\s*$/i.exec(h.get('authorization') ?? '')
  return m ? m[1]! : null
}

/** Who a verified token acts for: the charity, the admin who made it (the audit's actor), and what it may read. */
export type ApiTokenHolder = { tokenId: number; tenantId: string; userId: string; scopes: ApiScope[] }

const sameUtcDay = (a: Date, b: Date): boolean => a.toISOString().slice(0, 10) === b.toISOString().slice(0, 10)

/**
 * Who a bearer token acts for in `tenantId`, or null. Null for a malformed, unknown, revoked or expired token, for one
 * made in another charity, and for one whose maker is no longer an active admin of this charity with 2FA on. Run inside
 * withTenant. Touches `last_used_at` at most once a minute, and audits the token's first request of each (UTC) day as
 * `api_token.use`, by its maker: the same row the main app writes, so the charity's audit log reads the same either way.
 */
export async function verifyApiToken(db: DbOrTx, tenantId: string, raw: string | null | undefined, now = new Date()): Promise<ApiTokenHolder | null> {
  if (!raw || !API_TOKEN_SHAPE.test(raw)) return null
  const [row] = await db.select({
    id: tenantApiTokens.id, expiresAt: tenantApiTokens.expiresAt, revokedAt: tenantApiTokens.revokedAt, lastUsedAt: tenantApiTokens.lastUsedAt, scopes: tenantApiTokens.scopes,
    userId: users.id, userTenant: users.tenantId, active: users.active, isAdmin: users.isAdmin, twoFactorEnabled: users.twoFactorEnabled,
  }).from(tenantApiTokens).innerJoin(users, eq(users.id, tenantApiTokens.userId))
    .where(and(eq(tenantApiTokens.tenantId, tenantId), eq(tenantApiTokens.tokenHash, hashToken(raw)))).limit(1)
  if (!row || row.revokedAt || row.expiresAt <= now) return null
  if (row.userTenant !== tenantId || !row.active || !row.isAdmin || row.twoFactorEnabled !== true) return null
  if (!row.lastUsedAt || now.getTime() - row.lastUsedAt.getTime() >= TOUCH_EVERY) {
    await db.update(tenantApiTokens).set({ lastUsedAt: now }).where(and(eq(tenantApiTokens.tenantId, tenantId), eq(tenantApiTokens.id, row.id)))
    if (!row.lastUsedAt || !sameUtcDay(row.lastUsedAt, now)) {
      await db.insert(auditLog).values({ tenantId, action: 'api_token.use', actorUserId: row.userId, entityType: 'api_token', entityId: String(row.id), at: now })
    }
  }
  return { tokenId: row.id, tenantId, userId: row.userId, scopes: parseScopes(row.scopes) }
}

/**
 * The charity a token belongs to, or null: for the shared API hostname, where no hostname names the charity. The one
 * read in this service that looks across charities (`app.platform`, as the main app's operator tools do), and it reads
 * only which charity holds this exact hash: a caller learns nothing they could not by using the token. Whether the
 * token is still good is verifyApiToken's job, in that charity's own scope.
 */
export async function tenantOfToken(raw: string | null | undefined): Promise<{ tenantId: string; tenantName: string; status: 'active' | 'suspended' } | null> {
  if (!raw || !API_TOKEN_SHAPE.test(raw)) return null
  const row = await getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.platform', 'on', true)`)
    return (await tx.select({ tenantId: tenants.id, tenantName: tenants.name, status: tenants.status })
      .from(tenantApiTokens).innerJoin(tenants, eq(tenants.id, tenantApiTokens.tenantId)).where(eq(tenantApiTokens.tokenHash, hashToken(raw))).limit(1))[0] ?? null
  })
  return row ? { tenantId: row.tenantId, tenantName: row.tenantName, status: row.status === 'active' ? 'active' : 'suspended' } : null
}
