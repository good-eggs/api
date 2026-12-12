// Which features of Manage a charity has switched on (any token may ask: the answer holds no record). The list is the
// main repo's registry (src/lib/manage/features.ts): a feature added there is added here.
import { eq } from 'drizzle-orm'
import type { DbOrTx } from '../db/client.js'
import { tenantSettings } from '../db/schema.js'

export const FEATURES: readonly { id: string; name: string; section: string }[] = [
  { id: 'families', name: 'Families', section: 'People' },
  { id: 'volunteers', name: 'Volunteers', section: 'People' },
  { id: 'cases', name: 'Cases', section: 'Casework' },
  { id: 'partners', name: 'Partners', section: 'Casework' },
  { id: 'tags', name: 'Tags', section: 'Casework' },
  { id: 'surveys', name: 'Surveys', section: 'Casework' },
  { id: 'bookings', name: 'Bookings', section: 'Activities' },
  { id: 'checkIn', name: 'Check people in', section: 'Activities' },
  { id: 'stock', name: 'Stock', section: 'Activities' },
  { id: 'donations', name: 'Donations', section: 'Fundraising' },
  { id: 'reports', name: 'Funder reports', section: 'Reporting' },
  { id: 'events', name: 'Events', section: 'Website' },
  { id: 'faqs', name: 'FAQs', section: 'Website' },
  { id: 'testimonials', name: 'Testimonials', section: 'Website' },
  { id: 'albums', name: 'Photo albums', section: 'Website' },
  { id: 'visits', name: 'Visits', section: 'Website' },
  { id: 'directory', name: 'Directory', section: 'Website' },
  { id: 'jobs', name: 'Jobs', section: 'Website' },
]

export type ApiFeature = { id: string; name: string; section: string; enabled: boolean }

/** Every feature and whether it is on. A switch only hides a feature in Manage: it is not a permission. */
export async function listFeatures(db: DbOrTx, tenantId: string): Promise<ApiFeature[]> {
  const [row] = await db.select({ featuresOff: tenantSettings.featuresOff }).from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).limit(1)
  const off = new Set(row?.featuresOff ?? [])
  return FEATURES.map((f) => ({ ...f, enabled: !off.has(f.id) }))
}
