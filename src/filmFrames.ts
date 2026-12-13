// Turns a stretch of the player's video into the still frames a review and a simulation need.
// The video itself never leaves the computer.
import { REVIEW_FPS, REVIEW_MAX_SECONDS } from '../shared/config'
import type { ReviewRequest } from '../shared/contracts'

export const CELL = { width: 624, height: 352 }
const COLUMNS = 2
const ROWS = 3
const PER_SHEET = COLUMNS * ROWS
export const FRAME = { width: 1248, height: 704 }

/** A place in the picture, as fractions of its width and height. */
export interface Point {
  x: number
  y: number
}

/** Where the player marked the boxer, and on the frame at which second. */
export interface Marked extends Point {
  at: number
}

export function frameTimes(start: number, end: number): number[] {
  const seconds = Math.min(end - start, REVIEW_MAX_SECONDS)
  const count = Math.max(1, Math.floor(seconds * REVIEW_FPS + 1e-6))
  return Array.from({ length: count }, (_, i) => start + i / REVIEW_FPS)
}

export const sheetCount = (frames: number) => Math.ceil(frames / PER_SHEET)

/** Where a source fits whole inside a box, centred. */
export function letterbox(width: number, height: number, boxWidth: number, boxHeight: number) {
  const scale = Math.min(boxWidth / width, boxHeight / height)
  const fitted = { width: width * scale, height: height * scale }
  return { x: (boxWidth - fitted.width) / 2, y: (boxHeight - fitted.height) / 2, ...fitted }
}

/** The 1248x704-shaped part of the source around the boxer, kept inside the picture. */
export function cropAround(width: number, height: number, ring: Point) {
  const aspect = FRAME.width / FRAME.height
  const crop =
    width / height > aspect ? { width: height * aspect, height } : { width, height: width / aspect }
  const inside = (centre: number, size: number, total: number) =>
    Math.min(Math.max(centre - size / 2, 0), total - size)
  return {
    x: inside(ring.x * width, crop.width, width),
    y: inside(ring.y * height, crop.height, height),
    ...crop,
  }
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  const context = element.getContext('2d')
  if (!context) throw new Error('no 2d canvas')
  context.fillStyle = '#000'
  context.fillRect(0, 0, width, height)
  return { element, context }
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((done, failed) => {
    video.addEventListener('seeked', () => done(), { once: true })
    video.addEventListener('error', () => failed(new Error('video error')), { once: true })
    video.currentTime = time
  })
}

const turns = new WeakMap<HTMLVideoElement, Promise<unknown>>()

/** Reads one frame at a time: a second seek would move the picture under the first. */
function readAt<T>(video: HTMLVideoElement, time: number, read: () => T): Promise<T> {
  const turn = (turns.get(video) ?? Promise.resolve())
    .catch(() => {}) // the caller before has its own failure
    .then(() => seek(video, time))
    .then(read)
  turns.set(video, turn)
  return turn
}

const jpeg = (element: HTMLCanvasElement) => element.toDataURL('image/jpeg', 0.8).split(',')[1] ?? ''

