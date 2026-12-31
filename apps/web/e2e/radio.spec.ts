import { expect, test, type Page } from '@playwright/test'
import type { RadioClip } from '../src/components/radio/radio-api'

function clip(id: string, seconds: number, overrides: Partial<RadioClip> = {}): RadioClip {
  return {
    id, seconds, driver_id: '16', acronym: 'LEC', driver_name: 'Charles Leclerc', team: 'Ferrari',
    team_color: 'F00000', observed_at: '2025-09-07T13:00:00Z', duration_seconds: null,
    recording_url: null, availability: 'metadata_only', importance: 0, category: 'unclassified',
    reason: '', related_event_id: null, related_seconds: null, ...overrides,
  }
}

async function mockRadio(page: Page, events: RadioClip[]) {
  await page.route('**/api/v1/replay/monza-2025/radio', (route) => route.fulfill({
    json: {
      schema_version: 1, slug: 'monza-2025', source: 'OpenF1', status: 'available', events,
      coverage: { published_rows: events.length, duplicates: 0, rejected: 0, drivers: 1, reason: 'Synthetic browser fixture' },
    },
  }))
}

function silentWav(seconds: number) {
  const sampleRate = 8000
  const sampleBytes = seconds * sampleRate * 2
  const wave = Buffer.alloc(44 + sampleBytes)
  wave.write('RIFF', 0)
  wave.writeUInt32LE(wave.length - 8, 4)
  wave.write('WAVEfmt ', 8)
  wave.writeUInt32LE(16, 16)
  wave.writeUInt16LE(1, 20)
  wave.writeUInt16LE(1, 22)
  wave.writeUInt32LE(sampleRate, 24)
  wave.writeUInt32LE(sampleRate * 2, 28)
  wave.writeUInt16LE(2, 32)
  wave.writeUInt16LE(16, 34)
  wave.write('data', 36)
  wave.writeUInt32LE(sampleBytes, 40)
  return wave
}

