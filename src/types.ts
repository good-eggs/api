// The API's types, for code that calls it or tests against it. Generated, never written by hand: src/generated/api.d.ts
// comes from the OpenAPI file the platform's app serves (`pnpm types:pull`), so it says what the app says.
import type { components, paths } from './generated/api.js'

export type { components, paths }
type Schemas = components['schemas']
export type Person = Schemas['Person']
export type Donation = Schemas['Donation']
export type Partner = Schemas['Partner']
export type Organisation = Schemas['Organisation']
export type ApiErrorBody = Schemas['Error']
/** The JSON a GET of `path` answers with a 200. */
export type Ok<P extends keyof paths> = paths[P] extends { get: { responses: { 200: { content: { 'application/json': infer T } } } } } ? T : never
