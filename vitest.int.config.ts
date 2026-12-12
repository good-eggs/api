import { defineConfig } from 'vitest/config'

// The whole service over real HTTP, against a stand-in for the platform's app (tests/front-door.int.test.ts).
export default defineConfig({ test: { environment: 'node', include: ['tests/**/*.int.test.ts'], fileParallelism: false, testTimeout: 30_000 } })
