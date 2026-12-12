import { sql } from 'drizzle-orm'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import pg from 'pg'

export type Db = NodePgDatabase
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
export type DbOrTx = Db | Tx

let pool: { db: Db; pg: pg.Pool } | null = null

/** The pool. Lazy: nothing connects until the first request. Outside withTenant, tenant tables show no rows. */
export function getDb(): Db {
  if (pool) return pool.db
  const connectionString = process.env.DATABASE_URL
  if (!connectionString) throw new Error('DATABASE_URL is not set')
  const p = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 10_000 })
  pool = { db: drizzle(p), pg: p }
  return pool.db
}
export const closeDb = async (): Promise<void> => { await pool?.pg.end(); pool = null }

const TENANT_ID = /^[a-z][a-z0-9-]{1,30}$/

/**
 * Runs `fn` in one transaction whose rows are one charity's: sets `app.tenant_id` for the transaction, which is what
 * every tenant table's row-level security policy reads. The database role must not bypass RLS (the main app's
 * `spin_app`); `pnpm test:int` proves another charity's rows stay hidden.
 */
export async function withTenant<T>(tenantId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  if (!TENANT_ID.test(tenantId)) throw new Error('withTenant: not a tenant id')
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.tenant_id', ${tenantId}, true)`)
    return fn(tx)
  })
}
