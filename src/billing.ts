// The billing hold: nothing is served for a charity whose subscription Stripe has given up on, as in Manage.
// Mirrors onHold in src/lib/billing/status.ts in the main repo.
import { eq } from 'drizzle-orm'
import { getDb } from './db/client.js'
import { tenantBilling, tenants } from './db/schema.js'

export type HoldFacts = { pricePence: number | null; status: string; cancelledUnpaid: boolean; holdWaivedAt: Date | null; billingExempt: boolean }

/** Stripe has given up (unpaid, or cancelled for non-payment), the operator has not lifted it, and the charity is not exempt, unpriced or a demo. */
export const onHold = (row: HoldFacts | null, demo: boolean): boolean =>
  row !== null && !demo && !row.billingExempt && row.pricePence !== null && row.holdWaivedAt === null
  && (row.status === 'unpaid' || (row.status === 'cancelled' && row.cancelledUnpaid))

/** Whether the charity is on hold now. A charity with no billing row is not. Throws when the database does: the request then fails closed (500). */
export async function isOnHold(tenantId: string): Promise<boolean> {
  const [row] = await getDb().select({
    billingTenant: tenantBilling.tenantId, pricePence: tenantBilling.pricePence, status: tenantBilling.status, billingExempt: tenantBilling.billingExempt,
    cancelledUnpaid: tenantBilling.cancelledUnpaid, holdWaivedAt: tenantBilling.holdWaivedAt, demo: tenants.demo,
  }).from(tenants).leftJoin(tenantBilling, eq(tenantBilling.tenantId, tenants.id)).where(eq(tenants.id, tenantId)).limit(1)
  if (!row || row.billingTenant === null) return false
  return onHold({ pricePence: row.pricePence, status: row.status ?? 'none', billingExempt: row.billingExempt ?? false, cancelledUnpaid: row.cancelledUnpaid ?? false, holdWaivedAt: row.holdWaivedAt }, row.demo)
}
