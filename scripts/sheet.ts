// npm run sheet -- <mp4> [fps=8]
// Frame n (from 0, left to right, top to bottom) is at n / fps seconds.
import { fileURLToPath } from 'node:url'
import { ffmpeg, mediaDuration } from '../server/ffmpeg'

const COLUMNS = 8

export async function makeSheet(input: string, fps = 8): Promise<string> {
  const output = `${input.replace(/\.mp4$/, '')}.sheet-${fps}fps.png`
  const rows = Math.ceil(Math.ceil((await mediaDuration(input)) * fps) / COLUMNS)
  await ffmpeg([
    '-i',
    input,
    '-vf',
    `fps=${fps},scale=312:-1,tile=${COLUMNS}x${rows}`,
    '-frames:v',
    '1',
    output,
  ])
  return output
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [input, fps] = process.argv.slice(2)
  if (!input) throw new Error('usage: npm run sheet -- <mp4> [fps=8]')
  console.log(await makeSheet(input, fps ? Number(fps) : 8))
}
