import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, type Page, test } from '@playwright/test'
import { startFakeReactor } from '../server/fakeReactor'
import { ffmpeg } from '../server/ffmpeg'

let fake: Awaited<ReturnType<typeof startFakeReactor>> | null = null

/** Swaps the fake Reactor for one that behaves differently; null switches Reactor off. */
async function reactor(behaviour: Omit<Parameters<typeof startFakeReactor>[0], 'port'> | null) {
  await fake?.close()
  fake = behaviour && (await startFakeReactor({ port: 8790, ...behaviour }))
}
test.afterEach(() => reactor(null))

interface Defence {
  on: boolean
  counter: boolean
}
declare global {
  interface Window {
    defence: Defence
    blanks: number
  }
}

/**
 * Plays the keyboard from inside the page: answers each punch correctly (leaving every fifth to
 * land), counters after it, and counts any moment with no picture on the stage.
 */
async function open(page: Page, defence: Defence) {
  await page.addInitScript((initial) => {
    window.defence = initial
    window.blanks = 0
    const press = (key: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key }))
    const answer: Record<string, string> = { jab: 'ArrowRight', cross: 'ArrowLeft', hook: 'ArrowDown' }
    let punches = 0
    new PerformanceObserver((list) => {
      for (const { name } of list.getEntries()) {
        const [, kind, attack = ''] = name.match(/^cut:(tell|dodge)-(\w+)$/) ?? []
        if (kind === 'tell') {
          const skip = ++punches % 5 === 0
          setTimeout(() => window.defence.on && !skip && press(answer[attack] ?? ''), 1400)
        }
        if (kind === 'dodge') setTimeout(() => window.defence.counter && press(' '), 500)
      }
    }).observe({ type: 'measure' })
    const watch = () => {
      const videos = [...document.querySelectorAll<HTMLVideoElement>('.stage .host video')]
      const seen = videos.some((v) => v.style.opacity === '1' && v.readyState >= 2)
      if (document.querySelector('.stage .hud') && !document.querySelector('.banner') && !seen)
        window.blanks++
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  }, defence)
  await page.goto('/?fixture&seed=7')
  await expect(page.getByRole('button', { name: 'Fight with keyboard' })).toBeEnabled()
}

const branchTimes = (page: Page) =>
  page.evaluate(() =>
    performance
      .getEntriesByType('measure')
      .filter((entry) => /^cut:(hit|dodge|counter|whatif)/.test(entry.name))
      .map((entry) => entry.duration),
  )

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name })

test('a whole bout by keyboard, with no network, and no waiting between clips', async ({ page }) => {
  await open(page, { on: true, counter: true })
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().startsWith('http')) requests.push(request.url())
  })
  await page.context().setOffline(true)
  await page.getByRole('button', { name: 'Fight with keyboard' }).click()
  // Several clips in, the health bars and the caption must still be drawn over the video.
  await expect(page.locator('.caption.tell')).toBeVisible()
  const onTop = await page.evaluate(() =>
    ['.hud .clockbox', '.hud .hp-you', '.caption'].filter((selector) => {
      const element = document.querySelector(selector)
      if (!element) return true
      const box = element.getBoundingClientRect()
      return !element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
    }),
  )
  expect(onTop, 'covered by the video').toEqual([])

  const result = heading(page, /Knockout|You won on points|You lost on points|He stopped you|Draw/)
  const nextRound = page.getByRole('button', { name: /Start round/ })
  for (let round = 1; round <= 3; round++) {
    await expect(result.or(nextRound)).toBeVisible({ timeout: 90_000 })
    if (await result.isVisible()) break
    await nextRound.click()
  }
  await expect(result).toBeVisible()

  expect(requests).toEqual([])
  const times = await branchTimes(page)
  console.log(`${times.length} branches, slowest ${Math.round(Math.max(...times))} ms`)
  expect(times.length).toBeGreaterThanOrEqual(20)
  expect(Math.max(...times)).toBeLessThanOrEqual(100)
  expect(await page.evaluate(() => window.blanks)).toBe(0)
})

