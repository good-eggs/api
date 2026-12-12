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
