// Gap-free clip switching: the old frame stays on screen until the new clip has painted.
import type { ClipEntry, ClipId, FighterLibrary } from '../../shared/contracts'
import type { Mark } from '../engine/fight'
import { createMarkTracker } from './marks'

const SLOTS = 5
const WHAT_IF_WAIT_MS = 3000
/** A what-if clip plays from just past the model's first two frames to its own end. */
const WHAT_IF: Omit<ClipEntry, 'file'> = { startAt: 0.083, endAt: Number.POSITIVE_INFINITY }

interface Slot {
  video: HTMLVideoElement
  clip: ClipId | null
  ready: Promise<void>
}

export class ClipStage {
  private readonly slots: Slot[]
  private readonly urls = new Map<ClipId, string>()
  private library: FighterLibrary | null = null
  private active: Slot | null = null
  private leaving: Slot | null = null // still visible under a fade
  private pending: Slot | null = null // cut to, not yet on screen
  private wanted: ClipId[] = [] // prepared and not yet cut to
  private cutNumber = 0
  private paused = false
  private layer = 1
  private marked: (mark: Mark) => void = () => {}

  constructor(host: HTMLElement) {
    this.slots = Array.from({ length: SLOTS }, () => {
      const video = document.createElement('video')
      video.muted = true
      video.playsInline = true
      video.preload = 'auto'
      video.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0'
      host.append(video)
      return { video, clip: null, ready: Promise.resolve() }
    })
  }

  /** Fetches every clip up front, so play never touches the network. */
  async load(library: FighterLibrary, baseUrl: string, onProgress: (done: number, total: number) => void) {
    const clips = Object.entries(library.clips) as [ClipId, ClipEntry][]
    let done = 0
    onProgress(0, clips.length)
    await Promise.all(
      clips.map(async ([id, entry]) => {
        const res = await fetch(`${baseUrl}/${entry.file}`)
        if (!res.ok) throw new Error(`clip ${id} returned ${res.status}`)
        this.setUrl(id, await res.blob())
        onProgress(++done, clips.length)
      }),
    )
    this.library = library
    this.prepare(['guard'])
  }

  addClip(id: ClipId, video: Blob) {
    this.setUrl(id, video)
  }

  prepare(ids: ClipId[]) {
    this.wanted = ids
    for (const id of ids) if (!this.slotWith(id)) this.assign(id)
  }

  cut(id: ClipId, o: { rate: number; fadeMs: number }) {
    const slot = this.slotWith(id) ?? this.assign(id)
    if (!slot) return
    this.wanted = this.wanted.filter((w) => w !== id)
    const number = ++this.cutNumber
    this.pending = slot
    void this.show(slot, id, o, number, performance.now())
    if (id.startsWith('whatif:')) this.giveUpLater(slot, number)
  }

  /** A simulated clip that never gets on screen ends at once, so the round goes on. */
  private giveUpLater(slot: Slot, number: number) {
    setTimeout(() => {
      if (number !== this.cutNumber || this.active === slot) return
      if (this.paused) return this.giveUpLater(slot, number)
      this.marked('end')
    }, WHAT_IF_WAIT_MS)
  }

  onMark(callback: (mark: Mark) => void) {
    this.marked = callback
  }

  pause() {
    this.paused = true
    for (const slot of this.slots) slot.video.pause()
  }

  resume() {
    if (!this.paused) return // a clip that has finished must not start over
    this.paused = false
    for (const slot of [this.active, this.pending]) void slot?.video.play().catch(() => {})
  }

  destroy() {
    this.cutNumber++
    for (const slot of this.slots) {
      slot.video.pause()
      slot.video.remove()
    }
    for (const url of this.urls.values()) URL.revokeObjectURL(url)
    this.urls.clear()
  }

  private setUrl(id: ClipId, video: Blob) {
    const old = this.urls.get(id)
    if (old) URL.revokeObjectURL(old)
    this.urls.set(id, URL.createObjectURL(video))
    const slot = this.slotWith(id)
    if (slot && slot !== this.active) slot.clip = null
  }

  private entry(id: ClipId): Omit<ClipEntry, 'file'> {
    return id.startsWith('whatif:')
      ? WHAT_IF
      : (this.library?.clips[id as keyof FighterLibrary['clips']] ?? WHAT_IF)
  }