test('a simulated move becomes the players move; Reactor trouble never holds up a round', async ({
  page,
}) => {
  await reactor({ delayMs: 0, fail: 'failed' })
  await open(page, { on: true, counter: false })
  await page.getByRole('button', { name: 'Fight with keyboard' }).click()
  await expect(heading(page, /Corner/)).toBeVisible({ timeout: 90_000 })
  const whatIf = page.getByLabel('What if I…')
  const simulate = page.getByRole('button', { name: 'Simulate' })

  await whatIf.fill('I spin away from it')
  await simulate.click()
  await expect(page.getByText("That simulation didn't finish. Try again.")).toBeVisible()

  await reactor({ delayMs: 3000 })
  await page.getByRole('radio', { name: 'Jab' }).check()
  // Twice in a row is still one card: the chip is off before the second click lands.
  await page.getByRole('button', { name: /over his jab/ }).dblclick()
  await expect(page.getByText('2 of 3 used')).toBeVisible()
  await expect(page.getByText('Hard to tell. Did it work?')).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Yes' }).click()
  const use = page.getByRole('button', { name: 'Use this in round 2' })
  await use.click()
  await expect(use).toHaveAttribute('aria-pressed', 'true')

  await reactor({ delayMs: 600_000 })
  await whatIf.fill('I step off to the side')
  await simulate.click()
  await expect(page.getByText('Waiting to start')).toBeVisible() // still unfinished when the round starts

  await page.evaluate(() => {
    window.defence.on = false
  })
  await page.getByRole('button', { name: 'Start round 2' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Hands up for your move' })).toBeVisible({
    timeout: 60_000,
  })
  await page.keyboard.press('Enter')
  await expect(page.locator('.hp-him .hp-n')).toHaveText('75')
  await expect(page.getByText('Simulation', { exact: true })).toBeVisible()
})

