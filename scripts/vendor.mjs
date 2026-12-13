// The app must run with no network, so MediaPipe's WASM is served from our own origin.
import { cpSync } from 'node:fs'

cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe/wasm', { recursive: true })
