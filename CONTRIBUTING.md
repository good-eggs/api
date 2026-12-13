# Contributing

Thank you for helping. This is a small package with one job, so the rules are short.

## Setting up

```bash
pnpm install
```

```bash
pnpm typecheck && pnpm test && pnpm build && pnpm test:pack
```

Nothing else is needed: no token, no network. The tests fake `fetch`.

## Good places to start

Clearer errors, retries after a 429, examples, better docs. The whole client is `src/index.ts`.

## How a change gets in

- Work on a branch and open a pull request to `main`. Nobody pushes to `main` directly.
- Every pull request runs `checks` (types, unit tests, build) and `integration` (the packed package installed into an
  empty project, compiled and run). Both must pass, with the title check below, and a maintainer reviews it
  (`.github/CODEOWNERS`).
- Title the pull request as a [conventional commit](https://www.conventionalcommits.org): `feat: retry after a 429`,
  `fix: keep the query on the next page`, `docs: …`, `chore: …`. It is squashed into one commit on `main` under that
  title, and a check refuses any other shape. Commits inside the pull request can be named anything.
- Label the pull request `enhancement`, `bug`, `breaking` or `dependencies`.
- Outside the organisation you work from a fork, and a maintainer approves the first run of the checks.
- Merging releases it. Nobody raises a version or publishes by hand: the title you gave the pull request decides.
  `feat` raises the minor version, `fix` and `perf` the patch, and a `!` after the type (`feat!: …`) or a
  `BREAKING CHANGE:` line in the description the major (the minor while the package is 0.x). Any other type
  releases nothing. The new version is on npm, with a GitHub release, a few minutes after the merge. There is no
  npm token in this repository: npm trusts that one workflow on `main`.
- Before a release is published the built client is run against the live API (`pnpm test:live`) with a real,
  read-only token, kept as the repository secret `GOOD_EGGS_API_TOKEN`. It belongs to a charity that exists only for
  this check and holds made-up records. A token lasts 90 days at most: when it lapses the release stops and says so,
  and a maintainer makes a new one in that charity's Manage, under API tokens, and saves it over the secret.
  Running the workflow by hand (Actions > Publish client > Run workflow) tries the new token without releasing.

## What will be turned down

- A change to anything in `src/generated` by hand: it is generated from the API's description (`pnpm types:pull`).
- A runtime dependency. The client uses `fetch` and nothing else.
- A new endpoint or field: the API lives in the Good Eggs platform. Ask for it in an issue here.
- `//` comments in the TypeScript: say why in TSDoc on the export.
