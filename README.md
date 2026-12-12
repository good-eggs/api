# Good Eggs API

The charity API (`/api/v1`) as its own service: a read-only [Hono](https://hono.dev) app over the platform's Postgres.
A charity's admin makes a token in Manage, ticks what it may read, and another system (a newsletter tool, an accounts
package, a report) reads the charity's records from the charity's own address.

```bash
curl -H "Authorization: Bearer ge_api_…" https://api.goodeggs.net/v1/people
```

Two addresses answer the same:

| Address | Whose records |
|---|---|
| `https://api.goodeggs.net/v1/…` (the hostname in `API_HOST`) | The charity the token belongs to. |
| `https://your-charity.example/api/v1/…` | That hostname's charity; the token must be that charity's. |

## What lives where

| Here | In the main repo (`good-eggs/good-eggs`) |
|---|---|
| Serving `/api/v1`: the gates, the routes, the OpenAPI file | Making and revoking tokens (Manage > Admin > API tokens), and the email to admins |
| Checking a token, stamping its last use, the daily `api_token.use` audit row | The database: every table and migration, including `tenant_api_tokens.scopes` |
| | The try-it reference page in Manage, and the charity-facing guide |

This repo never migrates the database. `src/db/schema.ts` names only the tables and columns it reads;
`tests/api.int.test.ts` selects every one of them against `db/schema.sql`, a snapshot of the main repo's schema, so a
column the main repo renames fails here when the snapshot is refreshed.

Three files are copies of the main repo's and must stay in step with it: `src/scopes.ts` (the scope list),
`src/reference.ts` (the endpoint list) and the feature registry in `src/routes/features.ts`.

## Endpoints

All `GET`, all JSON, `Cache-Control: no-store`. Errors are `{ "error": { "code": "…", "message": "…" } }`.

| Request | Scope | Answer |
|---|---|---|
| `/api/v1` | any | The charity's name and the token's scopes: a connection test. |
| `/api/v1/features` | any | Manage's features and which are switched on. |
| `/api/v1/people`, `/people/{id}` | people | Contact details; one person also carries their consents. |
| `/api/v1/volunteers` | people | Volunteer records. |
| `/api/v1/donations`, `/donations/{id}` | fundraising | Donations, amounts in pence. |
| `/api/v1/events`, `/events/{id}`, `/events/{id}/attendance` | activities | Calendar events and who came. |
| `/api/v1/cases`, `/cases/{id}` | casework | Cases: whose, pathway, status, concern, dates. |
| `/api/v1/openapi.json` | no token | The OpenAPI 3.1 description, for Postman and code generators. |
| `/docs` | no token | The browsable reference: Scalar's middleware for Hono, drawn from the OpenAPI description. |

Lists take `limit` (1 to 200, default 50), `after` (the `next_after` of the page before) and `updated_since`.

## What keeps it safe

Every request passes these in order (`src/app.ts`):

1. **The hostname.** The API hostname, or an active charity's (never the apex): otherwise 404.
2. **GET only.** Anything else is 405.
3. **A limit per address:** 120 a minute per charity, before the token is looked at.
4. **The token,** looked up by its SHA-256 hash inside the charity's own row-level-security scope, so another
   charity's token is not found. On the API hostname the charity is first read from the token's hash (the one
   read here that looks across charities, and it returns only which charity holds that hash). It must be unrevoked and unexpired, and its maker still an active admin with 2FA.
5. **A limit per token:** 300 a minute.
6. **The billing hold:** nothing is served for a charity whose subscription is unpaid (403 `on_hold`).
7. **The scope** the route needs (403 `forbidden`), checked before the route reads anything.

The route then runs in one transaction with `app.tenant_id` set. The database role must be one that row-level
security applies to (the main app's `spin_app`): never a superuser or a `BYPASSRLS` role.

Left out of every answer: gender, ethnicity, dates of birth, notes of any kind, case summaries, files, DBS details,
Stripe ids and consent wording. Erased people, and their volunteer records, attendance and cases, are never served.

## Running it

```bash
cp .env.example .env
```

```bash
pnpm install
```

```bash
pnpm db:up
```

```bash
pnpm dev
```

It listens on `:8787`. `pnpm db:up` starts this repository's test database (Docker, port 5434): Postgres with the
tables this service reads and no data. In development an unlisted local hostname counts as `DEFAULT_TENANT`'s.

| Command | What it does |
|---|---|
| `pnpm test` | The gates and the pieces, with the database faked. |
| `pnpm test:int` | The whole service on the test database: two made-up charities, real row-level security. |
| `pnpm typecheck` | TypeScript. |
| `pnpm build` then `pnpm start` | The compiled server, as the container runs it. |
| `pnpm db:reset` | Recreates the test database, after `db/schema.sql` changes. |

### The database snapshot

`db/schema.sql` holds the tables this service reads, as the platform's own repository migrates them, with their
row-level security, so the tests need nothing else. Never edit it by hand. When the platform's migrations change, a
maintainer refreshes it from a migrated database with `pnpm schema:pull`, then `pnpm db:reset` and `pnpm test:int`.

## Contributing

- Work on a branch and open a pull request to `main`. Nobody pushes to `main` directly.
- Every pull request runs `checks` (types, unit tests, build, the container image) and `integration` (the service on
  Postgres). Both must pass, and a maintainer reviews it (`.github/CODEOWNERS`).
- A merge to `main` deploys to production once the same two jobs pass again. There is no other way to deploy, and no
  secret in this repository: the deploy job proves who it is to Google Cloud with GitHub's own identity token, which
  Google accepts only from `main` of this repository.
- This API is read only and leaves out notes, summaries, files and special category data on purpose (see "What keeps
  it safe"). A change that adds a field or an endpoint says in the pull request why it is safe to serve.

## Production

A Cloud Run service, `good-eggs-api` (europe-west2, project `good-eggs-storage`), next to the main app's `good-eggs`.
It has `DATABASE_URL` and `EDGE_PROXY_SECRET` from the same secrets as the main app, `APP_ENV=production` and
`API_HOST=api.goodeggs.net`. The main repo's edge Worker (`cloudflare/worker.js`) sends `api.goodeggs.net` to it.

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

The main app still serves `/api/v1` on each charity's own hostname from its own copy of the routes. Both read the same
tokens. A change to the database that this service reads must reach production (the main repo's deploy) before the
service that needs it.