test('authorized timeline audio uses the browser player and highlights the matching driver', async ({ page }, testInfo) => {
  const audioDuration = 30
  const requested: string[] = []
  await mockRadio(page, [
    clip('metadata', 1750, { recording_url: '/__radio-fixture/metadata.wav' }),
    clip('authorized', 1754, { recording_url: '/__radio-fixture/authorized.wav', availability: 'playable', duration_seconds: audioDuration }),
  ])
  const wave = silentWav(audioDuration)
  await page.route('**/__radio-fixture/*.wav', (route) => {
    const request = route.request()
    requested.push(new URL(request.url()).pathname)
    const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers().range ?? '')
    const headers = { 'accept-ranges': 'bytes' }
    if (!range) return route.fulfill({ headers, contentType: 'audio/wav', body: wave })
    const start = Number(range[1])
    const end = range[2] ? Math.min(Number(range[2]), wave.length - 1) : wave.length - 1
    if (start > end) return route.fulfill({ status: 416, headers: { 'content-range': `bytes */${wave.length}` } })
    return route.fulfill({
      status: 206,
      headers: { ...headers, 'content-range': `bytes ${start}-${end}/${wave.length}` },
      contentType: 'audio/wav',
      body: wave.subarray(start, end + 1),
    })
  })
  await page.goto('/race-control')
  const map = page.getByRole('region', { name: 'Circuit position map' })
  const track = page.locator('[data-slot="slider-track"]')
  await expect(track).toBeVisible()
  const bounds = await track.boundingBox()
  expect(bounds).not.toBeNull()
  await track.click({ position: { x: bounds!.width * 0.35, y: 2 } })
  await expect(map.getByRole('button', { name: /Select Charles Leclerc/i })).toBeVisible()
  const timeline = page.getByTestId('radio-timeline')
  await timeline.getByRole('button', { name: '2 radio exchanges near 29:10' }).click()
  await expect(timeline.getByRole('button', { name: 'Seek to LEC radio at 29:10' })).toBeVisible()
  await expect(timeline.getByRole('button', { name: 'Play LEC radio at 29:10' })).toHaveCount(0)
  expect(requested).toEqual([])
  await timeline.getByRole('button', { name: 'Play LEC radio at 29:14' }).click()

  const player = page.getByTestId('radio-overlay')
  const tower = page.getByRole('region', { name: 'Timing tower' })
  await expect(player).toContainText('Charles Leclerc')
  await expect(tower.locator('.timing-row.apex-transmitting')).toContainText('LEC')
  await expect(map.locator('.apex-radio-ring')).toBeVisible()
  expect(requested).toContain('/__radio-fixture/authorized.wav')
  expect(requested).not.toContain('/__radio-fixture/metadata.wav')

  await page.screenshot({ path: testInfo.outputPath('authorized-radio-fixture-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(player).toBeVisible()
  await player.scrollIntoViewIfNeeded()
  await page.screenshot({ path: testInfo.outputPath('authorized-radio-fixture-mobile.png') })
  await page.setViewportSize({ width: 1440, height: 1000 })

  await player.getByRole('button', { name: 'Mute radio' }).click()
  await expect(player.getByRole('button', { name: 'Unmute radio' })).toBeVisible()
  await player.getByRole('button', { name: 'Pause radio' }).click()
  await expect(player.getByRole('button', { name: 'Play radio' })).toBeVisible()
  await expect(tower.locator('.timing-row.apex-transmitting')).toHaveCount(0)
  const clipSeek = player.getByRole('slider', { name: 'Seek within radio clip' })
  await clipSeek.press('Home')
  await clipSeek.press('ArrowRight')
  await expect(clipSeek).toHaveValue('0.1')
  await player.getByRole('button', { name: 'Play radio' }).click()
  await expect(tower.locator('.timing-row.apex-transmitting')).toHaveCount(1)
  await page.getByRole('button', { name: 'Restart replay' }).click()
  await expect(player).toHaveCount(0)
  await expect(tower.locator('.timing-row.apex-transmitting')).toHaveCount(0)
})

test('the listening deck skips metadata-only exchanges and retains the finished recording', async ({ page }, testInfo) => {
  await mockRadio(page, [
    clip('first-recording', 1, { recording_url: '/__radio-queue/first.wav', availability: 'playable', duration_seconds: 1 }),
    clip('metadata', 2, { recording_url: '/__radio-queue/metadata.wav' }),
    clip('second-recording', 3, {
      recording_url: '/__radio-queue/second.wav', availability: 'playable', duration_seconds: 30,
      driver_id: '4', acronym: 'NOR', driver_name: 'Lando Norris', team: 'McLaren', team_color: 'FF8000',
    }),
  ])
  const fetched = new Set<string>()
  await page.route('**/__radio-queue/*.wav', (route) => {
    const file = new URL(route.request().url()).pathname.split('/').at(-1)!
    fetched.add(file)
    return route.fulfill({ contentType: 'audio/wav', body: silentWav(file === 'first.wav' ? 1 : 30) })
  })
  await page.goto('/race-control?radio')
  const center = page.getByTestId('radio-center')
  const player = center.getByTestId('radio-overlay')
  const clock = page.getByTestId('state-clock')
  await expect(clock).toHaveAttribute('data-seconds', '0')
  await expect(center).toContainText('2 in listening queue')
  await center.getByRole('checkbox', { name: 'Playable only' }).check()
  await expect(center.locator('[data-radio-id="metadata"]')).toHaveCount(0)
  await center.getByRole('button', { name: 'Start listening' }).click()
  await expect(player).toContainText('Charles Leclerc')
  await expect(player).toContainText('Clip finished.')
  await expect(player.getByRole('button', { name: 'Replay radio' })).toBeVisible()
  await center.getByRole('button', { name: 'Next clip' }).click()
  await expect(player).toContainText('Lando Norris')
  await expect(center.getByRole('button', { name: 'Next clip' })).toBeDisabled()
  await expect(clock).toHaveAttribute('data-seconds', '0')
  expect(fetched.has('metadata.wav')).toBe(false)
  await center.screenshot({ path: testInfo.outputPath('listening-deck-synthetic-desktop.png') })
  await center.getByRole('button', { name: 'Previous clip' }).click()
  await expect(player).toContainText('Charles Leclerc')
})

test('spoiler mode hides future radio and its contextual categories until the replay reaches them', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('f1lab-hide-spoilers', 'true'))
  await mockRadio(page, [
    clip('known', 0, {
      importance: 70, category: 'pit stop', reason: 'Pit context associated with this exchange',
      related_event_id: 'synthetic-pit', related_seconds: 1,
    }),
    clip('future', 1),
  ])
  await page.goto('/race-control?radio')
  const center = page.getByTestId('radio-center')
  const timeline = page.getByTestId('radio-timeline')
  await expect(center).toContainText('1 revealed')
  await expect(center.getByRole('button', { name: 'Jump to Charles Leclerc radio at 0:00' })).toBeVisible()
  await expect(center.locator('[data-radio-id="future"]')).toHaveCount(0)
  await expect(center.getByText('Pit context associated with this exchange')).toHaveCount(0)
  await expect(timeline.getByRole('button', { name: /2 radio exchanges/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Play replay' }).click()
  await expect(center).toContainText('2 revealed')
  await expect(center.getByText('Pit context associated with this exchange')).toBeVisible()
  await expect(timeline.getByRole('button', { name: /2 radio exchanges/ })).toBeVisible()
})

test('spoiler radio waits for the matching canonical frame when a seek is pending', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('f1lab-hide-spoilers', 'true'))
  await mockRadio(page, [clip('known', 0), clip('future', 5)])
  let release: () => void = () => {}
  const blocked = new Promise<void>((resolve) => { release = resolve })
  await page.route('**/api/v1/replay/monza-2025/state?**', async (route) => {
    if (Number(new URL(route.request().url()).searchParams.get('seconds')) === 10) await blocked
    await route.continue()
  })
  await page.goto('/race-control?radio')
  const center = page.getByTestId('radio-center')
  await expect(center).toContainText('1 revealed')
  try {
    const seek = page.waitForRequest((request) => request.url().includes('/state?seconds=10.000'))
    await page.getByRole('button', { name: 'Forward 10 seconds' }).click()
    await seek
    await expect(page.getByRole('region', { name: 'Session summary' })).toHaveAttribute('data-synced', 'false')
    await expect(center.locator('[data-radio-id="future"]')).toHaveCount(0)
  } finally {
    release()
  }
  await expect(page.getByTestId('state-clock')).toHaveAttribute('data-seconds', '10')
  await expect(center).toContainText('2 revealed')
})

test('live radio plays every driver as the replay reaches each message, and stays off by default', async ({ page }) => {
  let requests = 0
  // One message every five seconds around the opening moment, so one is always about to be reached.
  await mockRadio(page, Array.from({ length: 120 }, (_, i) => clip(`live-${i}`, 3700 + i * 5,
    { recording_url: '/__radio-fixture/live.wav', availability: 'playable', duration_seconds: 5 })))
  await page.route('**/__radio-fixture/*.wav', (route) => { requests++; return route.fulfill({ contentType: 'audio/wav', body: silentWav(5) }) })
  await page.goto('/race/monza-2025/watch?view=2d&moment=openf1%3A9912%3Apit_stop%3A15')
  const live = page.getByLabel('Live radio')
  await expect(live).toBeVisible({ timeout: 20_000 })
  expect(requests).toBe(0)
  await live.selectOption({ label: 'Everyone' })
  const play = page.getByRole('button', { name: 'Play replay', exact: true })
  if (await play.isVisible()) await play.click()
  await expect.poll(() => requests, { timeout: 15_000 }).toBeGreaterThan(0)
})
