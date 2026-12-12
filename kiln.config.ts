import { client, defineConfig, types } from '@dan-farr/kiln'

/**
 * What `pnpm types:pull` generates into `src/generated` from the live API's description: the types, and one function
 * for each operation. `src/index.ts` wraps those functions for one token.
 */
export default defineConfig({
  input: 'https://api.goodeggs.net/v1/openapi.json',
  output: './src/generated',
  importExtension: '.js',
  plugins: [types(), client()],
})
