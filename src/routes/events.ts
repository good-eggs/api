// The charity's calendar (the events staff run, not the website's public listing) and who came (scope Activities).
// Event notes and attendance notes are left out; an erased person's attendance is never served.
import { and, asc, eq, gt, gte, isNull, type SQL } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { attendance, internalEvents, people } from '../db/schema.js'
import { pageOf, type Page, type PageOpts } from '../params.js'

export type ApiEvent = { id: number; title: string; kind: string; starts_at: string; ends_at: string; location: string | null; created_at: string; updated_at: string }
export type ApiAttendance = { id: number; person_id: number; status: string; checked_in_at: string | null; updated_at: string }

const COLUMNS = {
  id: internalEvents.id, title: internalEvents.title, kind: internalEvents.kind, startsAt: internalEvents.startsAt, endsAt: internalEvents.endsAt,
  location: internalEvents.location, createdAt: internalEvents.createdAt, updatedAt: internalEvents.updatedAt,
}
type Row = { id: number; title: string; kind: string; startsAt: Date; endsAt: Date; location: string | null; createdAt: Date; updatedAt: Date }
const shape = (r: Row): ApiEvent => ({
  id: r.id, title: r.title, kind: r.kind, starts_at: r.startsAt.toISOString(), ends_at: r.endsAt.toISOString(), location: r.location,
  created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})

export async function listEvents(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiEvent>> {
  const where: SQL[] = [eq(internalEvents.tenantId, tenantId)]
  if (opts.after !== undefined) where.push(gt(internalEvents.id, opts.after))
  if (opts.updatedSince) where.push(gte(internalEvents.updatedAt, opts.updatedSince))
  const rows = await db.select(COLUMNS).from(internalEvents).where(and(...where)).orderBy(asc(internalEvents.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shape)
}

export async function getEvent(db: DbOrTx, tenantId: string, id: number): Promise<ApiEvent | null> {
  const [row] = await db.select(COLUMNS).from(internalEvents).where(and(eq(internalEvents.tenantId, tenantId), eq(internalEvents.id, id))).limit(1)
  return row ? shape(row) : null
}

/** A page of one event's attendance by id, or null when the event is unknown. People are ids: read them at /people/{id} (scope People). */
export async function listAttendance(db: DbOrTx, tenantId: string, eventId: number, opts: PageOpts): Promise<Page<ApiAttendance> | null> {
  if (!(await getEvent(db, tenantId, eventId))) return null
  const where: SQL[] = [eq(attendance.tenantId, tenantId), eq(attendance.internalEventId, eventId), isNull(people.erasedAt)]
  if (opts.after !== undefined) where.push(gt(attendance.id, opts.after))
  if (opts.updatedSince) where.push(gte(attendance.updatedAt, opts.updatedSince))
  const rows = await db.select({ id: attendance.id, personId: attendance.personId, status: attendance.status, checkedInAt: attendance.checkedInAt, updatedAt: attendance.updatedAt })
    .from(attendance).innerJoin(people, and(eq(people.id, attendance.personId), eq(people.tenantId, attendance.tenantId)))
    .where(and(...where)).orderBy(asc(attendance.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, (r) => ({ id: r.id, person_id: r.personId, status: r.status, checked_in_at: r.checkedInAt?.toISOString() ?? null, updated_at: r.updatedAt.toISOString() }))
}
