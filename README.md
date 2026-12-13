# @good-eggs/api

A typed client for the [Good Eggs](https://goodeggs.net) charity API. Read your charity's people, donations, events,
cases, partners and organisations from your own code, with every field typed.

```bash
npm install @good-eggs/api
```

## Before you start

You need a token. An admin of your charity makes one in Manage, under **API tokens**, and ticks what it may do.
Keep it on a server or in a script: never put it in a web page.

## Reading

```ts
import { createClient } from '@good-eggs/api'

const api = createClient({ token: process.env.GOOD_EGGS_TOKEN! })

const { charity, scopes } = await api.whoami()

const page = await api.people.list({ limit: 100 })
for (const person of page.data) console.log(person.full_name, person.email)
```

A list comes a page at a time. To walk all of it:

```ts
for await (const donation of api.donations.all({ updated_since: '2026-12-01' })) {
  console.log(donation.amount_pence)
}
```

## Ids

Every record's `id` is text like `0193b3a0-7c1e-7000-8000-000000000001`, never a number, and so are the ids that point
at other records (`person_id`, `organisation_id`). Pass them back exactly as they came. Lists come oldest first. To
keep a copy up to date, ask again with `updated_since`.

## Adding and editing

Partners and directory organisations can be added and edited, with a token given "Organisations: add and edit":

```ts
const partner = await api.partners.create({ name: 'Riverside Food Bank', email: 'hello@riverside.example' })
await api.partners.update(partner.id, { phone: '01632 960000' })
```

An edit changes only the fields you send. Nothing can be deleted through the API.

## When the API says no

Every refusal is thrown as a `GoodEggsApiError`:

```ts
import { GoodEggsApiError } from '@good-eggs/api'

try {
  await api.partners.create({ name: '', email: 'not-an-email' })
} catch (err) {
  if (err instanceof GoodEggsApiError) {
    console.log(err.status, err.code, err.message)
    console.log(err.fields)      // { name: '…', email: '…' } for a change the API refused
    console.log(err.retryAfter)  // seconds to wait, after a 429
  }
}
```

| Status | Code | What it means |
|---|---|---|
| 401 | `invalid_token` | The token is missing, wrong, expired or revoked. |
| 403 | `forbidden` | The token was not given that part. An admin can make one that was. |
| 400 | `bad_request` | A parameter or a field is wrong. `fields` says which. |
| 404 | `not_found` | No record with that id. |
| 429 | `rate_limited` | Too many requests. Wait `retryAfter` seconds. |

## What you can ask for

| | Methods | The token needs |
|---|---|---|
| `api.whoami()`, `api.features()` | | Any token |
| `api.people`, `api.volunteers` | `list`, `all`, `get` | People |
| `api.donations` | `list`, `all`, `get` | Fundraising |
| `api.events` | `list`, `all`, `get`, `attendance(id)` | Activities |
| `api.cases` | `list`, `all`, `get` | Casework |
| `api.partners`, `api.organisations` | `list`, `all`, `get`, `create`, `update` | Organisations |

The full reference, with every field, is at <https://api.goodeggs.net/docs>.

## The types

Every type here is generated from the API's own description, so it says what the API says. You can import them on
their own:

```ts
import type { Partner, Person, Donation, NewPartner } from '@good-eggs/api'
```

## Your charity's own address

The API also answers on your charity's own website address. To use it:

```ts
const api = createClient({ token, baseUrl: 'https://your-charity.example/api/v1' })
```

## Where the API itself lives

This repository is the client only. The API is part of the Good Eggs platform, which answers
`https://api.goodeggs.net/v1/…` itself: tokens, permissions, what an answer leaves out, and every record. So an idea
for a new endpoint or field is an [issue](https://github.com/good-eggs/api/issues) here, built there.

## Working on the client

```bash
pnpm install
```

```bash
pnpm typecheck && pnpm test && pnpm build && pnpm test:pack
```

| Command | What it does |
|---|---|
| `pnpm test` | Unit tests, with a faked `fetch`. No network, no token. |
| `pnpm build` | Compiles `src` into `dist`. |
| `pnpm test:pack` | Packs the package, installs the tarball into an empty project, and compiles and runs an import. |
| `pnpm types:pull` | Regenerates `src/generated` (the types, and one function for each operation) from the live API's description with [kiln](https://www.npmjs.com/package/@dan.farr/kiln), and prints what changed and what broke. Needs Node 22.18 or later. |

Nothing in `src/generated` is edited by hand. After the API changes, run `pnpm types:pull`, add any new method to
`src/index.ts`. Merging the pull request releases it: the version comes from the pull request's title (`feat`,
`fix`, `feat!`), not from `package.json`, whose `version` is only the last one set by hand.
See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT.
