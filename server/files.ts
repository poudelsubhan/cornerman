import { createHash, randomUUID } from 'node:crypto'
import { renameSync, writeFileSync } from 'node:fs'

/** A reader, or a restart, sees the old file or the new one, never half of one. */
export function writeAtomic(path: string, data: string | Uint8Array): void {
  const temp = `${path}.${randomUUID()}.tmp`
  writeFileSync(temp, data)
  renameSync(temp, path)
}

/** One hash of several parts. Lengths keep ('ab','c') and ('a','bc') apart. */
export function cacheKey(...parts: (string | Uint8Array)[]): string {
  const hash = createHash('sha256')
  for (const part of parts) hash.update(`${part.length}:`).update(part)
  return hash.digest('hex')
}
