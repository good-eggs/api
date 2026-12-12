import { defineConfig } from 'vitest/config'

// Against a real Postgres with the platform's schema: this repository's own test database (`pnpm db:up`, compose.yml),
// or any other with API_TEST_DATABASE_URL. Never a shared database: the tests insert two made-up charities.
export default defineConfig({
  test: {
    environment: 'node', include: ['tests/**/*.int.test.ts'], fileParallelism: false, testTimeout: 30_000,
    env: { DATABASE_URL: process.env.API_TEST_DATABASE_URL ?? 'postgres://spin_app:spin_app@127.0.0.1:5434/good_eggs_api_test' },
  },
})
