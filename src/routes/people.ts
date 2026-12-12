// People and volunteers (scope People). Erased people are never served. Special category data (gender, ethnicity, date
// of birth), notes, families and DBS details are left out: a token reads contact details only.
import { and, asc, desc, eq, gt, gte, isNull, type SQL } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { people, personConsents, volunteers } from '../db/schema.js'
import { pageOf, type Page, type PageOpts } from '../params.js'

export type ApiPerson = {
  id: number; first_name: string; last_name: string | null; full_name: string; email: string | null; phone: string | null
  postcode: string | null; area: string | null; preferred_contact: string | null; roles: string[]; created_at: string; updated_at: string
}
export type ApiConsent = { type: string; given: boolean; date: string; source: string | null }
export type ApiVolunteer = { id: number; person_id: number; status: string; position: string | null; skills: string[]; availability: string | null; created_at: string; updated_at: string }

const COLUMNS = {
  id: people.id, firstName: people.firstName, lastName: people.lastName, fullName: people.fullName, email: people.email, phone: people.phone,
  postcode: people.postcode, area: people.area, preferredContact: people.preferredContact, roles: people.roles, createdAt: people.createdAt, updatedAt: people.updatedAt,
}
type Row = { id: number; firstName: string; lastName: string | null; fullName: string; email: string | null; phone: string | null; postcode: string | null; area: string | null; preferredContact: string | null; roles: string[]; createdAt: Date; updatedAt: Date }
const shape = (r: Row): ApiPerson => ({
  id: r.id, first_name: r.firstName, last_name: r.lastName, full_name: r.fullName, email: r.email, phone: r.phone, postcode: r.postcode,
  area: r.area, preferred_contact: r.preferredContact, roles: r.roles, created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})

/** A page of people by id (a stable order while people are added). */
export async function listPeople(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiPerson>> {
  const where: SQL[] = [eq(people.tenantId, tenantId), isNull(people.erasedAt)]
  if (opts.after !== undefined) where.push(gt(people.id, opts.after))
  if (opts.updatedSince) where.push(gte(people.updatedAt, opts.updatedSince))
  const rows = await db.select(COLUMNS).from(people).where(and(...where)).orderBy(asc(people.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shape)
}

/** One person with their consents (newest first), or null: unknown, another charity's, or erased. */
export async function getPerson(db: DbOrTx, tenantId: string, id: number): Promise<(ApiPerson & { consents: ApiConsent[] }) | null> {
  const [row] = await db.select(COLUMNS).from(people).where(and(eq(people.tenantId, tenantId), eq(people.id, id), isNull(people.erasedAt))).limit(1)
  if (!row) return null
  const consents = await db.select({ type: personConsents.type, given: personConsents.given, date: personConsents.date, source: personConsents.source })
    .from(personConsents).where(and(eq(personConsents.tenantId, tenantId), eq(personConsents.personId, id))).orderBy(desc(personConsents.date), desc(personConsents.id))
  return { ...shape(row), consents: consents.map((c) => ({ ...c, date: c.date.toISOString() })) }
}

/** A page of volunteer records by id. A volunteer is a person (`person_id`) with a status and skills. */
export async function listVolunteers(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiVolunteer>> {
  const where: SQL[] = [eq(volunteers.tenantId, tenantId), isNull(people.erasedAt)]
  if (opts.after !== undefined) where.push(gt(volunteers.id, opts.after))
  if (opts.updatedSince) where.push(gte(volunteers.updatedAt, opts.updatedSince))
  const rows = await db.select({
    id: volunteers.id, personId: volunteers.personId, status: volunteers.status, position: volunteers.position, skills: volunteers.skills,
    availability: volunteers.availability, createdAt: volunteers.createdAt, updatedAt: volunteers.updatedAt,
  }).from(volunteers).innerJoin(people, and(eq(people.id, volunteers.personId), eq(people.tenantId, volunteers.tenantId)))
    .where(and(...where)).orderBy(asc(volunteers.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, (r) => ({
    id: r.id, person_id: r.personId, status: r.status, position: r.position, skills: r.skills, availability: r.availability,
    created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
  }))
}
