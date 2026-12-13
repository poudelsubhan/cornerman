// The fight video and sound. They outlive the screens, so everything a fight needs loads once.
import { ATTACKS, FighterLibrary } from '../shared/contracts'
import { ClipStage } from './stage/clipStage'
import { createSound } from './stage/sound'

export function createArena(base: string) {
  const host = document.createElement('div')
  host.className = 'host'
  const stage = new ClipStage(host)
  const sound = createSound()
  let loading: Promise<FighterLibrary> | null = null

  return {
    /** The stage's videos live in here; a screen shows them by putting it on the page. */
    host,
    stage,
    sound,
    load(onProgress: (done: number, total: number) => void): Promise<FighterLibrary> {
      loading ??= (async () => {
        const res = await fetch(`${base}/fighter.json`)
        const library = FighterLibrary.parse(await res.json())
        await stage.load(library, base, onProgress)
        // Held in memory too, so nothing is fetched during a bout.
        await sound.load()
        for (const attack of ATTACKS) {
          const timing = library.attacks[attack]
          const frame = await fetch(`${base}/${timing.frame}`)
          if (!frame.ok) throw new Error(`frame ${attack} returned ${frame.status}`)
          timing.frame = URL.createObjectURL(await frame.blob())
        }
        await Promise.all([600, 700].map((weight) => document.fonts.load(`${weight} 1em "Barlow Condensed"`)))
        return library
      })()
      return loading
    },
  }
}
export type Arena = ReturnType<typeof createArena>
