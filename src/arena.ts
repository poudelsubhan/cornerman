// The fight video and sound. They outlive the screens, so the clips load once.
import { FighterLibrary } from '../shared/contracts'
import { ClipStage } from './stage/clipStage'
import { createSound } from './stage/sound'

export function createArena(base: string) {
  const host = document.createElement('div')
  host.className = 'host'
  const stage = new ClipStage(host)
  let loading: Promise<FighterLibrary> | null = null

  return {
    base,
    /** The stage's videos live in here; a screen shows them by putting it on the page. */
    host,
    stage,
    sound: createSound(),
    load(onProgress: (done: number, total: number) => void): Promise<FighterLibrary> {
      loading ??= (async () => {
        const res = await fetch(`${base}/fighter.json`)
        const library = FighterLibrary.parse(await res.json())
        await stage.load(library, base, onProgress)
        return library
      })()
      return loading
    },
  }
}
export type Arena = ReturnType<typeof createArena>
