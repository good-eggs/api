# Good Eggs API

The front door of the Good Eggs charity API: a small [Hono](https://hono.dev) service on `api.goodeggs.net`. A
charity's admin makes a token in Manage, ticks what it may do, and another system (a newsletter tool, an accounts
package, a report) reads and updates the charity's records.

```bash
curl -H "Authorization: Bearer ge_api_…" https://api.goodeggs.net/v1/people
```

The reference, with every endpoint and field, is at <https://api.goodeggs.net/docs>.

## What this service is, and is not

It is an external API in front of the platform. It has **no database access**, no table definitions and no rules
about a charity's records. Every request is answered by the platform's own app (a private repository); this service
passes the request on and gives the answer back as it came.

| Here | In the platform's app |
|---|---|
| The API hostname and its `/v1` address | Tokens: making, checking, revoking, what each may do |
| A rate limit by caller's address, before the app sees a request | Which charity a token belongs to, and that charity's records |
| Refusing methods the API never takes, and oversized bodies | What an answer leaves out (notes, special category data) |
| The browsable reference at `/docs` | The rules for a change, the audit trail, the OpenAPI file |
| A typed client for the API, published to npm (`client/`) | The database: every table and migration |

So a mistake here cannot leak a record: this service never holds one it was not handed by the app for that caller.

## How a request travels

1. A caller asks `https://api.goodeggs.net/v1/partners` with its token.
2. This service checks the method, counts the caller's address against its limit, and caps the body's size (`src/app.ts`).
3. It asks the app's `/api/v1/partners` at `APP_ORIGIN`, naming the hostname the caller used, the token untouched,
   and the caller's address (`src/upstream.ts`). Nothing else of the caller's request is passed on: no cookies, no
   other headers.
4. The app finds the token's charity, checks the token and its scopes, and answers.
5. This service returns the app's status and JSON, and of its headers only `WWW-Authenticate`, `Retry-After` and `Allow`.

Requests go to `APP_ORIGIN` and nowhere else: never to a hostname taken from the request. If the app answers
anything but JSON (a page, a redirect, nothing), or not within 15 seconds, the caller gets 503 `unavailable`.

A charity's own hostname (`https://your-charity.example/api/v1/…`) is served by the app directly and never comes here.

## The client package

`client/` is a typed client for the API, published to npm as `@good-eggs/api`, for anyone writing code against it:

```ts
import { createClient } from '@good-eggs/api'

const api = createClient({ token: process.env.GOOD_EGGS_TOKEN! })
for await (const partner of api.partners.all()) console.log(partner.name)
```

Its types are generated, never written by hand: `client/src/generated/api.ts` comes from the OpenAPI file the app
serves, and `client/src/index.ts` names the useful parts (`Partner`, `Person`, `Ok<'/partners'>`, …). This
service's own tests use them too, so a fixture the API could not answer does not compile. After the API changes:

```bash
pnpm types:pull
```

Then raise the version in `client/package.json`. A maintainer publishes it from **Actions > Publish client**. See
[client/README.md](client/README.md) for how to use it.

## Running it

```bash
cp .env.example .env
```

```bash
pnpm install
```

```bash
pnpm dev
```

It listens on `:8787` and needs `APP_ORIGIN`: a running copy of the platform's app. Without one every request
answers 503, and the tests are the way to work: they stand in for the app.

| Command | What it does |
|---|---|
| `pnpm test` | The front door and the pass-through, with the app faked. |
| `pnpm test:int` | The whole service over real HTTP, against a stand-in for the app. No database, no Docker. |
| `pnpm typecheck` | TypeScript. |
| `pnpm build` then `pnpm start` | The compiled server, as the container runs it. |
| `pnpm types:pull` | Regenerates the API's types from the live OpenAPI file. |
| `pnpm client:build` | Builds the client package into `client/dist`. |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md): pull requests to `main`, three checks, a maintainer's review. Security problems go
through [SECURITY.md](SECURITY.md), never a public issue.

## Releases

Merging to `main` deploys. A release names what is live: a maintainer runs **Actions > Release > Run workflow**, which
tags `main`'s newest deployed commit `vYYYY.MM.N` (N counts that month's releases from 1) and publishes a GitHub release
listing the pull requests merged since the last one, grouped by their labels (`breaking`, `enhancement`, `bug`,
`dependencies`). `GET /health` names the commit that is running, so a release can be checked against production.

## Production

A Cloud Run service, `good-eggs-api` (europe-west2, project `good-eggs-storage`), next to the platform's app. It has
`APP_ENV=production`, `APP_ORIGIN` (the app's Cloud Run address, no path), and the same values the app has for
`EDGE_PROXY_SECRET` and the Upstash rate-limit store. It has no database address and no database secret. The
platform's edge Worker sends `api.goodeggs.net` to it, and the app knows that hostname from its own `API_HOST`.

A merge to `main` deploys it (`.github/workflows/ci.yml`): Cloud Build builds the image, Cloud Run rolls it out, and
the job checks the new revision answers. The job runs as `good-eggs-api-deploy`, an account that can build this image
and deploy this one service and nothing else; it holds no access to the main app's service or to any database secret.
By hand, as a project owner:

```bash
gcloud builds submit --project good-eggs-storage --region europe-west2 --config cloudbuild.yaml --substitutions SHORT_SHA=$(git rev-parse --short HEAD)
```

```bash
gcloud run deploy good-eggs-api --project good-eggs-storage --region europe-west2 --image europe-west2-docker.pkg.dev/good-eggs-storage/good-eggs/api:$(git rev-parse --short HEAD)
```

A change to the API itself (a new endpoint, a new field) is made in the platform's app and needs nothing here but
`pnpm types:pull`.

## Licence

[MIT](LICENSE).
