// Casework (scope Casework). A token reads whose case it is, the pathway, the status, the level of concern and the
// dates: never the summary, notes, interactions, outcomes or files. An erased person's cases are never served.
import { and, asc, eq, gt, gte, isNull, type SQL } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { casePathways, cases, people } from '../db/schema.js'
import { pageOf, type Page, type PageOpts } from '../params.js'

export type ApiCase = { id: number; person_id: number; pathway: string; status: string; concern: string; start_date: string; end_date: string | null; created_at: string; updated_at: string }

const COLUMNS = {
  id: cases.id, personId: cases.personId, pathway: casePathways.name, status: cases.status, concern: cases.concern, startDate: cases.startDate,
  endDate: cases.endDate, createdAt: cases.createdAt, updatedAt: cases.updatedAt,
}
type Row = { id: number; personId: number; pathway: string; status: string; concern: string; startDate: string; endDate: string | null; createdAt: Date; updatedAt: Date }
const shape = (r: Row): ApiCase => ({
  id: r.id, person_id: r.personId, pathway: r.pathway, status: r.status, concern: r.concern, start_date: r.startDate, end_date: r.endDate,
  created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})
const from = (db: DbOrTx) => db.select(COLUMNS).from(cases)
  .innerJoin(casePathways, and(eq(casePathways.id, cases.pathwayId), eq(casePathways.tenantId, cases.tenantId)))
  .innerJoin(people, and(eq(people.id, cases.personId), eq(people.tenantId, cases.tenantId)))

export async function listCases(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiCase>> {
  const where: SQL[] = [eq(cases.tenantId, tenantId), isNull(people.erasedAt)]
  if (opts.after !== undefined) where.push(gt(cases.id, opts.after))
  if (opts.updatedSince) where.push(gte(cases.updatedAt, opts.updatedSince))
  const rows = await from(db).where(and(...where)).orderBy(asc(cases.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shape)
}

/** One case, or null: unknown, another charity's, or an erased person's. */
export async function getCase(db: DbOrTx, tenantId: string, id: number): Promise<ApiCase | null> {
  const [row] = await from(db).where(and(eq(cases.tenantId, tenantId), eq(cases.id, id), isNull(people.erasedAt))).limit(1)
  return row ? shape(row) : null
}
