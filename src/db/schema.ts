// The tables this service reads, and only the columns it reads. The main repo (good-eggs/good-eggs, src/db/schema and
// drizzle/) owns the database: it creates and migrates every table here. Nothing in this repo runs a migration. A
// column this file names must exist there; tests/schema.int.test.ts selects every one of them to prove it.
import { bigint, boolean, date, integer, jsonb, pgSchema, text, timestamp } from 'drizzle-orm/pg-core'

const app = pgSchema('app')
const tz = { withTimezone: true } as const
const id = () => integer('id').primaryKey()
const tenantId = () => text('tenant_id').notNull()
const stamps = () => ({ createdAt: timestamp('created_at', tz).notNull(), updatedAt: timestamp('updated_at', tz).notNull() })

// No row-level security on these four: a request reads them before it knows its charity.
export const tenants = app.table('tenants', { id: text('id').primaryKey(), name: text('name').notNull(), status: text('status').notNull(), demo: boolean('demo').notNull() })
export const tenantDomains = app.table('tenant_domains', { hostname: text('hostname').primaryKey(), tenantId: tenantId(), isPrimary: boolean('is_primary').notNull() })
export const tenantBilling = app.table('tenant_billing', {
  tenantId: text('tenant_id').primaryKey(), pricePence: integer('price_pence'), status: text('status').notNull(), billingExempt: boolean('billing_exempt').notNull(),
  cancelledUnpaid: boolean('cancelled_unpaid').notNull(), holdWaivedAt: timestamp('hold_waived_at', tz),
})
export const users = app.table('users', {
  id: text('id').primaryKey(), tenantId: tenantId(), active: boolean('active').notNull(), isAdmin: boolean('is_admin').notNull(), twoFactorEnabled: boolean('two_factor_enabled'),
})

// Everything below is behind the tenant policy: rows are visible only inside withTenant (src/db/client.ts).
export const tenantApiTokens = app.table('tenant_api_tokens', {
  id: id(), tenantId: tenantId(), userId: text('user_id').notNull(), tokenHash: text('token_hash').notNull(), scopes: text('scopes').array().notNull(),
  expiresAt: timestamp('expires_at', tz).notNull(), lastUsedAt: timestamp('last_used_at', tz), revokedAt: timestamp('revoked_at', tz),
})
export const auditLog = app.table('audit_log', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(), tenantId: tenantId(), at: timestamp('at', tz).defaultNow().notNull(),
  actorUserId: text('actor_user_id'), action: text('action').notNull(), entityType: text('entity_type'), entityId: text('entity_id'),
  fields: text('fields').array().notNull().default([]), meta: jsonb('meta').notNull().default({}),
})
export const tenantSettings = app.table('tenant_settings', { tenantId: text('tenant_id').primaryKey(), featuresOff: text('features_off').array().notNull() })

export const people = app.table('people', {
  id: id(), tenantId: tenantId(), firstName: text('first_name').notNull(), lastName: text('last_name'), fullName: text('full_name').notNull(), email: text('email'),
  phone: text('phone'), postcode: text('postcode'), area: text('area'), preferredContact: text('preferred_contact'), roles: text('roles').array().notNull(),
  erasedAt: timestamp('erased_at', tz), ...stamps(),
})
export const personConsents = app.table('person_consents', {
  id: id(), tenantId: tenantId(), personId: integer('person_id').notNull(), type: text('type').notNull(), given: boolean('given').notNull(),
  date: timestamp('date', tz).notNull(), source: text('source'),
})
export const volunteers = app.table('volunteers', {
  id: id(), tenantId: tenantId(), personId: integer('person_id').notNull(), status: text('status').notNull(), skills: text('skills').array().notNull(),
  availability: text('availability'), position: text('position'), ...stamps(),
})
export const donations = app.table('donations', {
  id: id(), tenantId: tenantId(), donorPersonId: integer('donor_person_id'), amountPence: integer('amount_pence').notNull(), currency: text('currency').notNull(),
  date: date('date').notNull(), type: text('type').notNull(), giftAid: boolean('gift_aid').notNull(), programmeId: integer('programme_id'), source: text('source').notNull(),
  refundedAt: timestamp('refunded_at', tz), ...stamps(),
})
export const internalEvents = app.table('internal_events', {
  id: id(), tenantId: tenantId(), title: text('title').notNull(), startsAt: timestamp('starts_at', tz).notNull(), endsAt: timestamp('ends_at', tz).notNull(),
  kind: text('kind').notNull(), location: text('location'), ...stamps(),
})
export const attendance = app.table('attendance', {
  id: id(), tenantId: tenantId(), personId: integer('person_id').notNull(), internalEventId: integer('internal_event_id'), status: text('status').notNull(),
  checkedInAt: timestamp('checked_in_at', tz), ...stamps(),
})
export const casePathways = app.table('case_pathways', { id: id(), tenantId: tenantId(), name: text('name').notNull() })
export const cases = app.table('cases', {
  id: id(), tenantId: tenantId(), personId: integer('person_id').notNull(), pathwayId: integer('pathway_id').notNull(), concern: text('concern').notNull(),
  status: text('status').notNull(), startDate: date('start_date').notNull(), endDate: date('end_date'), ...stamps(),
})

// Partners and directory organisations: the columns served, and no notes.
export const partners = app.table('partners', {
  id: id(), tenantId: tenantId(), name: text('name').notNull(), contactName: text('contact_name'), email: text('email'), phone: text('phone'), website: text('website'),
  address: text('address'), directoryOrganisationPayloadId: integer('directory_organisation_payload_id'), emailSource: text('email_source'),
  incorporated: boolean('incorporated').notNull(), archivedAt: timestamp('archived_at', tz), ...stamps(),
})
export const directoryOrganisations = app.table('directory_organisations', {
  id: id(), tenantId: tenantId(), name: text('name').notNull(), website: text('website'), description: text('description'), locality: text('locality').notNull(),
  showOnWebsite: boolean('show_on_website').notNull(), listInDirectory: boolean('list_in_directory').notNull(), relationships: text('crm_relationships').array().notNull(), ...stamps(),
})
