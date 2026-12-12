# Contributing

Thank you for helping. This is a small service with one job, so the rules are short.

## Setting up

```bash
pnpm install
```

```bash
pnpm db:up
```

```bash
pnpm test && pnpm test:int
```

`pnpm db:up` needs Docker. It starts Postgres with the tables this service reads and no data.

## How a change gets in

- Work on a branch and open a pull request to `main`. Nobody pushes to `main` directly.
- Every pull request runs `checks` (types, unit tests, build, the container image) and `integration` (the service on
  Postgres). Both must pass, and a maintainer reviews it (`.github/CODEOWNERS`).
- A merge to `main` deploys to production once the same two jobs pass again. There is no other way to deploy, and no
  secret in this repository: the deploy job proves who it is to Google Cloud with GitHub's own identity token, which
  Google accepts only from `main` of this repository.
- This service only reads the database, and leaves out notes, summaries, files and special category data on purpose (see "What keeps
  it safe"). A change that adds a field or an endpoint says in the pull request why it is safe to serve.
- Label the pull request `enhancement`, `bug`, `breaking` or `dependencies`: release notes are grouped by them.
- Title the pull request as a [conventional commit](https://www.conventionalcommits.org): `feat: add volunteers`,
  `fix(tokens): refuse an expired token`, `docs: …`, `chore: …`. It is squashed into one commit on `main` under
  that title, and a check refuses any other shape. Commits inside the pull request can be named anything.
- Outside the organisation you work from a fork, and a maintainer approves the first run of the checks.

## What will be turned down

- Anything that writes to the database. This service only reads it; a change is passed to the platform's own app
  (`src/forward.ts`), and which changes exist is decided there.
- A field that is a note, a summary, a file, a date of birth, gender, ethnicity or a DBS detail.
- A change to `db/schema.sql` by hand: it is a snapshot a maintainer refreshes.
