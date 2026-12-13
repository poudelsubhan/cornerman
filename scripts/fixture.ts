// npm run fixture — stand-in clips so nothing waits for the real ones.
import { mkdirSync, writeFileSync } from 'node:fs'
import { ffmpeg } from '../server/ffmpeg'
import { ATTACKS, FighterLibrary, LIBRARY_CLIP_IDS, type LibraryClipId } from '../shared/contracts'

const DIR = 'public/library-fixture'
const STANDS = 'testsrc2=size=1248x704:rate=24:duration=5'

const endAt = (id: LibraryClipId) => (/^(hit|dodge|counter)-/.test(id) ? 2.5 : 5)

mkdirSync(`${DIR}/frames`, { recursive: true })

await Promise.all(
  LIBRARY_CLIP_IDS.map((id, i) =>
    ffmpeg([
      '-f',
      'lavfi',
      '-i',
      STANDS,
      '-vf',
      `hue=h=${Math.round((i * 360) / LIBRARY_CLIP_IDS.length)}`,
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-crf',
      '34',
      '-g',
      '12',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      `${DIR}/${id}.mp4`,
    ]),
  ),
)
for (const attack of ATTACKS) {
  await ffmpeg([
    '-ss',
    '2.3',
    '-i',
    `${DIR}/tell-${attack}.mp4`,
    '-frames:v',
    '1',
    `${DIR}/frames/${attack}.png`,
  ])
}

const library = FighterLibrary.parse({
  name: 'Rex Malone',
  clips: Object.fromEntries(
    LIBRARY_CLIP_IDS.map((id) => [id, { file: `${id}.mp4`, startAt: 0.083, endAt: endAt(id) }]),
  ),
  attacks: Object.fromEntries(
    ATTACKS.map((a) => [
      a,
      { tellAt: 1.2, decideAt: 2.3, tellRate: 1, counterAt: 1.2, frame: `frames/${a}.png` },
    ]),
  ),
})
writeFileSync(`${DIR}/fighter.json`, JSON.stringify(library, null, 2))
console.log(`${DIR}: ${LIBRARY_CLIP_IDS.length} clips`)