test('the film room simulates from a frame, remembers it, and owns up when review fails', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'cornerman-e2e-'))
  const clip = join(dir, 'two-tone.mp4')
  // Two seconds of one camera shot, then a cut to another.
  await ffmpeg([
    ...['-f', 'lavfi', '-i', 'color=c=red:s=320x360:d=2', '-f', 'lavfi', '-i', 'color=c=blue:s=320x360:d=2'],
    ...['-f', 'lavfi', '-i', 'color=c=green:s=640x360:d=2'],
    ...['-filter_complex', '[0][1]hstack[a];[a][2]concat', '-pix_fmt', 'yuv420p', clip],
  ])
  try {
    await reactor({ delayMs: 500 })
    await open(page, { on: false, counter: false })
    await page.getByRole('button', { name: 'Film room' }).click()
    await page.getByLabel('Boxing clip').setInputFiles(clip)
    const simulate = async () => {
      await page.getByLabel('What if I…').fill('The boxer in red ducks under it')
      await page.getByRole('button', { name: 'Simulate' }).click()
    }

    await simulate()
    await expect(page.getByLabel('Simulated clip')).toBeVisible({ timeout: 20_000 })
    // The replay never crosses the cut: it holds there, and starts again with the simulation.
    const replay = page.getByLabel(/Your clip from/)
    const playing = () => replay.evaluate((v: HTMLVideoElement) => ({ paused: v.paused, at: v.currentTime }))
    await expect.poll(async () => (await playing()).paused, { timeout: 10_000 }).toBe(true)
    expect((await playing()).at).toBeGreaterThan(1.5)
    expect((await playing()).at).toBeLessThanOrEqual(1.876) // the last time the first shot was seen
    await expect.poll(async () => (await playing()).at, { timeout: 10_000 }).toBeLessThan(1)
    await expect(page.getByText(/Simulated by FastPAN2 in \d+ s/)).toBeVisible()

    await reactor(null)
    await page.getByRole('button', { name: 'Back to clip' }).click()
    await simulate()
    await expect(page.getByText('Simulated earlier')).toBeVisible()

    await page.getByRole('button', { name: 'Back to clip' }).click()
    await page.getByRole('application').click()
    await page.getByRole('button', { name: 'Review this boxer' }).click()
    await expect(page.getByText("The review didn't finish.", { exact: false })).toBeVisible({
      timeout: 30_000,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a review point simulates from before its mistake, and only the newest one is paid for', async ({
  page,
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'cornerman-e2e-'))
  const clip = join(dir, 'one-shot.mp4')
  await ffmpeg(['-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=4', '-pix_fmt', 'yuv420p', clip])
  // A review without Claude: mistakes at 2 s and 3 s, to be simulated from 1.5 s and 2 s.
  const point = (frame: number, start: number, whatIf: string) => ({
    ...{ frame, start, whatIf },
    ...{ kind: 'guard_down', observation: 'a', fix: 'b' },
  })
  const moments = [point(16, 12, 'The boxer lifts his glove'), point(24, 16, 'The boxer tucks his chin')]
  try {
    await reactor({ delayMs: 500 })
    await open(page, { on: false, counter: false })
    await page.route('**/api/reviews', (route) =>
      route.fulfill({ json: { boxer: 'red', sure: true, summary: 's', cached: false, moments } }),
    )
    // Some uploads are held back until the player has moved on: the 1st, 3rd, 4th and 6th.
    const release = new Map<number, (status: number) => void>()
    let uploads = 0
    await page.route('**/api/frames', async (route) => {
      const upload = ++uploads
      if (![1, 3, 4, 6].includes(upload)) return route.continue()
      const status = await new Promise<number>((done) => release.set(upload, done))
      if (status === 201) return route.continue()
      return route.fulfill({ status, json: { error: { code: 'unavailable', message: 'no' } } })
    })
    const answer = async (upload: number, status: number) => {
      const late = page.waitForResponse('**/api/frames')
      release.get(upload)?.(status)
      await late
      await page.waitForTimeout(500)
    }
    const show = (moment: number) =>
      page.getByRole('button', { name: new RegExp(`Show me moment ${moment}`) }).click()
    const paidFor: string[] = []
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/api/what-ifs'))
        paidFor.push(request.postDataJSON().text)
    })
    await page.getByRole('button', { name: 'Film room' }).click()
    await page.getByLabel('Boxing clip').setInputFiles(clip)
    await page.getByRole('application').click()
    await page.getByRole('button', { name: 'Review this boxer' }).click()

    await show(1)
    await expect(page.getByLabel('Your clip from 0:01.5')).toBeVisible()
    await expect.poll(() => uploads).toBe(1)
    await show(2)
    await expect(page.getByLabel('Simulated clip')).toBeVisible({ timeout: 20_000 })
    await answer(1, 201)
    await expect(page.getByLabel('Your clip from 0:02.0')).toBeVisible()
    await expect(page.getByLabel('Simulated clip')).toBeVisible()

    // Left with "Back to clip" while its frame was on the way: nothing is simulated.
    await show(1)
    await expect.poll(() => uploads).toBe(3)
    await page.getByRole('button', { name: 'Back to clip' }).click()
    await answer(3, 201)

    // An older one that fails late says nothing over the newer one.
    await show(1)
    await expect.poll(() => uploads).toBe(4)
    await show(2)
    await expect(page.getByLabel('Simulated clip')).toBeVisible({ timeout: 20_000 })
    await answer(4, 503)
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByLabel('Your clip from 0:02.0')).toBeVisible()

    // Dropping the review with "Wrong boxer?" drops the simulation on its way too.
    await show(1)
    await expect.poll(() => uploads).toBe(6)
    await page.getByRole('button', { name: 'Wrong boxer?' }).click()
    await answer(6, 201)
    // Only the newer point was ever paid for: once for each of the two times it was shown.
    expect(paidFor).toEqual(['The boxer tucks his chin', 'The boxer tucks his chin'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the camera starts a round, fills its window mirrored, and still runs after the corner', async ({
  page,
}) => {
  await open(page, { on: true, counter: false })
  const outside: string[] = []
  page.on('request', (request) => {
    const url = request.url()
    if (url.startsWith('http') && !url.startsWith('http://127.0.0.1')) outside.push(url)
  })
  await page.getByRole('button', { name: 'Fight with camera' }).click()

  // Calibration on the still boxer starts round 1.
  const camera = page.locator('.cam video')
  await expect(camera).toBeVisible({ timeout: 30_000 })
  const preview = await camera.evaluate((video) => {
    const own = video.getBoundingClientRect()
    const frame = video.closest('.media')?.getBoundingClientRect()
    return {
      spill: frame ? Math.abs(own.width - frame.width) + Math.abs(own.height - frame.height) : -1,
      scale: getComputedStyle(video).scale,
      videos: video.closest('.media')?.querySelectorAll('video').length,
    }
  })
  expect(preview.spill).toBeLessThanOrEqual(8) // the border
  expect(preview.scale).toBe('-1 1')
  expect(preview.videos).toBe(1)

  await page.getByRole('button', { name: 'Start round 2' }).click({ timeout: 90_000 })
  const time = () => camera.evaluate((video: HTMLVideoElement) => video.currentTime)
  const before = await time()
  await expect.poll(time, { timeout: 5000 }).toBeGreaterThan(before + 1)
  expect(outside).toEqual([])
})
