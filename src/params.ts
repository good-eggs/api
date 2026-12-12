// The values every list takes (limit, after, updated_since) and the ids in its addresses, checked one way.
import { bad } from './errors.js'
import { API_PAGE_DEFAULT, API_PAGE_MAX } from './reference.js'

const MAX_ID = 2_147_483_647
/** A whole number from 1 to the largest id, or undefined when the text is anything else. */
export const positiveInt = (v: string | undefined): number | undefined => {
  if (!v || !/^\d{1,10}$/.test(v)) return undefined
  const n = Number(v)
  return n >= 1 && n <= MAX_ID ? n : undefined
}
/** An ISO 8601 date or date and time (`2026-12-01`, `2026-12-01T09:30:00Z`). */
const ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/

export type PageOpts = { limit: number; after?: number; updatedSince?: Date }

/** ?limit=&after=&updated_since= as a list reads them; anything not as described is a 400. */
export function pageParams(q: URLSearchParams): PageOpts {
  let limit = API_PAGE_DEFAULT
  if (q.has('limit')) {
    const n = positiveInt(q.get('limit')!)
    if (n === undefined || n > API_PAGE_MAX) throw bad(`limit must be a whole number from 1 to ${API_PAGE_MAX}.`)
    limit = n
  }
  let after: number | undefined
  if (q.has('after')) {
    after = positiveInt(q.get('after')!)
    if (after === undefined) throw bad('after must be the next_after of the page before.')
  }
  let updatedSince: Date | undefined
  if (q.has('updated_since')) {
    const text = q.get('updated_since')!
    updatedSince = ISO.test(text) ? new Date(text) : undefined
    if (!updatedSince || Number.isNaN(updatedSince.getTime())) throw bad('updated_since must be a date like 2026-12-01 or 2026-12-01T09:30:00Z.')
  }
  return { limit, after, updatedSince }
}

export type Page<T> = { data: T[]; next_after: number | null }
/** One page from `limit + 1` rows in id order: the rows to serve, and the id to pass back as `after` (null on the last page). */
export function pageOf<R extends { id: number }, T>(rows: R[], limit: number, shape: (r: R) => T): Page<T> {
  const page = rows.slice(0, limit)
  return { data: page.map(shape), next_after: rows.length > limit ? page[page.length - 1]!.id : null }
}
