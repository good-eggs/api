// Donations (scope Fundraising). Notes, Stripe ids and Gift Aid declarations are left out: a token reads who gave, how
// much, when and how.
import { and, asc, eq, gt, gte, type SQL } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { donations } from '../db/schema.js'
import { pageOf, type Page, type PageOpts } from '../params.js'

export type ApiDonation = {
  id: number; donor_person_id: number | null; donor_is_organisation: boolean; amount_pence: number; currency: string; date: string
  type: string; source: string; gift_aid: boolean; programme_id: number | null; refunded_at: string | null; created_at: string; updated_at: string
}
const COLUMNS = {
  id: donations.id, donorPersonId: donations.donorPersonId, amountPence: donations.amountPence, currency: donations.currency, date: donations.date,
  type: donations.type, source: donations.source, giftAid: donations.giftAid, programmeId: donations.programmeId, refundedAt: donations.refundedAt,
  createdAt: donations.createdAt, updatedAt: donations.updatedAt,
}
type Row = { id: number; donorPersonId: number | null; amountPence: number; currency: string; date: string; type: string; source: string; giftAid: boolean; programmeId: number | null; refundedAt: Date | null; createdAt: Date; updatedAt: Date }
const shape = (r: Row): ApiDonation => ({
  id: r.id, donor_person_id: r.donorPersonId, donor_is_organisation: r.donorPersonId === null, amount_pence: r.amountPence, currency: r.currency, date: r.date,
  type: r.type, source: r.source, gift_aid: r.giftAid, programme_id: r.programmeId, refunded_at: r.refundedAt?.toISOString() ?? null,
  created_at: r.createdAt.toISOString(), updated_at: r.updatedAt.toISOString(),
})

/** A page of donations by id, refunded ones included (`refunded_at` says so, as in Manage). */
export async function listDonations(db: DbOrTx, tenantId: string, opts: PageOpts): Promise<Page<ApiDonation>> {
  const where: SQL[] = [eq(donations.tenantId, tenantId)]
  if (opts.after !== undefined) where.push(gt(donations.id, opts.after))
  if (opts.updatedSince) where.push(gte(donations.updatedAt, opts.updatedSince))
  const rows = await db.select(COLUMNS).from(donations).where(and(...where)).orderBy(asc(donations.id)).limit(opts.limit + 1)
  return pageOf(rows, opts.limit, shape)
}

/** One donation, or null: unknown or another charity's. */
export async function getDonation(db: DbOrTx, tenantId: string, id: number): Promise<ApiDonation | null> {
  const [row] = await db.select(COLUMNS).from(donations).where(and(eq(donations.tenantId, tenantId), eq(donations.id, id))).limit(1)
  return row ? shape(row) : null
}
