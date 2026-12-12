// Partners and directory organisations (scope Organisations). A token reads names, contact details and what each
// organisation is to the charity: never a partner's notes or tags, never an organisation's internal notes, contacts,
// logo or tags. Adding and editing them is not done here: src/forward.ts passes a change to the platform's own app,
// which owns the rules for one.
import { and, asc, eq, gt, gte, type SQL } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { directoryOrganisations, partners } from '../db/schema.js'
import { pageOf, type Page, type PageOpts } from '../params.js'

export type ApiPartner = {
  id: number; name: string; contact_name: string | null; email: string | null; phone: string | null; website: string | null; address: string | null
  organisation_id: number | null; incorporated: boolean; email_source: string | null; archived: boolean; created_at: string; updated_at: string
}
type PartnerRow = typeof partners.$inferSelect
const shapePartner = (r: PartnerRow): ApiPartner => ({
  id: r.id, name: r.name, contact_name: r.contactName, email: r.email, phone: r.phone, website: r.website, address: r.address,
  organisation_id: r.directoryOrganisationPayloadId, incorporated: r.incorporated, email_source: r.emailSource, archived: r.archivedAt !== null,
  created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})

/** A page of partners by id, archived ones included (`archived` says so). */
export async function listPartners(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiPartner>> {
  const where: SQL[] = [eq(partners.tenantId, tenantId)]
  if (opts.after !== undefined) where.push(gt(partners.id, opts.after))
  if (opts.updatedSince) where.push(gte(partners.updatedAt, opts.updatedSince))
  const rows = await db.select().from(partners).where(and(...where)).orderBy(asc(partners.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shapePartner)
}

/** One partner, or null: unknown or another charity's. */
export async function getPartner(db: DbOrTx, tenantId: string, id: number): Promise<ApiPartner | null> {
  const [row] = await db.select().from(partners).where(and(eq(partners.tenantId, tenantId), eq(partners.id, id))).limit(1)
  return row ? shapePartner(row) : null
}

export type ApiOrganisation = {
  id: number; name: string; website: string | null; description: string | null; locality: string; show_on_website: boolean; list_in_directory: boolean
  relationships: string[]; created_at: string; updated_at: string
}
const o = directoryOrganisations
type OrganisationRow = typeof directoryOrganisations.$inferSelect
const shapeOrganisation = (r: OrganisationRow): ApiOrganisation => ({
  id: r.id, name: r.name, website: r.website, description: r.description, locality: r.locality, show_on_website: r.showOnWebsite, list_in_directory: r.listInDirectory,
  relationships: r.relationships, created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})

/** A page of the directory's organisations by id. */
export async function listOrganisations(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiOrganisation>> {
  const where: SQL[] = [eq(o.tenantId, tenantId)]
  if (opts.after !== undefined) where.push(gt(o.id, opts.after))
  if (opts.updatedSince) where.push(gte(o.updatedAt, opts.updatedSince))
  const rows = await db.select().from(o).where(and(...where)).orderBy(asc(o.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shapeOrganisation)
}

/** One organisation, or null: unknown or another charity's. */
export async function getOrganisation(db: DbOrTx, tenantId: string, id: number): Promise<ApiOrganisation | null> {
  const [row] = await db.select().from(o).where(and(eq(o.tenantId, tenantId), eq(o.id, id))).limit(1)
  return row ? shapeOrganisation(row) : null
}
