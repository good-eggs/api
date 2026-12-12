/**
 * Packs the package as npm would publish it, installs that tarball into an empty project, and compiles and runs an
 * import of it there: what someone gets from `npm install`, not what the source tree looks like. Run after
 * `pnpm build`.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dir = mkdtempSync(join(tmpdir(), 'good-eggs-api-pack-'))
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' })
try {
  run('npm', ['pack', '--pack-destination', dir], root)
  const tarball = readdirSync(dir).find((f) => f.endsWith('.tgz'))
  if (!tarball) throw new Error('npm pack made no tarball')
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }))
  run('npm', ['install', '--silent', '--no-audit', '--no-fund', `./${tarball}`], dir)
  writeFileSync(join(dir, 'use.ts'), `import { createClient, GoodEggsApiError, type NewPartner, type Partner } from '@good-eggs/api'
const api = createClient({ token: 'ge_api_x', fetch: (async () => new Response(JSON.stringify({ data: [], next_after: null }))) as typeof fetch })
const page = await api.partners.list({ limit: 5 })
const names: string[] = page.data.map((p: Partner) => p.name)
const draft: NewPartner = { name: 'x' }
console.log(JSON.stringify([names.length, draft.name, typeof GoodEggsApiError]))
`)
  const tsc = join(root, 'node_modules', '.bin', 'tsc')
  run(tsc, ['--strict', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', '--target', 'ES2022', '--lib', 'ES2022,DOM', '--skipLibCheck', 'false', 'use.ts'], dir)
  const out = run('node', ['use.js'], dir).trim()
  if (out !== '[0,"x","function"]') throw new Error(`the installed package answered ${out}`)
  console.log(`ok: ${tarball} installs, typechecks and runs`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