/** The reference frame with the boxer ringed, then numbered frame grids. */
export async function reviewRequest(
  video: HTMLVideoElement,
  times: number[],
  ring: Marked,
  signal: AbortSignal,
): Promise<ReviewRequest> {
  const { videoWidth: width, videoHeight: height } = video
  const reference = canvas(FRAME.width, Math.round((FRAME.width * height) / width))
  await readAt(video, ring.at, () =>
    reference.context.drawImage(video, 0, 0, reference.element.width, reference.element.height),
  )
  for (const [colour, line] of [
    ['#000', 14],
    ['#fff', 6],
  ] as const) {
    reference.context.beginPath()
    reference.context.arc(
      ring.x * reference.element.width,
      ring.y * reference.element.height,
      70,
      0,
      2 * Math.PI,
    )
    reference.context.strokeStyle = colour
    reference.context.lineWidth = line
    reference.context.stroke()
  }

  const sheets: string[] = []
  let sheet = canvas(CELL.width * COLUMNS, CELL.height * ROWS)
  const box = letterbox(width, height, CELL.width, CELL.height)
  for (const [index, time] of times.entries()) {
    signal.throwIfAborted()
    const place = index % PER_SHEET
    const x = (place % COLUMNS) * CELL.width
    const y = Math.floor(place / COLUMNS) * CELL.height
    await readAt(video, time, () =>
      sheet.context.drawImage(video, x + box.x, y + box.y, box.width, box.height),
    )
    sheet.context.font = 'bold 28px monospace'
    sheet.context.fillStyle = '#000'
    sheet.context.fillRect(x, y, 56, 36)
    sheet.context.fillStyle = '#fff'
    sheet.context.fillText(String(index), x + 8, y + 28)
    if (place === PER_SHEET - 1 || index === times.length - 1) {
      sheets.push(jpeg(sheet.element))
      sheet = canvas(CELL.width * COLUMNS, CELL.height * ROWS)
    }
  }
  return { reference: jpeg(reference.element), sheets, frameCount: times.length }
}

/** A small picture of one moment, for its card. */
export async function thumbnail(video: HTMLVideoElement, time: number): Promise<string> {
  const { element, context } = canvas(224, Math.round((224 * video.videoHeight) / video.videoWidth))
  await readAt(video, time, () => context.drawImage(video, 0, 0, element.width, element.height))
  return element.toDataURL('image/jpeg', 0.7)
}

const SHOT = { width: 64, height: 36 }
/** A shift in the picture's colours larger than this, between frames 1/8 s apart, is a camera cut. */
const CUT = 0.14

/** The share of the picture in each colour, at 4 levels a channel. A moving camera or boxer barely changes it. */
function colours(pixels: Uint8ClampedArray): number[] {
  const bins = new Array<number>(64).fill(0)
  for (let i = 0; i < pixels.length; i += 4) {
    const [r = 0, g = 0, b = 0] = [pixels[i], pixels[i + 1], pixels[i + 2]]
    const bin = (r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)
    bins[bin] = (bins[bin] ?? 0) + 4 / pixels.length
  }
  return bins
}

const change = (a: number[], b: number[]) =>
  a.reduce((sum, share, i) => sum + Math.abs(share - (b[i] ?? 0)), 0) / 2

/**
 * The part of `from`..`to` that is in the same camera shot as the second `at`.
 * Each end is a time at which that shot was seen, so playing between them shows no cut.
 */
export async function sameShot(video: HTMLVideoElement, at: number, from: number, to: number) {
  const { context } = canvas(SHOT.width, SHOT.height)
  const read = (time: number) =>
    readAt(video, time, () => {
      context.drawImage(video, 0, 0, SHOT.width, SHOT.height)
      return colours(context.getImageData(0, 0, SHOT.width, SHOT.height).data)
    })
  let start = from
  let last = from
  let before = await read(from)
  for (let i = 1; from + i / REVIEW_FPS <= to + 1e-6; i++) {
    const time = from + i / REVIEW_FPS
    const picture = await read(time)
    if (change(before, picture) > CUT) {
      if (time > at + 1e-6) return { start, end: last }
      start = time
    }
    before = picture
    last = time
  }
  return { start, end: last }
}

/** The frame a simulation starts from. */
export async function startFrame(video: HTMLVideoElement, time: number, ring: Point): Promise<Blob> {
  const crop = cropAround(video.videoWidth, video.videoHeight, ring)
  const { element, context } = canvas(FRAME.width, FRAME.height)
  await readAt(video, time, () =>
    context.drawImage(video, crop.x, crop.y, crop.width, crop.height, 0, 0, FRAME.width, FRAME.height),
  )
  return new Promise((done, failed) =>
    element.toBlob((blob) => (blob ? done(blob) : failed(new Error('no frame'))), 'image/png'),
  )
}
