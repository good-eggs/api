import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

/** How much a set of changes raises the version. */
export type Bump = 'major' | 'minor' | 'patch'

const HEADER = /^(?<type>[a-z]+)(?:\([^)]*\))?(?<breaking>!)?:\s/

/**
 * What one squashed commit asks of the version, read from its message as a conventional commit: a `!` after the type
 * or a `BREAKING CHANGE:` line is a breaking change, `feat` adds something, `fix` and `perf` mend something. Every
 * other type (`docs`, `ci`, `chore`, `test`, `refactor`, `build`, `style`) changes nothing a user of the package
 * installs, so it releases nothing.
 */
export function bumpOf(message: string): Bump | null {
  const header = HEADER.exec(message.split('\n', 1)[0] ?? '')
  if (!header?.groups) return null
  if (header.groups.breaking || /^BREAKING[ -]CHANGE:/m.test(message)) return 'major'
  if (header.groups.type === 'feat') return 'minor'
  if (header.groups.type === 'fix' || header.groups.type === 'perf') return 'patch'
  return null
}

/**
 * The version that follows `last` given the commits made since it, or `null` when none of them calls for a release.
 * The largest change wins. Before 1.0.0 a breaking change raises the minor number and never reaches 1.0.0 by
 * itself: leaving 0.x is a decision somebody makes, by tagging it.
 */
export function nextVersion(last: string, messages: readonly string[]): string | null {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(last)
  if (!parts) throw new Error(`"${last}" is not a version like 1.2.3`)
  const [major, minor, patch] = [Number(parts[1]), Number(parts[2]), Number(parts[3])]
  const bumps = new Set(messages.map(bumpOf))
  if (bumps.has('major')) return major === 0 ? `0.${minor + 1}.0` : `${major + 1}.0.0`
  if (bumps.has('minor')) return `${major}.${minor + 1}.0`
  if (bumps.has('patch')) return `${major}.${minor}.${patch + 1}`
  return null
}

/**
 * Run as a script from a full checkout: prints the next version, or nothing when there is nothing to release. The
 * last version is the newest `v1.2.3` tag that this commit descends from.
 */
function main(): void {
  const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' })
  const last = git('describe', '--tags', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*').trim()
  const messages = git('log', '-z', '--format=%B', `${last}..HEAD`).split('\0').filter((m) => m.trim() !== '')
  const next = nextVersion(last, messages)
  if (next) console.log(next)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
