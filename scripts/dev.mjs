// Runs the API server and Vite together; when either stops, both stop.
import { spawn } from 'node:child_process'

const children = [
  spawn('tsx', ['watch', '--env-file=.env', 'server/index.ts'], { stdio: 'inherit' }),
  spawn('vite', [], { stdio: 'inherit' }),
]

let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  process.exitCode = code
  for (const child of children) child.kill('SIGTERM')
}

for (const child of children) child.on('exit', (code) => stop(code ?? 1))
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
