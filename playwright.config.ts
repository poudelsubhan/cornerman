// End to end: the built app in Chrome, stand-in clips, a fake Reactor, and no way to reach Claude.
import { resolve } from 'node:path'
import { defineConfig } from '@playwright/test'

const PORT = 8788
// The fake webcam shows a still of a boxer, so the pose model has a person to find.
const CAMERA = resolve('runs/e2e/camera.y4m')

export default defineConfig({
  testDir: 'e2e',
  workers: 1, // the tests share one server and one fake Reactor port
  timeout: 300_000,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    actionTimeout: 30_000,
    channel: 'chrome', // Playwright's own Chromium cannot play H.264
    permissions: ['camera'],
    launchOptions: {
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-video-capture=${CAMERA}`,
      ],
    },
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: [
      'rm -rf runs/e2e && mkdir -p runs/e2e',
      `ffmpeg -v error -loop 1 -t 2 -i public/library/frames/guard.png -vf "scale=-2:480,crop=640:480,fps=30" -pix_fmt yuv420p ${CAMERA}`,
      'npm run fixture && npm run build && npx tsx server/index.ts',
    ].join(' && '),
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      RUNS_DIR: 'runs/e2e',
      LIBRARY_DIR: 'public/library-fixture',
      REACTOR_API_KEY: 'rk_e2e_fake',
      REACTOR_BASE_URL: 'http://127.0.0.1:8790',
      ANTHROPIC_API_KEY: 'e2e-not-a-key',
      ANTHROPIC_BASE_URL: 'http://127.0.0.1:9', // nothing listens here, so no paid call is possible
      JUDGE: 'off',
    },
  },
})
