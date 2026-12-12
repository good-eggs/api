/** A refusal a route answers with: `code` is for programs, `message` for the person reading the log. */
export class ApiError extends Error {
  override name = 'ApiError'
  constructor(readonly status: 400 | 401 | 403 | 404 | 405 | 429 | 500 | 503, readonly code: string, message: string, readonly headers: Record<string, string> = {}) { super(message) }
}
export const bad = (message: string) => new ApiError(400, 'bad_request', message)
export const notFound = (what: string) => new ApiError(404, 'not_found', `No ${what} with that id.`)
