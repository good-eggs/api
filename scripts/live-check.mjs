/**
 * Calls the live API through the built client with a real token, before a release is published: who the token is, a
 * list, the next page, one record, and a call the token may not make. The token belongs to a charity that exists only
 * for this check and holds made-up records. It is read from GOOD_EGGS_API_TOKEN and never printed. Run after
 * `pnpm build`.
 */
import { createClient, GoodEggsApiError } from '../dist/index.js'

/** The only charity this check may run against: a token for any other is refused before a record is read. */
const TEST_CHARITY = 'API Test Charity'

const fail = (message) => {
  console.error(`Live check failed: ${message}`)
  process.exit(1)
}

const token = process.env.GOOD_EGGS_API_TOKEN
if (!token) fail('GOOD_EGGS_API_TOKEN is not set. It is a repository secret: Settings > Secrets and variables > Actions.')

const api = createClient({ token, baseUrl: process.env.GOOD_EGGS_API_URL || undefined })

try {
  const me = await api.whoami()
  if (me.charity !== TEST_CHARITY) fail(`the token belongs to another charity. This check runs against "${TEST_CHARITY}" only.`)
  if (!me.scopes.includes('people')) fail(`the token may not read people (it holds: ${me.scopes.join(', ')}).`)
  console.log(`whoami: ${me.charity}, ${me.version}, may read ${me.scopes.join(', ')}`)

  const first = await api.people.list({ limit: 1 })
  if (first.data.length !== 1 || first.next_after === null) fail('the first page of people should hold one record and point at a next page.')
  const second = await api.people.list({ limit: 1, after: first.next_after })
  if (second.data.length !== 1 || second.data[0].id === first.data[0].id) fail('the second page of people should hold a different record.')
  console.log('people: two pages, one record each')

  let seen = 0
  for await (const person of api.people.all({ limit: 2 })) {
    if (typeof person.id !== 'string') fail('a person came back without an id.')
    seen++
  }
  if (seen < 3) fail(`every page of people together should hold at least 3 records, and held ${seen}.`)
  console.log(`people: ${seen} records over every page`)

  const one = await api.people.get(first.data[0].id)
  if (one.id !== first.data[0].id) fail('one person, asked for by id, came back as someone else.')
  console.log('people: one record by id')

  const refused = await api.donations.list().then(() => null, (error) => error)
  if (!(refused instanceof GoodEggsApiError) || refused.status !== 403 || refused.code !== 'forbidden') fail('donations should be refused with 403 forbidden: the token may read people only.')
  console.log('donations: refused, as they should be')
} catch (error) {
  if (error instanceof GoodEggsApiError && error.status === 401) fail('the token was refused (401). It has expired or been revoked: make a new one in the test charity’s Manage, under API tokens, and save it as the GOOD_EGGS_API_TOKEN secret.')
  fail(error instanceof GoodEggsApiError ? `${error.status} ${error.code}: ${error.message}` : String(error))
}
console.log('Live check passed.')
