import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'

const port = Number(process.env.PORT ?? 8787)

const app = new Hono()
app.get('/api/health', (c) => c.json({ ok: true }))
app.use('*', serveStatic({ root: './dist' }))

// Loopback only: the app holds API keys and has no accounts.
serve({ fetch: app.fetch, hostname: '127.0.0.1', port }, () => {
  console.log(`Cornerman on http://127.0.0.1:${port}`)
})
