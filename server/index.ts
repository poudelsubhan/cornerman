import Anthropic from '@anthropic-ai/sdk'
import { serve } from '@hono/node-server'
import { createApp } from './app'
import { createReactor } from './reactor'

const port = Number(process.env.PORT ?? 8787)
const apiKey = process.env.REACTOR_API_KEY
const baseUrl = process.env.REACTOR_BASE_URL || 'https://api.reactor.inc'

const app = createApp({
  runsDir: process.env.RUNS_DIR ?? 'runs',
  libraryDir: process.env.LIBRARY_DIR ?? 'public/library',
  // Without a key the game still plays; only new simulations are refused.
  reactor: apiKey ? createReactor({ apiKey, baseUrl }) : null,
  claude: new Anthropic(),
  judge: process.env.JUDGE !== 'off',
  origins: [`http://127.0.0.1:${port}`, 'http://127.0.0.1:5173'],
})

// Loopback only: the app holds API keys and has no accounts.
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`Cornerman on http://127.0.0.1:${port}`)
})
