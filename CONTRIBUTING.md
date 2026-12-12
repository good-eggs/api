# Contributing

Thank you for helping. This is a small service with one job, so the rules are short.

## Setting up

```bash
pnpm install
```

```bash
pnpm test && pnpm test:int
```

Nothing else is needed: no database and no Docker. The tests stand in for the platform's app.

## How a change gets in

- Work on a branch and open a pull request to `main`. Nobody pushes to `main` directly.
- Every pull request runs `checks` (types, unit tests, build, the container image) and `integration` (the service over
  real HTTP, against a stand-in for the platform's app). Both must pass, with the title check below, and a maintainer reviews it (`.github/CODEOWNERS`).
- A merge to `main` deploys to production once the same two jobs pass again. There is no other way to deploy, and no
  secret in this repository: the deploy job proves who it is to Google Cloud with GitHub's own identity token, which
  Google accepts only from `main` of this repository.
- This service holds no data and no database access (see "What this service is, and is not" in the README). A
  change that passes more of a caller's request on, or more of the app's answer back, says in the pull request why
  that is safe.
- Label the pull request `enhancement`, `bug`, `breaking` or `dependencies`: release notes are grouped by them.
- Title the pull request as a [conventional commit](https://www.conventionalcommits.org): `feat: add volunteers`,
  `fix(tokens): refuse an expired token`, `docs: …`, `chore: …`. It is squashed into one commit on `main` under
  that title, and a check refuses any other shape. Commits inside the pull request can be named anything.
- Outside the organisation you work from a fork, and a maintainer approves the first run of the checks.

## A good place to start

The client package in `client/` is where most help is useful: clearer errors, retries, examples, better docs. It has
no dependencies and is tested with a faked `fetch` (`tests/client.test.ts`).

## What will be turned down

- Anything that gives this service a database, a copy of a table's shape, or a rule about a charity's records.
  Those live in the platform's app. A new endpoint or field is asked for in an issue here and built there.
- Passing a caller's cookies or arbitrary headers on to the app, or the app's back to the caller.
- Sending a request anywhere but `APP_ORIGIN`.
- A change to `client/src/generated/api.ts` by hand: it is generated (`pnpm types:pull`).
