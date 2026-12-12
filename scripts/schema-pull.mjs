// Refreshes db/schema.sql from a database the main repository has migrated (maintainers only: it needs that database).
// Default source: the main repository's local test database (its `pnpm test:int` creates it on port 5433).
//
// The snapshot holds only the tables this service reads (TABLES), as they are in the platform: their columns,
// constraints, indexes and row-level security. Left out: every other table, foreign keys that point at one, and
// triggers (their functions live in the platform). Nothing here is data.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

/** Every table src/db/schema.ts names. tests/api.int.test.ts selects from each, so a missing one fails there. */
const TABLES = [
  'tenants', 'tenant_domains', 'tenant_billing', 'tenant_settings', 'users', 'tenant_api_tokens', 'audit_log',
  'people', 'person_consents', 'volunteers', 'donations', 'internal_events', 'attendance', 'case_pathways', 'cases',
  'partners', 'directory_organisations',
]
const url = process.env.SCHEMA_SOURCE_URL ?? 'postgres://spin_app:spin_app@host.docker.internal:5433/good_eggs_test'
const dump = execFileSync('docker', ['run', '--rm', 'postgres:17', 'pg_dump', url, '--schema-only', '--no-owner', '--no-privileges', '--no-comments',
  ...TABLES.flatMap((t) => ['-t', `app.${t}`])], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const kept = new Set(TABLES)
const statements = dump.split(/;\n/).map((s) => s.replace(/^(\s*--.*\n|\s*\n|\\.*\n)+/g, '').trim()).filter(Boolean)
const out = statements.filter((s) => {
  if (/^\\/.test(s) || /^SET transaction_timeout/.test(s) || /^CREATE TRIGGER/.test(s)) return false
  const fk = /FOREIGN KEY[\s\S]*REFERENCES app\.([a-z_]+)/.exec(s)
  return !(fk && !kept.has(fk[1]))
})
const head = `-- The tables this service reads, as the platform's own repository migrates them. A snapshot for this repository's
-- tests only: this service never migrates anything. Do not edit by hand: a maintainer refreshes it with
-- \`pnpm schema:pull\` (README, "The database snapshot").
CREATE SCHEMA app;
`
writeFileSync(new URL('../db/schema.sql', import.meta.url), `${head}\n${out.join(';\n\n')};\n`)
console.log(`db/schema.sql: ${TABLES.length} tables, ${out.length} statements. Run pnpm db:reset, then pnpm test:int.`)
