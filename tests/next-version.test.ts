import { describe, expect, it } from 'vitest'
import { bumpOf, nextVersion } from '../scripts/next-version.ts'

describe('bumpOf', () => {
  it('reads the type of a conventional commit', () => {
    expect(bumpOf('feat: retry after a 429 (#14)')).toBe('minor')
    expect(bumpOf('fix(paging): keep the query on the next page')).toBe('patch')
    expect(bumpOf('perf: one request for a page')).toBe('patch')
  })

  it('releases nothing for a change no user installs', () => {
    for (const type of ['docs', 'ci', 'chore', 'test', 'refactor', 'build', 'style'])
      expect(bumpOf(`${type}: something`)).toBeNull()
    expect(bumpOf('Merge branch main')).toBeNull()
    expect(bumpOf('')).toBeNull()
  })

  it('takes a ! or a BREAKING CHANGE line as breaking, whatever the type', () => {
    expect(bumpOf('feat!: people.list returns a page')).toBe('major')
    expect(bumpOf('chore(deps)!: needs Node 22')).toBe('major')
    expect(bumpOf('fix: tidy\n\nBREAKING CHANGE: the error code moved')).toBe('major')
    expect(bumpOf('fix: mention BREAKING CHANGE: in passing')).toBe('patch')
  })
})

describe('nextVersion', () => {
  it('raises by the largest change since the last version', () => {
    expect(nextVersion('v1.2.3', ['fix: a'])).toBe('1.2.4')
    expect(nextVersion('v1.2.3', ['fix: a', 'feat: b', 'docs: c'])).toBe('1.3.0')
    expect(nextVersion('v1.2.3', ['fix: a', 'feat!: b'])).toBe('2.0.0')
  })

  it('releases nothing when nothing calls for it', () => {
    expect(nextVersion('v0.1.0', [])).toBeNull()
    expect(nextVersion('v0.1.0', ['ci: add the release', 'docs: a typo'])).toBeNull()
  })

  it('keeps a breaking change below 1.0.0 before 1.0.0', () => {
    expect(nextVersion('v0.1.0', ['feat!: b'])).toBe('0.2.0')
    expect(nextVersion('v0.1.4', ['feat: b'])).toBe('0.2.0')
    expect(nextVersion('v0.1.4', ['fix: b'])).toBe('0.1.5')
  })

  it('refuses a tag that is not a version', () => {
    expect(() => nextVersion('v2026.12', ['fix: a'])).toThrow()
  })
})
