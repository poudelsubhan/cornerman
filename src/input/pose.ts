// The webcam side: nothing here leaves the computer or is stored.
import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'
import type { Action } from '../../shared/contracts'
import { calibrate, createDetector, isGoodFrame, type Landmarks, POSE } from './poseMath'
import type { ActionSource } from './source'

export type PoseStatus = 'loading' | 'no_camera' | 'no_person' | 'ready'

export type PoseReading = ReturnType<typeof createDetector>['reading']

export interface PoseSource extends ActionSource {
  /** Resolves false if the player moved too much, or the camera stopped. */
  calibrate(): Promise<boolean>
}

async function loadLandmarker() {
  const files = await FilesetResolver.forVisionTasks('/mediapipe/wasm')
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/mediapipe/pose_landmarker_lite.task', delegate: 'GPU' },
    runningMode: 'VIDEO',
    numPoses: 1,
  })
}

export function createPose(
  video: HTMLVideoElement,
  onStatus: (status: PoseStatus) => void,
  onReading?: (reading: PoseReading) => void,
): PoseSource {
  let on: (action: Action) => void = () => {}
  let detect: ReturnType<typeof createDetector> | null = null
  let collecting: { frames: Landmarks[]; done: (ok: boolean) => void } | null = null
  let session: { stopped: boolean; stream?: MediaStream; landmarker?: PoseLandmarker } | null = null
  let status: PoseStatus | null = null

  function report(next: PoseStatus) {
    if (next !== status) onStatus(next)
    status = next
  }

  function frame(points: Landmarks | undefined, timeMs: number) {
    const seen = !!points && isGoodFrame(points)
    report(seen ? 'ready' : 'no_person')
    if (!points || !seen) return
    if (collecting) {
      collecting.frames.push(points)
      if (collecting.frames.length < POSE.calibrationFrames) return
      const calibration = calibrate(collecting.frames)
      if (calibration) detect = createDetector(calibration)
      collecting.done(calibration !== null)
      collecting = null
      return
    }
    const action = detect?.(points, timeMs)
    if (detect) onReading?.(detect.reading) // after the move above, so its count is in
    if (action) on(action)
  }

  async function run(current: NonNullable<typeof session>) {
    const [stream, landmarker] = await Promise.all([
      navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: 'user' } }),
      loadLandmarker(),
    ])
    current.stream = stream
    current.landmarker = landmarker
    if (current.stopped) return release(current)

    for (const track of stream.getTracks()) track.addEventListener('ended', () => report('no_camera'))
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    await video.play()

    const next = () => {
      if (current.stopped) return
      const now = performance.now()
      const raw = landmarker.detectForVideo(video, now).landmarks[0]
      const points = raw?.map((p) => ({
        x: p.x * video.videoWidth,
        y: p.y * video.videoHeight,
        visibility: p.visibility,
      }))
      frame(points, now)
      video.requestVideoFrameCallback(next)
    }
    video.requestVideoFrameCallback(next)
  }

  function release(current: NonNullable<typeof session>) {
    for (const track of current.stream?.getTracks() ?? []) track.stop()
    current.landmarker?.close()
  }

  return {
    /** Starting again changes who is told about moves, and wakes the picture. */
    start(callback) {
      on = callback
      if (session) {
        // The browser pauses a video that leaves the page, as this one does during the corner.
        if (video.srcObject && video.paused) void video.play().catch(() => {})
        return
      }
      const current = { stopped: false }
      session = current
      report('loading')
      run(current).catch(() => {
        if (current.stopped) return
        release(current)
        session = null
        report('no_camera')
      })
    },

    calibrate() {
      collecting?.done(false)
      detect = null
      return new Promise((done) => {
        collecting = { frames: [], done }
      })
    },

    stop() {
      if (!session) return
      session.stopped = true
      release(session)
      session = null
      status = null
      collecting?.done(false)
      collecting = null
      detect = null
      video.srcObject = null
    },
  }
}