  private slotWith(id: ClipId) {
    return this.slots.find((s) => s.clip === id)
  }

  /** Loads a clip into a hidden element. `guard` is never pushed out. */
  private assign(id: ClipId): Slot | undefined {
    const url = this.urls.get(id)
    if (!url) return undefined
    const free = this.slots.filter(
      (s) => s !== this.active && s !== this.leaving && s !== this.pending && s.clip !== 'guard',
    )
    const slot =
      free.find((s) => s.clip === null) ?? free.find((s) => !this.wanted.includes(s.clip as ClipId))
    if (!slot) return undefined
    slot.clip = id
    slot.video.style.opacity = '0'
    slot.video.src = url
    slot.ready = seek(slot.video, this.entry(id).startAt)
    return slot
  }

  private async show(
    slot: Slot,
    id: ClipId,
    o: { rate: number; fadeMs: number },
    number: number,
    asked: number,
  ) {
    await slot.ready
    const { startAt } = this.entry(id)
    if (Math.abs(slot.video.currentTime - startAt) > 0.01) {
      slot.ready = seek(slot.video, startAt)
      await slot.ready
    }
    if (number !== this.cutNumber) return // a newer cut has taken over

    const video = slot.video
    const timing = id.startsWith('tell-') ? this.library?.attacks[id.slice(5) as 'jab'] : undefined
    video.loop = id === 'guard'
    video.playbackRate = timing ? 1 : o.rate

    // Painted first, then shown: there is never a blank frame.
    const painted = new Promise<void>((done) => video.requestVideoFrameCallback(() => done()))
    if (!this.paused) await video.play().catch(() => {})
    if (!this.paused) await painted
    if (number !== this.cutNumber) return

    this.reveal(slot, o.fadeMs)
    // How long the old picture stayed up; the end-to-end test holds this under 100 ms.
    performance.measure(`cut:${id}`, { start: asked })
    this.watch(slot, id, o.rate, number)
  }

  private reveal(slot: Slot, fadeMs: number) {
    const old = this.active
    this.active = slot
    this.pending = null
    slot.video.style.zIndex = String(++this.layer)
    slot.video.style.transition = `opacity ${fadeMs}ms linear`
    slot.video.style.opacity = '1'
    if (!old || old === slot) return
    old.video.pause()
    this.leaving = old
    setTimeout(() => {
      if (old !== this.active) {
        old.video.style.transition = 'none'
        old.video.style.opacity = '0'
      }
      if (this.leaving === old) this.leaving = null
    }, fadeMs + 20)
  }

  private watch(slot: Slot, id: ClipId, rate: number, number: number) {
    if (id === 'guard') return // loops until cut away
    const video = slot.video
    const { endAt } = this.entry(id)
    const attack = id.startsWith('tell-') ? (id.slice(5) as 'jab') : null
    const dodge = id.startsWith('dodge-') ? (id.slice(6) as 'jab') : null
    const marks: [Mark, number][] = [['end', endAt]]
    const tell = attack ? this.library?.attacks[attack] : undefined
    if (tell) marks.push(['tell', tell.tellAt], ['decide', tell.decideAt])
    const counter = dodge ? this.library?.attacks[dodge] : undefined
    if (counter) marks.push(['counterAt', counter.counterAt])
    const track = createMarkTracker(marks)

    const at = (mediaTime: number) => {
      if (number !== this.cutNumber) return
      if (tell && mediaTime >= tell.tellAt) video.playbackRate = tell.tellRate * rate
      for (const mark of track(mediaTime)) {
        // A mark's effects may cut away; the rest of this cut's marks then no longer apply.
        if (number === this.cutNumber) this.marked(mark)
      }
    }
    const frame = (_: number, metadata: VideoFrameCallbackMetadata) => {
      at(metadata.mediaTime)
      if (number === this.cutNumber) video.requestVideoFrameCallback(frame)
    }
    video.requestVideoFrameCallback(frame)
    video.onended = () => at(Number.POSITIVE_INFINITY)
  }
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((done) => {
    const go = () => {
      video.addEventListener('seeked', () => done(), { once: true })
      video.currentTime = time
    }
    if (video.readyState >= HTMLMediaElement.HAVE_METADATA) go()
    else video.addEventListener('loadedmetadata', go, { once: true })
  })
}
